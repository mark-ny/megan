import test from 'node:test';
import assert from 'node:assert/strict';
import {assistantChatRequest,directAssetPlan,parseAssistantReply,planWithAI,validateAssistantInput,type AssetAssistantInput} from '../src/lib/openverse/asset-assistant';

const sound:AssetAssistantInput={prompt:'Find me a deep cinematic whoosh for my video',kind:'auto',license:'cc0'};
const image:AssetAssistantInput={prompt:'Could you please find me a photo of mountains at sunrise?',kind:'auto',license:'commercial'};
const signal=()=>new AbortController().signal;
const response=(reply:unknown,extra:Record<string,unknown>={})=>new Response(JSON.stringify({provider:'openrouter',modelId:'fixture/model:free',truncated:false,reply,...extra}),{status:200});

test('direct natural-language intent uses one bounded query and preserves the explicit license',()=>{
 assert.deepEqual(directAssetPlan(sound),{kind:'audio',query:'deep cinematic whoosh',license:'cc0'});
 assert.deepEqual(directAssetPlan(image),{kind:'image',query:'mountains at sunrise',license:'commercial'});
 assert.equal(directAssetPlan({...sound,prompt:'Find me a car engine revving sound, no music'}).kind,'audio');
 assert.deepEqual(directAssetPlan({...image,prompt:'Find me a photo of a piano'}),{kind:'image',query:'piano',license:'commercial'});
 assert.equal(directAssetPlan({...image,prompt:'A blue abstract gradient',kind:'image'}).kind,'image');
 assert.throws(()=>directAssetPlan({...image,prompt:'Something cinematic'}),/Choose Sound effects or Images/);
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
  assert.equal(b.modelId,'openrouter/free');assert.equal(b.routing,'auto');assert.equal(b.allowFallback,false);assert.equal(b.allowGoogle,false);assert.equal(b.autoTools,false);
  assert.equal(b.accountId,'fixture-account');assert.deepEqual(JSON.parse(b.messages[0].content),{description:sound.prompt,category:'auto'});assert.equal(b.messages.length,1);
  for(const field of ['context','conversationId','apiKey','timeline','assets'])assert.equal(field in b,false);
  return response('{"kind":"audio","query":"fast air transition whoosh"}');
 });
 assert.equal(result.method,'ai');assert.equal(result.model,'fixture/model:free');assert.equal(result.search.query,'fast air transition whoosh');
});

test('missing key, quota, invalid or paid model reply all explicitly use deterministic fallback',async()=>{
 for(const make of [
  ()=>new Response('{}',{status:401}),()=>new Response('{}',{status:429}),()=>new Response('{}',{status:503}),
  ()=>response('{"kind":"audio","query":"music loop"}'),()=>response('{"kind":"audio","query":"whoosh"}',{modelId:'fixture/paid'}),()=>response('{"kind":"audio","query":"whoosh"}',{provider:'google'}),()=>response('{"kind":"audio","query":"whoosh"}',{truncated:true}),()=>new Response('x'.repeat(9000))
 ]){
  const result=await planWithAI('fixture-account',sound,signal(),async()=>make());
  assert.equal(result.method,'direct');assert.equal(result.search.query,'deep cinematic whoosh');assert.match(result.notice!,/no paid fallback/i);assert.equal(result.model,undefined);
 }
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
