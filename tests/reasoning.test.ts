import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseFreeCatalog,selectReasoningControl} from '../src/lib/intelligence/catalog';
import {parseReasoningCapability,routerReasoningControl,googleReasoningControl,googleReasoningParameters,AnswerOnlyFilter} from '../src/lib/intelligence/reasoning';
import {runCompletion} from '../src/lib/intelligence/providers';
import {validateChat,type ChatRequest,type ChatEvent} from '../src/lib/intelligence/protocol';

const free={id:'example/depth:free',name:'Depth',context_length:100000,architecture:{input_modalities:['text'],output_modalities:['text']},pricing:{prompt:'0',completion:'0',request:'0'},supported_parameters:['reasoning'],reasoning:{supported_efforts:['max','high','low'],mandatory:true},top_provider:{max_completion_tokens:12000}};
const input:ChatRequest={provider:'openrouter',modelId:'openrouter/free',routing:'reasoning',reasoningMode:'deep',messages:[{role:'user',content:'Explain this.'}],stream:true};
const signal=()=>new AbortController().signal;
const sse=(data:unknown[])=>new Response(data.map(d=>'data: '+(typeof d==='string'?d:JSON.stringify(d))+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
const fetcher=(cb:(url:string,init?:RequestInit)=>Promise<Response>)=>cb as typeof fetch;

test('free reasoning controls follow live effort metadata and model cap',()=>{
  const catalog=parseFreeCatalog({data:[free,{...free,id:'example/paid:free',pricing:{prompt:'0.01',completion:'0'}}]});
  assert.equal(catalog.length,1);
  assert.deepEqual(selectReasoningControl(catalog,'deep',20)?.control,{kind:'effort',value:'max',maxOutput:12000,label:'max effort'});
  assert.equal(selectReasoningControl(catalog,'balanced',20)?.control.label,'high effort');
  assert.equal(selectReasoningControl(catalog,'fast',20)?.control.label,'low effort');
  assert.equal(selectReasoningControl(catalog,'deep',1000000),undefined);
  assert.equal(selectReasoningControl(catalog,'deep',10,'example/not-listed:free'),undefined);
});
test('no invented efforts: declared all, partial, budget, and default-only',()=>{
  const cap=(raw:unknown)=>parseReasoningCapability(raw,['reasoning']);
  assert.equal(routerReasoningControl(cap({supported_efforts:null}),'deep')?.label,'max effort');
  assert.equal(routerReasoningControl(cap({supported_efforts:['high']}),'balanced'),undefined);
  assert.equal(routerReasoningControl(cap({supports_max_tokens:true}),'deep')?.label,'6,144 thinking-token budget');
  assert.equal(routerReasoningControl(cap({mandatory:true}),'balanced')?.kind,'default');
  assert.equal(routerReasoningControl(cap({mandatory:true}),'deep'),undefined);
  assert.equal(routerReasoningControl(cap(undefined),'deep'),undefined);
});
test('reasoning controls need valid routing and explicit Google consent',()=>{
  const valid=new Set(['gemini-helium','gemini-not-supported']);
  assert.equal(validateChat(input,valid).reasoningMode,'deep');
  assert.throws(()=>validateChat({...input,reasoningMode:'turbo'},valid),/reasoning/);
  assert.throws(()=>validateChat({...input,routing:undefined},valid),/routing|reasoning/);
  assert.throws(()=>validateChat({...input,provider:'google',routing:undefined,modelId:'gemini-helium'},valid),/Confirm Google/);
  assert.throws(()=>validateChat({...input,provider:'google',routing:undefined,modelId:'gemini-not-supported',allowGoogle:true},valid),/thinking|reasoning/);
  assert.equal(validateChat({...input,provider:'google',routing:undefined,modelId:'gemini-helium',allowGoogle:true},valid).reasoningMode,'deep');
});
test('explicit depth uses zero price, requires controls, filters structured and split hidden traces',async()=>{
  const events:ChatEvent[]=[];
  const result=await runCompletion(input,'fixture',signal(),e=>events.push(e),fetcher(async(url,init)=>{
    if(url.endsWith('/models'))return Response.json({data:[free]});
    const b=JSON.parse(init!.body as string);
    assert.equal(b.model,free.id);
    assert.equal(b.max_tokens,12000);
    assert.deepEqual(b.reasoning,{effort:'max',exclude:true});
    assert.deepEqual(b.provider,{max_price:{prompt:0,completion:0,request:0},allow_fallbacks:false,require_parameters:true});
    return sse([{choices:[{delta:{reasoning:'PRIVATE'}}]},...['<th','ink>PRIVATE','</think>Useful ','answer.'].map(content=>({choices:[{delta:{content},finish_reason:null}]})),{model:free.id,choices:[{delta:{},finish_reason:'stop'}]},'[DONE]']);
  }));
  assert.equal(result.reply,'Useful answer.');
  assert.doesNotMatch(JSON.stringify(events),/PRIVATE/);
  assert.match(JSON.stringify(events[0]),/max effort/);
});
test('unsupported, paid, and unavailable catalogs fail closed; no cross-model fallback',async()=>{
  for(const catalog of [[],[{...free,pricing:{prompt:'1',completion:'0'}}],[{...free,reasoning:{supported_efforts:['low']}}]]){
    let count=0;
    await assert.rejects(runCompletion({...input,allowFallback:true},'fixture',signal(),()=>{},fetcher(async(url)=>{count++;assert.match(url,/models$/);return Response.json({data:catalog})})),/zero-price model/);
    assert.equal(count,1);
  }
  let posts=0;
  await assert.rejects(runCompletion({...input,allowFallback:true},'fixture',signal(),()=>{},fetcher(async(url)=>{if(url.endsWith('/models'))return Response.json({data:[free]});posts++;return new Response(null,{status:429})})),/quota/);
  assert.equal(posts,1);
});
test('Google thinking levels and budgets use correct API field and never expose thought parts',async()=>{
  assert.deepEqual(googleReasoningParameters(googleReasoningControl('gemini-2.5-flash-lite','deep')!),{thinkingBudget:6144,includeThoughts:false});
  const events:ChatEvent[]=[];
  const result=await runCompletion({...input,provider:'google',modelId:'gemini-helium',routing:undefined,allowGoogle:true},'fixture-secret',signal(),e=>events.push(e),fetcher(async(url,init)=>{
    assert.doesNotMatch(url,/fixture-secret/);
    assert.equal((init!.headers as Record<string,string>)['x-goog-api-key'],'fixture-secret');
    const b=JSON.parse(init!.body as string);
    assert.deepEqual(b.generationConfig.thinkingConfig,{thinkingLevel:'xhigh',includeThoughts:false});
    return sse([{candidates:[{content:{parts:[{thought:true,text:'PRIVATE'},{text:'Clear answer.'}]},finishReason:'STOP'}]}]);
  }));
  assert.equal(result.reply,'Clear answer.');assert.doesNotMatch(JSON.stringify(events),/PRIVATE|fixture-secret/);
});
test('inline reasoning filter never outputs text inside an unclosed wrapper',()=>{
  const f=new AnswerOnlyFilter();
  assert.equal(f.push('Answer<th'), 'Answer');
  assert.equal(f.push('inking>secret'), '');
  assert.equal(f.push('',true),'');
});
