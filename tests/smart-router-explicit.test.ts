import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runCompletion} from '../src/lib/intelligence/providers';
import {rollingChatHistory} from '../src/lib/intelligence/continuation';
import {validateChat,type ChatEvent,type ChatRequest} from '../src/lib/intelligence/protocol';
const catalog=JSON.parse(readFileSync(new URL('./live-free-catalog-20261229.json',import.meta.url),'utf8'));
const A='google/gemma-4-26b-a4b-it:free';
const input:ChatRequest={provider:'openrouter',modelId:A,routing:'selected',autoRotate:true,autoTask:'coding',allowFallback:true,stream:true,messages:[{role:'user',content:'Build the exact landing page'}]};
const signal=()=>new AbortController().signal;
const sse=(events:unknown[])=>new Response(events.map(x=>'data: '+(typeof x==='string'?x:JSON.stringify(x))+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
test('manual free initial choice is honored even when task ranking differs; typed capacity then distinct free auto model with merged answer',async()=>{
 const posts:string[]=[];const events:ChatEvent[]=[];
 const partial='Exact initial code and completed work. ';
 const transport=(async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/models'))return Response.json(catalog);
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
  const body=JSON.parse(String(init?.body));posts.push(body.model);
  assert.deepEqual(body.provider.max_price,{prompt:0,completion:0,request:0});
  if(posts.length===1)return sse([{choices:[{delta:{content:partial}}]},{error:{code:429,metadata:{error_type:'rate_limit_exceeded',provider_code:'rate_limited'}}}]);
  assert.equal(body.messages.at(-3)?.content,'Build the exact landing page');
  assert.equal(body.messages.at(-2)?.content,partial);
  assert.match(body.messages.at(-1)?.content,/Structured model handoff/);
  return sse([{choices:[{delta:{content:'The remaining code is complete.'}}]},{choices:[{delta:{},finish_reason:'stop'}]},'[DONE]']);
 }) as typeof fetch;
 let exit:any;
 await assert.rejects(runCompletion(input,'fixture',signal(),e=>events.push(e),transport),(e:any)=>{exit=e.modelExit;return exit?.modelId===A&&exit?.reason==='provider-capacity'});
 assert.ok(events.some(e=>e.type==='delta'&&e.content===partial));assert.deepEqual(posts,[A]);
 const metadata={provider:'openrouter' as const,modelId:'openrouter/free',routing:'auto' as const,autoTask:'coding' as const,stream:true,allowFallback:true,rotation:{blocked:[A],used:[A],previous:A}};
 const result=await runCompletion({...metadata,messages:rollingChatHistory(input.messages,partial,metadata)},'fixture',signal(),()=>{},transport);
 assert.equal(partial+result.reply,'Exact initial code and completed work. The remaining code is complete.');
 assert.equal(posts.length,2);assert.notEqual(posts[1],A);
});
test('manual initial verification fails closed if live catalog unavailable; no paid or unverified provider requests',async()=>{
 let posts=0;
 const transport=(async(url:string)=>{
  if(url.endsWith('/models'))return new Response(null,{status:503});
  posts++;throw Error('forbidden');
 }) as typeof fetch;
 await assert.rejects(runCompletion(input,'fixture',signal(),()=>{},transport),/Could not verify the free model catalog/);
 assert.equal(posts,0);
});
test('successfully fetched catalog lacking explicit model causes verified unavailable exit before inference',async()=>{
 let posts=0;
 const transport=(async(url:string)=>{
  if(url.endsWith('/models'))return Response.json({data:catalog.data.filter((m:any)=>m.id!==A)});
  posts++;throw Error('forbidden');
 }) as typeof fetch;
 await assert.rejects(runCompletion(input,'fixture',signal(),()=>{},transport),(e:any)=>e.modelExit?.modelId===A&&e.modelExit?.reason==='provider-unavailable');
 assert.equal(posts,0);
});
test('invalid Google/paid automatic rotation is rejected even if provider function is called directly',async()=>{
 let calls=0;
 const transport=(async()=>{calls++;throw Error('forbidden');}) as typeof fetch;
 await assert.rejects(runCompletion({...input,provider:'google',modelId:'gemini'},'fixture',signal(),()=>{},transport),/explicitly selected free/);
 assert.throws(()=>validateChat({...input,provider:'google',modelId:'gemini',allowGoogle:true},new Set(['gemini'])));
 await assert.rejects(runCompletion({...input,modelId:'example/paid'},'fixture',signal(),()=>{},transport),/explicitly selected free/);
 assert.equal(calls,0);
});
