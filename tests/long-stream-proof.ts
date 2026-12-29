/** Real elapsed-time regression above the old 55-second cap.
 * Uses only an in-process mocked provider, no network, keys or billing.
 * Run: node --import tsx --test tests/long-stream-proof.ts
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {POST,maxDuration} from '../src/app/api/chat/route';
import {MAX_DURATION_MS,readChatEvents,type ChatEvent} from '../src/lib/intelligence/protocol';

test('an active response survives the old 55s deadline, emits keepalives and completes', {timeout:90_000}, async()=>{
  assert.equal(maxDuration,300);
  assert.equal(MAX_DURATION_MS,280_000);
  const original=globalThis.fetch;
  const originalPassword=process.env.MEGAN_WORKSPACE_PASSWORD;
  let calls=0,providerSignal:AbortSignal|undefined;
  const before=Date.now();
  try {
    delete process.env.MEGAN_WORKSPACE_PASSWORD;
    globalThis.fetch=(async(url:RequestInfo|URL,init?:RequestInit)=>{
      calls++;assert.match(String(url),/^https:\/\/openrouter\.ai\//);providerSignal=init?.signal||undefined;
      const encoder=new TextEncoder();
      let timer:ReturnType<typeof setTimeout>;
      return new Response(new ReadableStream<Uint8Array>({
        start(controller){
          const send=(data:unknown)=>controller.enqueue(encoder.encode('data: '+JSON.stringify(data)+'\n\n'));
          send({choices:[{delta:{content:'long '}}]});
          timer=setTimeout(()=>{
            send({choices:[{delta:{content:'response'},finish_reason:'stop'}]});
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));controller.close();
          },58_000);
          providerSignal!.addEventListener('abort',()=>{clearTimeout(timer);try{controller.error(new Error('cancelled'))}catch{}},{once:true});
        },
        cancel(){clearTimeout(timer);}
      }),{headers:{'Content-Type':'text/event-stream'}});
    }) as typeof fetch;
    const req=new Request('https://example.test/api/chat',{method:'POST',body:JSON.stringify({provider:'openrouter',modelId:'openrouter/free',messages:[{role:'user',content:'Fixture'}],stream:true,apiKey:'fixture-only'})});
    const response=await POST(req);assert.equal(response.status,200);
    const events:ChatEvent[]=[];for await(const e of readChatEvents(response.body))events.push(e);
    assert.ok(Date.now()-before>=55_000);assert.equal(events.at(-1)?.type,'done');
    assert.equal(events.filter(e=>e.type==='delta').map(e=>e.content).join(''),'long response');
    assert.ok(events.filter(e=>e.type==='heartbeat').length>=3);assert.equal(calls,1);
    assert.equal(providerSignal?.aborted,false);
  }finally{
    globalThis.fetch=original;
    if(originalPassword===undefined)delete process.env.MEGAN_WORKSPACE_PASSWORD;else process.env.MEGAN_WORKSPACE_PASSWORD=originalPassword;
  }
});
