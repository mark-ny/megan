import { createPublicMetadataCache } from '../public-metadata-cache';
import { FREE_ROUTER, isFreeModel, readBounded } from './protocol';
import { parseReasoningCapability, routerReasoningControl, type ReasoningCapability, type ReasoningMode, type ReasoningControl } from './reasoning';

export type CatalogFit={instructionTuned:boolean;codingAgent:boolean;softwareEngineering:boolean;deepReasoning:boolean;agentSpecialist:boolean;multimodal:boolean;perception:boolean;highThroughput:boolean;directDefault:boolean};
export type FreeCatalogModel = { id: string; name: string; contextLength: number; vision: boolean; toolCalling?:boolean; reasoning: boolean; reasoningCapability?:ReasoningCapability; maxCompletionTokens?:number; coding?:boolean;writing?:boolean;fit?:CatalogFit; description: string };

export function parseFreeCatalog(payload: unknown): FreeCatalogModel[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { data?: unknown }).data)) return [];
  const out: FreeCatalogModel[] = [];
  const seen = new Set<string>();
  for (const m of (payload as { data: any[] }).data) {
    if (!m || typeof m.id !== 'string' || m.id === FREE_ROUTER || !isFreeModel(m.id) || seen.has(m.id)) continue;
    const p = m.pricing;
    // Only explicit zero inference prices, with no non-zero listed request fee.
    const textPrices=['prompt','completion','request','internal_reasoning','input_cache_read','input_cache_write'];
    if(!p||!zeroPrice(p.prompt)||!zeroPrice(p.completion)||textPrices.some(k=>p[k]!=null&&!zeroPrice(p[k])))continue;
    // Reject models with any known paid conditional text pricing, e.g. long
    // context or time-of-day prices. Do not depend on an opaque quota estimate.
    if(p.overrides!=null&&(!Array.isArray(p.overrides)||p.overrides.some((o:unknown)=>!o||typeof o!=='object'||textPrices.some(k=>(o as Record<string,unknown>)[k]!=null&&!zeroPrice((o as Record<string,unknown>)[k])))))continue;
    const input = m.architecture?.input_modalities;
    const output = m.architecture?.output_modalities;
    if (!Array.isArray(input) || !input.includes('text') || !Array.isArray(output) || !output.includes('text')) continue;
    const declaredContext=Number(m.context_length),providerContext=Number(m.top_provider?.context_length);
    const contextLength=Number.isSafeInteger(providerContext)&&providerContext>0?Math.min(declaredContext,providerContext):declaredContext;
    if (!Number.isSafeInteger(contextLength) || contextLength < 4096) continue;
    const parameters = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
    const descriptor=String(m.name||'')+' '+String(m.description||'')+' '+m.id;
    // The text modality alone can describe a constrained tool-selection model.
    // Chat does not send tool definitions and such a model cannot answer in text.
    const toolOnly=parameters.length>0&&parameters.every((p:unknown)=>['tools','tool_choice','parallel_tool_calls'].includes(String(p)))||
      /never generates (?:text|content)|only (?:returns|produces|outputs) (?:the )?(?:tool|function) calls?|constrained to the tools you supply|\btool[- ]only\b/i.test(descriptor);
    if(toolOnly)continue;
    const capability=parseReasoningCapability(m.reasoning,parameters);
    const rawLimit=Number(m.top_provider?.max_completion_tokens);
    const maxCompletionTokens=Number.isSafeInteger(rawLimit)&&rawLimit>0?rawLimit:undefined;
    const fit:CatalogFit={
      instructionTuned:/\binstruction[- ]tun(?:ed|ing)\b|\bInstruct\b/i.test(descriptor),
      codingAgent:/\b(?:agentic coding|coding agents?|codebase changes|terminal workflows)\b/i.test(descriptor),
      softwareEngineering:/\b(?:software engineering|software development|codebase changes|programming)\b/i.test(descriptor),
      deepReasoning:/\b(?:frontier[- ]reasoning|large[- ]scale reasoning|reasoning model|reasoning and logic|mathematical reasoning|complex reasoning|logical reasoning)\b/i.test(descriptor),
      agentSpecialist:/\b(?:agentic|recursive language model|agent systems|coding agents?|post[- ]trained for agents|orchestration model)\b/i.test(descriptor),
      multimodal:/\bmultimodal\b/i.test(descriptor)||input.some((v:unknown)=>v==='image'||v==='video'),
      perception:/\b(?:perception|GUI screenshots|visual understanding|image and video|text, image, video)\b/i.test(descriptor),
      highThroughput:/\b(?:high[- ]throughput|compact|token[- ]efficient)\b/i.test(descriptor),
      directDefault:!capability||(m.reasoning?.mandatory===false&&m.reasoning?.default_enabled===false),
    };
    out.push({
      id: m.id, name: typeof m.name === 'string' ? m.name.slice(0,120) : m.id,
      contextLength, vision: input.includes('image'),
      ...(parameters.includes('tools')&&parameters.includes('tool_choice')&&Object.values(p).every(zeroPrice)?{toolCalling:true}:{}),
      reasoning: Boolean(capability), reasoningCapability:capability,maxCompletionTokens,fit,coding:/\b(code|coding|coder|programming|software engineering)\b/i.test(descriptor),writing:/\b(creative writing|storytelling|writing|language generation)\b/i.test(descriptor),
      description: typeof m.description === 'string' ? m.description.slice(0,180) : 'Verified free text model in the current OpenRouter catalog.',
    });
    seen.add(m.id);
  }
  return out;
}

