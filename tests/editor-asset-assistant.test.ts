import test from 'node:test';
import assert from 'node:assert/strict';
import {runCompletion} from '../src/lib/intelligence/providers';
import {validateChat,type ChatEvent} from '../src/lib/intelligence/protocol';
import {assistantChatRequest,directAssetPlan,parseAssistantReply,planWithAI,validateAssistantInput,type AssetAssistantInput} from '../src/lib/openverse/asset-assistant';

const sound:AssetAssistantInput={prompt:'Find me a deep cinematic whoosh for my video',kind:'auto',license:'cc0'};
const image:AssetAssistantInput={prompt:'Could you please find me a photo of mountains at sunrise?',kind:'auto',license:'commercial'};
const signal=()=>new AbortController().signal;
const stream=(events:unknown[])=>new Response(events.map(e=>JSON.stringify(e)+'\n').join(''),{status:200,headers:{'Content-Type':'application/x-ndjson; charset=utf-8'}});
const route={type:'route',provider:'openrouter',modelId:'fixture/model:free',fallback:false,reasoning:false};
const done={type:'done',provider:'openrouter',modelId:'fixture/model:free',truncated:false,latency:.1};
const response=(reply:unknown,extra:Record<string,unknown>={})=>stream([route,{type:'delta',content:reply},{...done,...extra}]);
const screenshot:AssetAssistantInput={prompt:'find me a cinematic smooth transsion sound',kind:'auto',license:'cc0'};

test('direct natural-language intent uses one bounded query and preserves the explicit license',()=>{
 assert.deepEqual(directAssetPlan(sound),{kind:'audio',query:'deep cinematic whoosh',license:'cc0'});
 assert.deepEqual(directAssetPlan(image),{kind:'image',query:'mountains at sunrise',license:'commercial'});
 assert.equal(directAssetPlan({...sound,prompt:'Find me a car engine revving sound, no music'}).kind,'audio');
 assert.deepEqual(directAssetPlan({...image,prompt:'Find me a photo of a piano'}),{kind:'image',query:'piano',license:'commercial'});
 assert.equal(directAssetPlan({...image,prompt:'A blue abstract gradient',kind:'image'}).kind,'image');
 assert.throws(()=>directAssetPlan({...image,prompt:'Something cinematic'}),/Choose Sound effects or Images/);
});

test('screenshot phrase normalizes to a single concrete whoosh search without losing explicit sound details',()=>{
 assert.deepEqual(directAssetPlan(screenshot),{kind:'audio',query:'smooth whoosh',license:'cc0'});
 assert.deepEqual(directAssetPlan({...screenshot,prompt:'Find a soft fast transition sound effect'}),{kind:'audio',query:'soft fast whoosh',license:'cc0'});
 assert.equal(directAssetPlan({...screenshot,prompt:'Find the car engine transition sound'}).query,'car engine transition');
 assert.equal(directAssetPlan({...screenshot,prompt:'Find a door slamming sound'}).query,'door slam');
 assert.equal(directAssetPlan({...screenshot,prompt:'Find a camera shutter sound'}).query,'camera shutter click');
 assert.equal(directAssetPlan({...screenshot,prompt:'Find foot steps'}).query,'footsteps');
 assert.equal(directAssetPlan({...image,prompt:'Photo of a transition'}).query,'transition');
 assert.equal(parseAssistantReply('{"kind":"audio","query":"cinematic smooth transsion sound"}',screenshot).query,'smooth whoosh');
});

test('no accidental music search, credentials or links; unsupported input fails before provider call',()=>{
 for(const prompt of ['Find a famous song for the intro','Music loop','I need a piano sound effect','Find a melody with guitar','https://example.org/song','Find image with password: secret','sk-or-v1-123456789012345678901234567890','x'.repeat(481)])
  assert.throws(()=>validateAssistantInput({...sound,prompt}),Error,prompt);
 assert.throws(()=>validateAssistantInput({...sound,prompt:'sound\x01bad'}));
 assert.throws(()=>validateAssistantInput({...sound,kind:'music' as any}));
});

