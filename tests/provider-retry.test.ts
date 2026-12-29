import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchWithTransientRetry, retryDelay } from '../src/lib/intelligence/provider-retry';
import { runCompletion } from '../src/lib/intelligence/providers';
import { POST } from '../src/app/api/chat/route';
import { readChatEvents, type ChatRequest, type ChatEvent } from '../src/lib/intelligence/protocol';

const key = 'fixture-only';
const google: ChatRequest = { provider:'google', modelId:'gemini-3.6-flash', allowGoogle:true,
  stream:true, messages:[{role:'user',content:'fixture'}] };
const fixture = (status:number, headers?:HeadersInit) => new Response(null,{status,headers});
const fetcher = (fn:(url:string,init?:RequestInit)=>Promise<Response>) => fn as typeof fetch;
const abort = () => new AbortController();
const sse = (items:unknown[]) => new Response(items.map(item=>'data: '+JSON.stringify(item)+'\n\n').join(''), {headers:{'Content-Type':'text/event-stream'}});
const success = () => sse([{ candidates:[{ content:{parts:[{text:'Recovered answer'}]}, finishReason:'STOP'}]}]);

test('bounded exponential jitter and reasonable Retry-After respected', () => {
  assert.equal(retryDelay(fixture(503),0,0,0),500);
  assert.equal(retryDelay(fixture(503),1,0,0),1000);
  assert.equal(retryDelay(fixture(503),2),undefined);
  assert.equal(retryDelay(fixture(503,{'Retry-After':'4'}),0,0,0.5),4125);
  assert.equal(retryDelay(fixture(503,{'Retry-After':new Date(4000).toUTCString()}),0,0,0),4000);
  for (const value of ['60','bogus']) assert.equal(retryDelay(fixture(503,{'Retry-After':value}),0),undefined);
  assert.equal(retryDelay(fixture(503,{'X-Should-Retry':'false'}),0),undefined);
  for (const status of [400,401,402,403,404,408,429,500,502,504]) assert.equal(retryDelay(fixture(status),0),undefined);
});
test('helper retries only confirmed 503; preserves request and releases rejected body',async()=>{
  const init={method:'POST',body:'fixture',signal:abort().signal};
  const calls:RequestInit[]=[]; const waits:number[]=[];
  let cancelled=false;
  const result=await fetchWithTransientRetry(fetcher(async(_url,options)=>{
    calls.push(options!);
    return calls.length===1?new Response(new ReadableStream({cancel(){cancelled=true}}),{status:503}):fixture(200);
  }), 'https://example.test', init, async delay=>{waits.push(delay)});
  assert.equal(result.status,200);assert.equal(cancelled,true);
  assert.deepEqual(calls,[init,init]);assert.equal(waits.length,1);
  let attempts=0;
  await assert.rejects(fetchWithTransientRetry(fetcher(async()=>{attempts++;throw Error('connection reset')}),'https://example.test',init),/connection reset/);
  assert.equal(attempts,1);
});
test('Gemini 503 recovers on same selected model/key; no new output or request on failure beyond retries',async()=>{
  let calls=0;const events:ChatEvent[]=[];
  const result=await runCompletion(google,key,abort().signal,e=>events.push(e),fetcher(async(url,init)=>{
    calls++;
    assert.match(url,/gemini-3.6-flash:streamGenerateContent/);
    assert.equal(new Headers(init?.headers).get('x-goog-api-key'),key);
    return calls===1?fixture(503):success();
  }));
  assert.equal(calls,2);assert.equal(result.reply,'Recovered answer');
  assert.equal(events.filter(x=>x.type==='delta').length,1);
  calls=0;
  await assert.rejects(runCompletion(google,key,abort().signal,()=>{},fetcher(async()=>{calls++;return fixture(503)})),/temporarily unavailable \(HTTP 503\)/);
  assert.equal(calls,3);
});
test('auth, billing, quota, long waits, and post-stream error never retry; partial visible content preserved',async()=>{
  for(const response of [()=>fixture(401),()=>fixture(402),()=>fixture(403),()=>fixture(429),()=>fixture(503,{'Retry-After':'60'}),()=>fixture(503,{'X-Should-Retry':'false'})]){
    let calls=0;
    await assert.rejects(runCompletion(google,key,abort().signal,()=>{},fetcher(async()=>{calls++;return response()})));
    assert.equal(calls,1);
  }
  const events:ChatEvent[]=[];let calls=0;
  await assert.rejects(runCompletion(google,key,abort().signal,e=>events.push(e),fetcher(async()=>{
    calls++;return sse([{candidates:[{content:{parts:[{text:'Partial answer'}]}}]}, {error:{code:503}}]);
  })));
  assert.equal(calls,1);
  assert.deepEqual(events.filter(x=>x.type==='delta'),[{type:'delta',content:'Partial answer'}]);
});
test('abort during retry wait cancels immediately and does not issue further POST',async()=>{
  const ctl=abort();let calls=0;
  await assert.rejects(runCompletion(google,key,ctl.signal,()=>{},fetcher(async()=>{
    calls++;setTimeout(()=>ctl.abort(),10);return fixture(503);
  })),/timed out or was stopped/);
  assert.equal(calls,1);
});
test('actual chat route handles transient Gemini 503 with one streamed answer and same model', async()=>{
  const old=globalThis.fetch, pwd=process.env.MEGAN_WORKSPACE_PASSWORD;let calls=0;
  try{
    delete process.env.MEGAN_WORKSPACE_PASSWORD;
    globalThis.fetch=fetcher(async(url,init)=>{
      calls++;assert.match(url,/gemini-3.6-flash/);
      assert.equal(new Headers(init?.headers).get('x-goog-api-key'),'AIza'+'a'.repeat(35));
      return calls===1?fixture(503):success();
    });
    const response=await POST(new Request('https://example.test/api/chat',{method:'POST',body:JSON.stringify({...google, apiKey:'AIza'+'a'.repeat(35)})}));
    assert.equal(response.status,200);const events:ChatEvent[]=[];
    for await(const event of readChatEvents(response.body))events.push(event);
    assert.equal(calls,2);assert.equal(events.filter(x=>x.type==='delta').length,1);
    assert.equal(events.at(-1)?.type,'done');
  }finally{globalThis.fetch=old;if(pwd!==undefined)process.env.MEGAN_WORKSPACE_PASSWORD=pwd;}
});
