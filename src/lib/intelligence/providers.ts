import { FREE_ROUTER, isFreeModel, ChatError, MAX_REPLY_CHARS, MAX_RESPONSE_BYTES, dataEvents, readBounded, withContext,
  type ChatRequest, type ChatEvent } from './protocol';
import { readLiveFreeCatalog, pickReasoningModel,selectReasoningControl } from './catalog';
import {classifyTask,chooseSmartModel,modelExitReason,modelRetryDelay,generic503,type SmartChoice} from './smart-router';
import { googleReasoningControl, googleReasoningParameters, routerReasoningParameters, routerReasoningControl, AnswerOnlyFilter, type ReasoningControl } from './reasoning';

import {fetchWithTransientRetry,retryDelay,waitForRetry} from './provider-retry';
import {SKILL_CAPABILITY_BOUNDARY} from './task-context';

const RETRYABLE = new Set([408, 500, 502, 503, 504]);
export type Completion = { reply: string; provider: ChatRequest['provider']; modelId: string; truncated: boolean };

export async function runCompletion(
  request: ChatRequest, key: string, signal: AbortSignal, onEvent: (event: ChatEvent) => void,
  transport: typeof fetch = fetch
): Promise<Completion> {
  if(request.autoRotate&&(request.provider!=='openrouter'||request.routing!=='selected'||request.modelId===FREE_ROUTER||!isFreeModel(request.modelId)))throw new ChatError(400,'Automatic handoff requires an explicitly selected free OpenRouter text model.');
  let effective = request.modelId;
  let reasoning = false;
  let control:ReasoningControl|undefined;
  let smart:SmartChoice|undefined;
  const task=request.routing==='auto'||request.autoRotate?(request.autoTask??classifyTask(request.messages.at(-1)?.content||'',(request.context??[]).filter(c=>c.kind==='skill').map(c=>c.title))):undefined;
  if(task){
    try{
      const catalog=await readLiveFreeCatalog(AbortSignal.any([signal,AbortSignal.timeout(5000)]),transport);
      const estimate=withContext(request).reduce((sum,m)=>sum+m.content.length+24,request.systemPrompt?.length||0);
      const preferred=request.autoRotate?catalog.filter(m=>m.id===request.modelId):catalog;
      smart=chooseSmartModel(preferred,task,estimate,request.rotation);
      // Manual selection is an initial preference, not permission to silently
      // substitute another model. A current live catalog mismatch/context
      // overflow is reported as a verified model exit for the browser handoff.
      if(!smart&&request.autoRotate)throw new ChatError(503,preferred.length?'The selected free model cannot fit this context.':'The selected model is not currently verified as a free text model.',false,{modelId:request.modelId,reason:preferred.length?'context-window':'provider-unavailable'});
      if(!smart)throw new ChatError(503,'No other verified zero-price model fits this task and context. Your existing answer is preserved.');
      effective=smart.model.id;reasoning=smart.reasoning;
      if(reasoning)control=routerReasoningControl(smart.model.reasoningCapability,'balanced',smart.maxOutput);
    }catch(error){
      if(signal.aborted)throw new ChatError(504,'Request timed out or was stopped.');
      if(error instanceof ChatError)throw error;
      throw new ChatError(503,'Could not verify the free model catalog. No unverified model was called.');
    }
  }else if(request.reasoningMode){
    if(request.provider==='google'){
      control=googleReasoningControl(request.modelId,request.reasoningMode);
      if(!control)throw new ChatError(400,'The selected Google model does not support this thinking mode.');
      reasoning=true;
    }else{
      try{
        const catalog=await readLiveFreeCatalog(AbortSignal.any([signal,AbortSignal.timeout(5000)]),transport);
        const selected=request.modelId===FREE_ROUTER?undefined:request.modelId;
        const picked=selectReasoningControl(catalog,request.reasoningMode,withContext(request).reduce((n,m)=>n+m.content.length,request.systemPrompt?.length||0),selected);
        if(!picked)throw new ChatError(503,'No current zero-price model supports this reasoning mode and context. Refresh the catalog or choose another depth.');
        effective=picked.model.id;control=picked.control;reasoning=true;
      }catch(error){
        if(signal.aborted)throw new ChatError(504,'Request timed out or was stopped.');
        if(error instanceof ChatError)throw error;
        throw new ChatError(503,'Could not verify free reasoning capability. Refresh the catalog and retry.');
      }
    }
  }else if (request.routing === 'reasoning') {
    try {
      const catalog = await readLiveFreeCatalog(AbortSignal.any([signal, AbortSignal.timeout(4500)]), transport);
      const picked = pickReasoningModel(catalog, withContext(request).reduce((sum,m) => sum + m.content.length, request.systemPrompt?.length || 0));
      if (!picked) throw new Error('No reasoning-capable free model fits this conversation.');
      effective = picked.id; reasoning = true;
    } catch {
      if (signal.aborted) throw new ChatError(504, 'Request timed out or was stopped.');
      if (!request.allowFallback) throw new ChatError(503, 'No verified reasoning-capable free model is available. Select a model or enable free fallback.');
      effective = FREE_ROUTER; reasoning = false;
    }
  }
  let reply = '', modelId = effective, truncated = false;
  const stream = request.stream === true;
  const messages = withContext(request);
  const system = [request.context?.some(c=>c.kind==='skill')?SKILL_CAPABILITY_BOUNDARY:'',task==='media'?'Auto Router is a text-only chat route. Generate text prompts, concepts, storyboards or editing plans when asked. If the user asks for actual generated image or video files, explain that Image Studio or Video Studio generates files; never claim a media file was generated by this chat.':'',request.systemPrompt?.trim()||''].filter(Boolean).join('\n\n');
  for (let attempt = 0; attempt < 2; attempt++) {
    const fallback = attempt > 0 || (request.routing === 'reasoning' && !reasoning);
    onEvent({ type: 'route', provider: request.provider, modelId: effective, fallback, reasoning, ...(control?{reasoningControl:control.label}:{}), ...(smart&&task?{task,contextLength:smart.model.contextLength,maxOutput:smart.maxOutput}:{}) });
    try {
      const google = request.provider === 'google';
      const url = google
        ? 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(effective) + (stream ? ':streamGenerateContent?alt=sse' : ':generateContent')
        : 'https://openrouter.ai/api/v1/chat/completions';
      const headers: Record<string,string> = { 'Content-Type': 'application/json', Accept: stream ? 'text/event-stream' : 'application/json' };
      let body: Record<string,unknown>;
      if (google) {
        headers['x-goog-api-key'] = key;
        body = {
          contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: { maxOutputTokens: control?.maxOutput??4096, ...(control?{thinkingConfig:googleReasoningParameters(control)}:{}) },
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        };
      } else {
        headers.Authorization = 'Bearer ' + key;
        headers['X-Title'] = 'Megan AI Workspace';
        body = {
          model: effective, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
          stream, max_tokens: smart?.maxOutput??control?.maxOutput??(reasoning ? 8192 : 4096),
          // Explicit free IDs plus an independent maximum price constraint.
          provider: { max_price: { prompt: 0, completion: 0, request: 0 }, allow_fallbacks: request.allowFallback === true, ...(reasoning ? { require_parameters: true } : {}) },
          ...(reasoning ? { reasoning: control?routerReasoningParameters(control):smart?{exclude:true}:{ effort: 'medium', exclude: true } } : {}),
        };
      }
      const init: RequestInit & {signal:AbortSignal} = {
        method: 'POST', headers, body: JSON.stringify(body), signal, cache: 'no-store',
        redirect: 'error',
      };
      let response:Response;
      if(smart){
        // Smart routing owns its model exits. Only a generic pre-output HTTP
        // 503 gets the bounded same-model retry policy; a typed error either
        // rotates safely or stops, never stacking same-model retries.
        for(let retry=0;;retry++){
          signal.throwIfAborted();
          response=await transport(url,init);
          if(response.ok)break;
          let errorBody:unknown;
          try{const raw=await readBounded(response.body,64_000);errorBody=raw.trim()?JSON.parse(raw):undefined;}catch{errorBody=null;/* Malformed payload is not scope evidence. */}
          const reason=modelExitReason(response.status,errorBody,response.headers);
          if(reason)throw new ChatError(response.status,'Selected free model reached a model-specific limit.',false,{modelId:effective,reason,retryAfterMs:modelRetryDelay(response.headers,Date.now(),errorBody)});
          const generic=generic503(response.status,errorBody,response.headers);
          const delay=generic?retryDelay(response,retry):undefined;
          if(delay===undefined){
            // At most one generic outage rotation per task. Never shorten a
            // provider Retry-After which exceeded the same-model retry budget.
            if(generic&&retry>=2&&!request.rotation?.blocked.length&&(modelRetryDelay(response.headers,Date.now(),errorBody)??Infinity)<=5000)
              throw new ChatError(503,'Selected free model is temporarily unavailable.',false,{modelId:effective,reason:'provider-unavailable',retryAfterMs:modelRetryDelay(response.headers,Date.now(),errorBody)});
            throw new ChatError(response.status>=400&&response.status<=599?response.status:502,providerError(request.provider,response.status));
          }
          await waitForRetry(delay,signal);
        }
      }else{
        response=await fetchWithTransientRetry(transport,url,init);
        if(!response.ok){
          await response.body?.cancel().catch(()=>{});
          throw new ChatError(response.status >= 400 && response.status <= 599 ? response.status : 502, providerError(request.provider, response.status), RETRYABLE.has(response.status) && (response.status !== 503 || retryDelay(response,0)!==undefined));
        }
      }
      let finished = false;
      const answerFilter=(reasoning||smart?.model.reasoning)?new AnswerOnlyFilter():null;
      const emitAnswer = (text: string) => {
        if (!text) return;
        if (reply.length + text.length > MAX_REPLY_CHARS) throw new ChatError(502, 'Model response exceeded the output safety limit.');
        reply += text;
        if (stream) onEvent({ type: 'delta', content: text });
      };
      const emitText=(text:unknown)=>{if(typeof text==='string'&&text)emitAnswer(answerFilter?answerFilter.push(text):text);};
      const consume = (value: any) => {
        if (!value || typeof value !== 'object' || value.error) {
          const code = Number(value?.error?.code);
          const reason=smart?modelExitReason(code,value,response.headers,effective):undefined;
          if(reason)throw new ChatError(code,'Selected free model reached a model-specific limit.',false,{modelId:effective,reason,retryAfterMs:modelRetryDelay(response.headers,Date.now(),value)});
          throw new ChatError(code===402||code===429?code:502, code===402||code===429?providerError(request.provider,code):'The provider reported a generation error.', RETRYABLE.has(code));
        }
        if (google) {
          if (typeof value.modelVersion === 'string') modelId = safeModelId(value.modelVersion, effective);
          const candidate = value.candidates?.[0];
          if (value.promptFeedback?.blockReason || (candidate?.finishReason && !['STOP','MAX_TOKENS'].includes(candidate.finishReason))) {
            throw new ChatError(422, 'The provider could not complete this request.');
          }
          if (Array.isArray(candidate?.content?.parts)) for (const part of candidate.content.parts) {
            if (!part?.thought) emitText(part?.text);
          }
          if (candidate?.finishReason) { finished = true; truncated = candidate.finishReason === 'MAX_TOKENS'; }
        } else {
          if (typeof value.model === 'string') modelId = safeModelId(value.model, effective);
          const choice = value.choices?.[0];
          const reason = choice?.finish_reason;
          if (reason && !['stop','length'].includes(reason)) throw new ChatError(422, 'The provider could not complete this request.');
          emitText(stream ? choice?.delta?.content : choice?.message?.content);
          if (reason) { finished = true; truncated = reason === 'length'; }
        }
      };
      if (stream && response.headers.get('content-type')?.includes('text/event-stream')) {
        let terminator = google;
        for await (const data of dataEvents(response.body)) {
          if (data === '[DONE]') { terminator = true; break; }
          let parsed: unknown;
          try { parsed = JSON.parse(data); } catch { throw new ChatError(502, 'Provider returned an invalid stream event.'); }
          consume(parsed);
        }
        if (!terminator || !finished) throw new ChatError(502, 'The provider stream ended before completion.');
      } else if (!stream) {
        consume(JSON.parse(await readBounded(response.body, MAX_RESPONSE_BYTES)));
        if (!finished) throw new ChatError(502, 'The provider did not finish its response.');
      } else {
        // OpenRouter may send a structured error in a 200 JSON body.
        if(smart&&response.headers.get('content-type')?.includes('application/json')){
          let value:unknown;
          try{value=JSON.parse(await readBounded(response.body,64_000));}catch{/* Unknown response remains terminal. */}
          if(value&&typeof value==='object'&&'error' in value)consume(value);
        }else await response.body?.cancel().catch(() => {});
        throw new ChatError(502, 'Provider did not return a supported streaming response.');
      }
      if(answerFilter)emitAnswer(answerFilter.push('',true));
      if(smart&&truncated&&!reply.trim())throw new ChatError(502,'Selected free model exhausted its output budget without a visible answer.',false,{modelId:effective,reason:'output-limit'});
      if (!reply.trim()) throw new ChatError(502, truncated?'The model used its token limit without a visible answer. Try a lower reasoning depth or shorter prompt.':'No text returned by the model.');
      return { reply, provider: request.provider, modelId, truncated };
    } catch (error) {
      if (signal.aborted) throw new ChatError(504, 'Request timed out or was stopped.');
      const e = error instanceof ChatError ? error : new ChatError(502, 'Upstream provider request failed.', true);
      // Cross-model fallback only by explicit opt-in, once, before visible output,
      // on transient failures, never quota/credit errors. Never send a prompt to another provider automatically.
      if (!smart && !request.reasoningMode && request.provider === 'openrouter' && request.allowFallback && effective !== FREE_ROUTER &&
          attempt === 0 && !reply && e.retryable) {
        effective = FREE_ROUTER; modelId = effective; reasoning = false; truncated = false;
        continue;
      }
      throw e;
    }
  }
  throw new ChatError(502, 'Provider unavailable.');
}

function safeModelId(value: string, fallback: string) {
  return /^[a-zA-Z0-9_.:/-]{1,200}$/.test(value) ? value : fallback;
}
function providerError(provider: ChatRequest['provider'], status: number) {
  const name = provider === 'google' ? 'Google AI Studio' : 'OpenRouter';
  if (status === 401 || status === 403) return name + ' rejected the connection. Check the API key and model access.';
  if (status === 429) return name + ' quota or provider capacity limit reached. Try again later.';
  if (status === 402) return name + ' reported a billing or credit limit. No paid fallback attempted.';
  if (status === 503) return name + ' is temporarily unavailable (HTTP 503). Try again later; this does not establish that your quota is exhausted.';
  if (status === 404) return name + ' model is unavailable. Refresh the model library.';
  return name + ' returned HTTP ' + status + '.';
}