test('model reply is only a validated one-query plan, never an executable result or a broader license',()=>{
 assert.deepEqual(parseAssistantReply('{"kind":"audio","query":"cinematic air whoosh"}',sound),{kind:'audio',query:'cinematic air whoosh',license:'cc0'});
 assert.deepEqual(parseAssistantReply(String.fromCharCode(96).repeat(3)+'json\n{"kind":"image","query":"golden mountains sunrise"}\n'+String.fromCharCode(96).repeat(3),image),{kind:'image',query:'golden mountains sunrise',license:'commercial'});
 for(const value of ['not JSON','{"kind":"audio","query":"guitar melody"}','{"kind":"image","query":"blue sky"}','{"kind":"audio","query":"https://bad.test"}','{"kind":"audio","query":"whoosh","license":"commercial"}','{"kind":"audio","query":"whoosh","url":"https://bad.test"}','{"kind":"video","query":"x"}','{"kind":"audio","query":"<script>"}',JSON.stringify({kind:'audio',query:'s'.repeat(121)})])
  assert.throws(()=>parseAssistantReply(value,sound),Error,value);
});

test('AI reuses verified automatic free Chat route, no timeline, plugin calls, user key or history in request',async()=>{
 const result=await planWithAI('fixture-account',sound,signal(),async (url,init)=>{
  assert.equal(url,'/api/chat');
  const b=JSON.parse(String(init?.body));assert.deepEqual(b,assistantChatRequest('fixture-account',sound));
  assert.equal(b.modelId,'openrouter/free');assert.equal(b.routing,'auto');assert.equal(b.stream,true);assert.equal(b.allowFallback,false);assert.equal(b.allowGoogle,false);assert.equal(b.autoTools,false);
  assert.equal(b.accountId,'fixture-account');assert.deepEqual(JSON.parse(b.messages[0].content),{description:sound.prompt,category:'auto'});assert.equal(b.messages.length,1);
  for(const field of ['context','conversationId','apiKey','timeline','assets'])assert.equal(field in b,false);
  return response('{"kind":"audio","query":"fast air transition whoosh"}',{modelId:'fixture/model'});
 });
 assert.equal(result.method,'ai');assert.equal(result.model,'fixture/model:free');assert.equal(result.search.query,'fast air transition whoosh');
});

