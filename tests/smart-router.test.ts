import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyTask,chooseSmartModel,modelExitReason,modelRetryDelay} from '../src/lib/intelligence/smart-router';
import {parseFreeCatalog} from '../src/lib/intelligence/catalog';
import {runCompletion} from '../src/lib/intelligence/providers';
import {validateChat,type ChatRequest,type ChatEvent} from '../src/lib/intelligence/protocol';
import {rollingChatHistory,handoffInstruction} from '../src/lib/intelligence/continuation';
const fixture=(id:string,description:string,context=128000,reasoning=false,pricing:object={})=>({
 id:'example/'+id+':free',name:id,description,context_length:context,architecture:{input_modalities:['text'],output_modalities:['text']},
 supported_parameters:reasoning?['reasoning']:[],top_provider:{max_completion_tokens:8192},pricing:{prompt:'0',completion:'0',request:'0',internal_reasoning:'0',...pricing}
});
const raw=[fixture('coder','Coding, programming and software engineering model',128000,true),fixture('reason','Reasoning and logic model',200000,true),fixture('writer','Creative writing and storytelling',64000),fixture('small','Coding',4096),fixture('paid','Coding',64000,true,{completion:'0.1'}),fixture('cached','Coding',64000,true,{input_cache_write:'0.01'}),fixture('peak','Coding',64000,true,{overrides:[{min_prompt_tokens:10000,prompt:'0.01'}]})];
const models=parseFreeCatalog({data:raw});
const input:ChatRequest={provider:'openrouter',modelId:'openrouter/free',routing:'auto',messages:[{role:'user',content:'Build a website in HTML'}],stream:true,allowFallback:true};
const signal=()=>new AbortController().signal;
const sse=(events:unknown[])=>new Response(events.map(x=>'data: '+(typeof x==='string'?x:JSON.stringify(x))+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
test('classifies actual requests and ranks verified price/capability/context metadata deterministically',()=>{
 assert.equal(classifyTask('Build a website with HTML'),'coding');
 assert.equal(classifyTask('Prove this equation'),'reasoning');
 assert.equal(classifyTask('Write a brand caption'),'writing');
 assert.equal(classifyTask('What is Kenya?'),'general');
 assert.equal(models.some(m=>/paid|cached|peak/.test(m.id)),false);
 assert.equal(chooseSmartModel(models,'coding',5000)?.model.id,'example/coder:free');
 assert.equal(chooseSmartModel(models,'reasoning',5000)?.model.id,'example/reason:free');
 assert.equal(chooseSmartModel(models,'writing',5000)?.model.id,'example/writer:free');
 assert.equal(chooseSmartModel(models,'coding',140000)?.model.id,'example/reason:free');
 assert.equal(chooseSmartModel(models,'coding',201000),undefined);
 const r=chooseSmartModel(models,'coding',5000,{blocked:['example/coder:free'],used:['example/reason:free'],previous:'example/reason:free'});
 assert.equal(r?.model.id,'example/writer:free');
 assert.equal(chooseSmartModel(models,'coding',5000,{blocked:['example/coder:free','example/reason:free','example/writer:free'],used:[]}),undefined);
});
test('strict rotation request accepts only free OpenRouter model IDs and fixed categories',()=>{
 validateChat({...input,autoTask:'coding',rotation:{blocked:['example/coder:free'],used:['example/reason:free'],previous:'example/coder:free'}},new Set());
 for(const invalid of [
  {...input,autoTask:'invented'}, {...input,rotation:{blocked:['google/gemini'],used:[]}},
  {...input,modelId:'example/coder:free'}, {...input,reasoningMode:'deep'}
 ])assert.throws(()=>validateChat(invalid,new Set()));
});
test('model-specific capacity distinguished from shared quota/credit/policy and unknown errors',()=>{
 const rate={error:{code:429,metadata:{error_type:'rate_limit_exceeded',provider_code:'rate_limited'}}};
 assert.equal(modelExitReason(429,rate),'provider-capacity');
 assert.equal(modelExitReason(429,{error:{code:429,metadata:{error_type:'rate_limit_exceeded'}}}),undefined);
 assert.equal(modelExitReason(429,{error:{...rate.error,metadata:{...rate.error.metadata,limit_source:'openrouter_guardrail_rate_limit'}}}),undefined);
 assert.equal(modelExitReason(429,rate,new Headers({'X-RateLimit-Limit':'20'})),undefined);
 assert.equal(modelExitReason(429,rate,new Headers({'Retry-After':'30'})),'provider-capacity');
 assert.equal(modelExitReason(429,rate,new Headers({'Retry-After':'61'})),undefined);
 assert.equal(modelExitReason(429,rate,new Headers({'X-Should-Retry':'false'})),undefined);
 assert.equal(modelRetryDelay(new Headers({'Retry-After':'2'})),2000);
 assert.equal(modelExitReason(429,{...rate,openrouter_metadata:{is_byok:true}}),undefined);
 assert.equal(modelExitReason(402,rate),undefined);
 assert.equal(modelExitReason(403,{error:{metadata:{error_type:'refusal'}}}),undefined);
 assert.equal(modelExitReason(503,{error:{metadata:{error_type:'provider_overloaded'}}}),'provider-capacity');
 assert.equal(modelExitReason(400,{error:{metadata:{error_type:'context_length_exceeded'}}}),'context-window');
});
test('server selects verified free model, bounded output, rotates distinct model under same price ceiling',async()=>{
 const calls:string[]=[];const events:ChatEvent[]=[];
 const transport=(async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/models'))return Response.json({data:raw});
  const body=JSON.parse(String(init?.body));calls.push(body.model);
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
  assert.deepEqual(body.provider.max_price,{prompt:0,completion:0,request:0});
  assert.ok(body.max_tokens<=8192);
  return sse([{choices:[{delta:{content:'visible'}}]},{choices:[{delta:{},finish_reason:'stop'}]},'[DONE]']);
 }) as typeof fetch;
 await runCompletion(input,'fixture',signal(),e=>events.push(e),transport);
 await runCompletion({...input,rotation:{blocked:[],used:['example/coder:free'],previous:'example/coder:free'}},'fixture',signal(),()=>{},transport);
 assert.deepEqual(calls,['example/coder:free','example/reason:free']);
 assert.ok(events[0].type==='route'&&events[0].task==='coding'&&events[0].contextLength===128000);
});
test('server sanitizes model exit metadata, stops unknown 429/402 without fallback',async()=>{
 for(const [status,metadata,expected] of [
  [429,{error_type:'rate_limit_exceeded',provider_code:'rate_limited',raw:'PRIVATE_RAW'},'provider-capacity'],
  [429,{error_type:'rate_limit_exceeded'},undefined],
  [402,{error_type:'payment_required'},undefined],
  [503,{error_type:'provider_overloaded'},'provider-capacity']
 ] as const){
  let calls=0;
  const transport=(async(url:string)=>{
   if(url.endsWith('/models'))return Response.json({data:raw});
   calls++;return Response.json({error:{code:status,message:'PRIVATE_RAW',metadata}},{status});
  }) as typeof fetch;
  await assert.rejects(runCompletion(input,'fixture',signal(),()=>{},transport),(e:any)=>{
   assert.equal(e.status,status);assert.equal(e.modelExit?.reason,expected);
   if(expected)assert.equal(e.modelExit.modelId,'example/coder:free');
   assert.doesNotMatch(e.message,/PRIVATE_RAW/);
   return true;
  });
  assert.equal(calls,1);
 }
});
test('structured handoff is extractive, exact goal and code tail retained, no fake summary claims',()=>{
 const answer='# Actual heading\n'+('Previous real text\n'.repeat(5000))+'\n```html\n<div>last fragment';
 const h=handoffInstruction(answer);
 assert.match(h,/Actual heading/);assert.match(h,/Do not emit another opening fence/);assert.match(h,/Outstanding work/);
 const task={role:'user' as const,content:'Build the exact original website and honor my attached skill'};
 const history=rollingChatHistory([task],answer,{...input,context:[{kind:'skill',title:'Style',text:'Use black theme'}]});
 assert.deepEqual(history[0],task);assert.equal(history[1].content.length,28000);assert.ok(history[1].content.endsWith('<div>last fragment'));
 assert.match(history[2].content,/Structured model handoff/);
});
test('typed midstream error preserves emitted text and returns only sanitized model exit; global 429 stops',async()=>{
 for(const metadata of [{error_type:'rate_limit_exceeded',provider_code:'rate_limited',raw:'PRIVATE_RAW'},{error_type:'rate_limit_exceeded'}]){
  const events:ChatEvent[]=[];let requests=0;
  const transport=(async(url:string)=>{
   if(url.endsWith('/models'))return Response.json({data:raw});
   requests++;
   return sse([{choices:[{delta:{content:'Actual visible partial'}}]},{error:{code:429,message:'PRIVATE_RAW',metadata}}]);
  }) as typeof fetch;
  await assert.rejects(runCompletion(input,'fixture',signal(),e=>events.push(e),transport),(e:any)=>{
   assert.equal(Boolean(e.modelExit),'provider_code' in metadata);
   assert.doesNotMatch(JSON.stringify(e),/PRIVATE_RAW/);
   return true;
  });
  assert.equal(requests,1);
  assert.ok(events.some(e=>e.type==='delta'&&e.content==='Actual visible partial'));
 }
});
test('exhausted verified pool never falls back to an unverified router or paid model',async()=>{
 let requests=0;
 const transport=(async(url:string)=>{
  if(url.endsWith('/models'))return Response.json({data:raw});
  requests++;throw Error('must not call inference');
 }) as typeof fetch;
 await assert.rejects(runCompletion({...input,rotation:{blocked:models.map(m=>m.id),used:[]}},'fixture',signal(),()=>{},transport),/No other verified zero-price model/);
 assert.equal(requests,0);
});
test('smart generic pre-output HTTP 503 retries the same model but never stacks on typed rotation',async()=>{
 for(const typedSecond of [false,true]){
  let posts=0;
  const transport=(async(url:string,init?:RequestInit)=>{
   if(url.endsWith('/models'))return Response.json({data:raw});
   const body=JSON.parse(String(init?.body));
   assert.equal(body.model,'example/coder:free');
   posts++;
   if(posts===1)return Response.json({error:{code:503,message:'Unavailable'}},{status:503});
   if(typedSecond)return Response.json({error:{code:503,metadata:{error_type:'provider_overloaded'}}},{status:503});
   return sse([{choices:[{delta:{content:'Recovered on same free model'}}]},{choices:[{delta:{},finish_reason:'stop'}]},'[DONE]']);
  }) as typeof fetch;
  if(typedSecond)await assert.rejects(runCompletion(input,'fixture',signal(),()=>{},transport),(e:any)=>e.modelExit?.reason==='provider-capacity');
  else assert.equal((await runCompletion(input,'fixture',signal(),()=>{},transport)).reply,'Recovered on same free model');
  assert.equal(posts,2);
 }
});
test('smart untyped HTTP 503 honors long Retry-After and allows one bounded rotation',async()=>{
 for(const longWait of [true,false]){
  let posts=0;
  const transport=(async(url:string)=>{
   if(url.endsWith('/models'))return Response.json({data:raw});
   posts++;return Response.json({error:{code:503,message:'Unavailable'}},{status:503,headers:longWait?{'Retry-After':'30'}:{}});
  }) as typeof fetch;
  await assert.rejects(runCompletion(input,'fixture',signal(),()=>{},transport),(e:any)=>e.status===503&&(longWait?!e.modelExit:e.modelExit?.reason==='provider-unavailable'));
  assert.equal(posts,longWait?1:3);
 }
});
test('general Auto Router still filters accidental internal traces from reasoning-capable model',async()=>{
 const events:ChatEvent[]=[];
 const transport=(async(url:string)=>{
  if(url.endsWith('/models'))return Response.json({data:[raw[1]]});
  return sse([{choices:[{delta:{content:'<think>hidden internal reasoning</think>Visible answer'}}]},{choices:[{delta:{},finish_reason:'stop'}]},'[DONE]']);
 }) as typeof fetch;
 const result=await runCompletion({...input,autoTask:'general'},'fixture',signal(),e=>events.push(e),transport);
 assert.equal(result.reply,'Visible answer');
 assert.doesNotMatch(JSON.stringify(events),/hidden internal reasoning/);
});

test('documented shared upstream pool legacy 429 honors scoped wait; account-wide and ambiguous 429 stop',()=>{
 const legacy={error:{code:429,message:'Provider returned error',metadata:{provider_name:'Cerebras',raw:'PRIVATE_RAW',limit_source:'upstream_provider_shared_pool',retry_after_seconds:59}}};
 assert.equal(modelExitReason(429,legacy),'provider-capacity');
 assert.equal(modelRetryDelay(new Headers({'Retry-After':'60'}),0,legacy),60_000);
 assert.equal(modelRetryDelay(undefined,0,legacy),59_000);
 const withMeta=(meta:object)=>({...legacy,error:{...legacy.error,metadata:meta}});
 for(const limit_source of ['openrouter_guardrail_rate_limit','openrouter_key_limit','openrouter_new_account','unknown'])
   assert.equal(modelExitReason(429,withMeta({...legacy.error.metadata,limit_source})),undefined);
 for(const extra of [{scope:'api_key'},{is_byok:true},{retry_after_seconds:61},{provider_name:undefined},{error_type:'refusal'}])
   assert.equal(modelExitReason(429,withMeta({...legacy.error.metadata,...extra})),undefined);
 assert.equal(modelExitReason(429,legacy,new Headers({'X-RateLimit-Reset':'123'})),undefined);
 assert.equal(modelExitReason(429,legacy,new Headers({'X-Should-Retry':'false'})),undefined);
 assert.equal(modelExitReason(429,{error:{code:429,metadata:{provider_name:'Cerebras',raw:'rate limit'}}}),undefined);
});

test('documented terminal SSE envelope without provider_code rotates only with matching accepted model and preserves partial output',async()=>{
 const packet={id:'gen-fixture',object:'chat.completion.chunk',created:1234567890,model:'example/coder:free',provider:'OpenAI',error:{code:429,message:'Rate limit exceeded',metadata:{error_type:'rate_limit_exceeded'}},choices:[{index:0,delta:{content:''},finish_reason:'error'}]};
 const legacy502={...packet,error:{code:502,message:'Provider disconnected unexpectedly'}};
 const legacy429={...packet,error:{code:429,message:'Rate limit exceeded'}};
 for(const header of ['X-RateLimit-Remaining','X-RateLimit-Remaining-Tokens','X-RateLimit-Remaining-Requests'])
   assert.equal(modelExitReason(429,legacy429,new Headers({[header]:'0'}),'example/coder:free'),undefined);
 assert.equal(modelExitReason(429,legacy429),undefined);
 for(const [failure,rotation] of [
  [packet,'provider-capacity'],[legacy502,'provider-unavailable'],[legacy429,'provider-capacity'],
  [{...legacy429,error:{code:429,message:'Daily quota exhausted'}},undefined],
  [{...legacy429,error:{code:429,message:'Rate limit exceeded',metadata:{limit_source:'openrouter_key_limit'}}},undefined],
  [{...packet,model:'example/wrong:free'},undefined],
  [{...packet,provider:''},undefined],
  [{...packet,choices:[{finish_reason:'stop'}]},undefined],
  [{...packet,error:{...packet.error,metadata:{error_type:'rate_limit_exceeded',limit_source:'openrouter_guardrail_rate_limit'}}},undefined],
  [{...packet,openrouter_metadata:{is_byok:true}},undefined],
 ] as const){
  const events:ChatEvent[]=[];let calls=0;
  const transport=(async(url:string)=>{
   if(url.endsWith('/models'))return Response.json({data:raw});
   calls++;return sse([{choices:[{delta:{content:'Preserved partial text'}}]},failure]);
  }) as typeof fetch;
  await assert.rejects(runCompletion(input,'fixture',signal(),event=>events.push(event),transport),(e:any)=>{
   assert.equal(e.modelExit?.reason,rotation);return true;
  });
  assert.equal(calls,1);assert.deepEqual(events.filter(e=>e.type==='delta'),[{type:'delta',content:'Preserved partial text'}]);
 }
});

test('HTTP 200 JSON provider failure, scoped cooldown, and zero-visible output limit get safe model exits',async()=>{
 const packet={error:{code:429,metadata:{provider_name:'Cerebras',limit_source:'upstream_provider_shared_pool',retry_after_seconds:59}}};
 for(const [res,reason,delay] of [
   [()=>Response.json(packet),'provider-capacity',59_000],
   [()=>Response.json({error:{code:429,metadata:{error_type:'rate_limit_exceeded'}}}),undefined,undefined],
   [()=>sse([{choices:[{delta:{reasoning:'hidden'},finish_reason:'length'}]},'[DONE]']),'output-limit',undefined],
 ] as const){
  let calls=0;
  const transport=(async(url:string)=>{
   if(url.endsWith('/models'))return Response.json({data:raw});
   calls++;return res();
  }) as typeof fetch;
  await assert.rejects(runCompletion(input,'fixture',signal(),()=>{},transport),(e:any)=>{
    assert.equal(e.modelExit?.reason,reason);assert.equal(e.modelExit?.retryAfterMs,delay);return true;
  });assert.equal(calls,1);
 }
});

test('generic 503 cannot repeatedly rotate or treat explicit policy/account limits as overload',async()=>{
 for(const [payload,headers,blocked,expected] of [
  [{error:{code:503,message:'Unavailable'}},{},['example/writer:free'],3],
  [{error:{code:503,message:'No endpoints match your data policy'}},{},[],1],
  [{error:{code:503,message:'Unavailable',metadata:{limit_source:'openrouter_guardrail_rate_limit'}}},{},[],1],
  [{error:{code:503,message:'Unavailable'}},{'X-Should-Retry':'false'},[],1],
  [{error:{code:503,message:'Unavailable'}},{'X-RateLimit-Reset':'123'},[],1]
 ] as const) {
  let calls=0;
  const transport=(async(url:string)=>{
   if(url.endsWith('/models'))return Response.json({data:raw});
   calls++;return Response.json(payload,{status:503,headers:headers as HeadersInit});
  }) as typeof fetch;
  await assert.rejects(runCompletion({...input,rotation:{blocked:[...blocked],used:[]}},'fixture',signal(),()=>{},transport),(e:any)=>!e.modelExit);
  assert.equal(calls,expected);
 }
});