function zeroPrice(value: unknown) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number(value) === 0;
}

export async function fetchFreeCatalog(signal: AbortSignal, transport: typeof fetch = fetch): Promise<FreeCatalogModel[]> {
  const response = await transport('https://openrouter.ai/api/v1/models', {
    signal, headers: { Accept: 'application/json' }, cache: 'no-store',
  });
  if (!response.ok) throw new Error('Model catalog unavailable.');
  return parseFreeCatalog(JSON.parse(await readBounded(response.body, 5_000_000)));
}

// Anonymous OpenRouter public metadata only. Display reads may reuse a
// 20-second snapshot. Reasoning inference always joins a live refresh instead
// of accepting a settled snapshot: internal reasoning prices must be current.
const publicCatalog = createPublicMetadataCache(signal => fetchFreeCatalog(signal));
export function readPublicFreeCatalog(signal: AbortSignal) {
  return publicCatalog.read(signal);
}
export async function readLiveFreeCatalog(signal: AbortSignal, transport: typeof fetch = fetch) {
  if (transport !== fetch) return fetchFreeCatalog(signal, transport);
  return (await publicCatalog.read(signal, true)).value;
}

/** Capacity ranking only, not a claim of benchmark quality or lower latency. */
export function pickReasoningModel(models: FreeCatalogModel[], contextChars: number): FreeCatalogModel | undefined {
  // Estimate conservatively: one code unit per token plus room for output/formatting.
  const needed = contextChars + 10_000;
  return models.filter(m => m.reasoning && m.contextLength >= needed)
    .sort((a,b) => b.contextLength - a.contextLength || a.id.localeCompare(b.id))[0];
}

/** A chosen depth must actually be supported by the current free catalog.
 * Automatic routing ranks only by capacity, not by quality or speed claims.
 */
export function selectReasoningControl(models:FreeCatalogModel[],mode:ReasoningMode,contextChars:number,selected?:string):{model:FreeCatalogModel;control:ReasoningControl}|undefined {
  if (!Number.isSafeInteger(contextChars)||contextChars<0)return undefined;
  const eligible=models.filter(m=>!selected||m.id===selected).flatMap(model=>{
    const room=model.contextLength-contextChars-1024;
    if(room<2048)return [];
    const control=routerReasoningControl(model.reasoningCapability,mode,Math.min(room,model.maxCompletionTokens??room));
    return control?[{model,control}]:[];
  });
  return eligible.sort((a,b)=>b.model.contextLength-a.model.contextLength||a.model.id.localeCompare(b.model.id))[0];
}