test('real server completion contract: live-catalog free route plus canonical provider model alias',async()=>{
 const request=validateChat(assistantChatRequest('fixture-account',screenshot),new Set());
 const catalog={id:'fixture/model:free',name:'Fixture model',description:'Fast instruction-tuned text model',context_length:16000,architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:[],pricing:{prompt:'0',completion:'0',request:'0'}};
 const calls:string[]=[],events:ChatEvent[]=[];
 const transport:typeof fetch=async(url,init)=>{
  calls.push(String(url));
  if(String(url).endsWith('/models'))return Response.json({data:[{...catalog,id:'fixture/paid:free',pricing:{prompt:'0.1',completion:'0'}},catalog]});
  const body=JSON.parse(String(init?.body));assert.equal(body.model,'fixture/model:free');assert.deepEqual(body.provider.max_price,{prompt:0,completion:0,request:0});assert.equal(body.provider.allow_fallbacks,false);
  return new Response([
   {model:'fixture/model',choices:[{delta:{content:'{"kind":"audio","query":"smooth whoosh"}'},finish_reason:null}]},
   {model:'fixture/model',choices:[{delta:{},finish_reason:'stop'}]}
  ].map(x=>'data: '+JSON.stringify(x)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
 };
 const completed=await runCompletion(request,'fixture-no-real-key',signal(),event=>events.push(event),transport);
 assert.equal(completed.modelId,'fixture/model');assert.equal(completed.truncated,false);
 assert.equal(events.find(e=>e.type==='route')?.modelId,'fixture/model:free');assert.equal(calls.length,2);
 const plan=await planWithAI('fixture-account',screenshot,signal(),async()=>stream([...events,{type:'done',provider:completed.provider,modelId:completed.modelId,truncated:completed.truncated,latency:.1}]));
 assert.equal(plan.method,'ai');assert.equal(plan.model,'fixture/model:free');assert.equal(plan.search.query,'smooth whoosh');
});

test('strict response proof rejects no route, mismatched route, paid route, fallback, truncation, missing done or injected tools',async()=>{
 const delta={type:'delta',content:'{"kind":"audio","query":"whoosh"}'};
 for(const events of [
  [delta,done],[route,delta,{...done,modelId:'other/model'}],[{...route,modelId:'fixture/model'},delta,done],
  [{...route,fallback:true},delta,done],[route,delta,{...done,truncated:true}],[route,delta],
  [route,delta,{type:'tool',name:'external-run'},done],[route,route,delta,done],[route,delta,done,{type:'heartbeat'}],
  [route,delta,{...done,clarification:[]}]
 ]){
  const plan=await planWithAI('fixture-account',screenshot,signal(),async()=>stream(events));
  assert.equal(plan.method,'direct');assert.equal(plan.search.query,'smooth whoosh');assert.match(plan.notice!,/no paid fallback/i);
 }
 const bare=await planWithAI('fixture-account',screenshot,signal(),async()=>Response.json({reply:delta.content,provider:'openrouter',modelId:'fixture/model:free',truncated:false}));
 assert.equal(bare.method,'direct');assert.equal(bare.search.query,'smooth whoosh');
});

test('missing key, quota, invalid or paid model reply all explicitly use deterministic fallback',async()=>{
 for(const make of [
  ()=>new Response('{}',{status:401}),()=>new Response('{}',{status:429}),()=>new Response('{}',{status:503}),
  ()=>response('{"kind":"audio","query":"music loop"}'),()=>response('{"kind":"audio","query":"whoosh"}',{modelId:'fixture/paid'}),()=>response('{"kind":"audio","query":"whoosh"}',{provider:'google'}),()=>response('{"kind":"audio","query":"whoosh"}',{truncated:true}),()=>new Response('x'.repeat(9000),{headers:{'Content-Type':'application/x-ndjson'}})
 ]){
  const result=await planWithAI('fixture-account',sound,signal(),async()=>make());
  assert.equal(result.method,'direct');assert.equal(result.search.query,'deep cinematic whoosh');assert.match(result.notice!,/no paid fallback/i);assert.equal(result.model,undefined);
 }
 const screenshotFallback=await planWithAI('fixture-account',screenshot,signal(),async()=>new Response('{}',{status:429}));assert.equal(screenshotFallback.search.query,'smooth whoosh');assert.match(screenshotFallback.notice!,/quota or capacity/);
});

test('stop or stale account never starts an asset search fallback',async()=>{
 const c=new AbortController();
 await assert.rejects(planWithAI('fixture-account',sound,c.signal,async()=>{c.abort();throw Error('stopped')}),{name:'AbortError'});
 await assert.rejects(planWithAI('fixture-account',sound,signal(),async()=>new Response('{}',{status:409})),/sign-in changed/);
 c.abort();let calls=0;
 await assert.rejects(planWithAI('fixture-account',sound,c.signal,async()=>{calls++;return response('{"kind":"audio","query":"x"}')}),{name:'AbortError'});
 assert.equal(calls,0);
});

test('explicit music request never invokes even the free model',async()=>{
 let calls=0;
 await assert.rejects(planWithAI('fixture-account',{...sound,prompt:'Find a song for my edit'},signal(),async()=>{calls++;return response('{}')}),/not songs or music tracks/);
 assert.equal(calls,0);
});
