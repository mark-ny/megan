import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runCompletion} from '../src/lib/intelligence/providers';
import {readChatEvents,eventLine,validateChat,type ChatEvent,type ChatRequest} from '../src/lib/intelligence/protocol';
import {parseFreeCatalog} from '../src/lib/intelligence/catalog';
import type {ToolInventory} from '../src/lib/intelligence/native-tools';
const model='z-ai/glm-5.3:free',key='test-api-key-only-not-real';
const request:ChatRequest={provider:'openrouter',modelId:model,stream:true,routing:'selected',messages:[{role:'user',content:'What is 2+3?'}],autoTools:true};
const inventory:ToolInventory={installed:['calculator','json-toolkit','developer-docs'],servers:[{pluginId:'external-demo',serverId:'demo'}]};
const cat={id:model,name:'Verified GLM test',context_length:128000,architecture:{input_modalities:['text'],output_modalities:['text']},pricing:{prompt:'0',completion:'0'},supported_parameters:['tools','tool_choice','temperature','response_format']};
const call=(id:string,name:string,args:unknown)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
const tool=(calls:unknown[])=>Response.json({model,choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:calls}}]});
const answer=(content='5')=>Response.json({model,choices:[{finish_reason:'stop',message:{role:'assistant',content}}]});
const normal=()=>new Response('data: '+JSON.stringify({model,choices:[{finish_reason:'stop',delta:{content:'Ordinary text'}}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
function transport(mock:(i:number,body:any)=>Response,catalog:unknown=cat){
 let calls=0;const payloads:any[]=[];
 const fetcher:typeof fetch=async(url,init)=>{
  if(String(url)==='https://openrouter.ai/api/v1/models')return Response.json({data:[catalog]});
  assert.equal(String(url),'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(init?.redirect,'error');
  const body=JSON.parse(String(init?.body));payloads.push(body);return mock(calls++,body);
 };
 return {fetcher,payloads};
}
const run=(input:ChatRequest,m:ReturnType<typeof transport>,events:ChatEvent[],inv=inventory)=>runCompletion(input,key,new AbortController().signal,e=>events.push(e),m.fetcher,undefined,inv);
test('real runCompletion native calculator / JSON round trip with typed messages and final NDJSON',async()=>{
 const m=transport(i=>i===0?tool([call('call_1','calculate',{expression:'2+3'}),call('call_2','format_json',{json:'{"x":1}',compact:true})]):answer('The actual result is 5.'));
 const events:ChatEvent[]=[];
 const result=await run(request,m,events);
 assert.equal(result.reply,'The actual result is 5.');
 assert.deepEqual(m.payloads.map(x=>x.model),[model,model]);
 const first=m.payloads[0];assert.equal(first.tool_choice,'auto');assert.equal(first.provider.allow_fallbacks,false);assert.equal(first.provider.max_price.prompt,0);
 assert.equal(first.tools[0].function.name,'calculate');
 const next=m.payloads[1].messages;
 assert.equal(next.at(-2).role,'tool');assert.equal(next.at(-2).tool_call_id,'call_1');
 assert.deepEqual(JSON.parse(next.at(-2).content),{result:'5'});
 assert.deepEqual(JSON.parse(next.at(-1).content),{result:'{"x":1}'});
 assert.equal(events.filter(e=>e.type==='tool'&&e.status==='completed').length,2);
 assert.equal(events.filter(e=>e.type==='delta').length,1);
});
test('external docs and MCP are proposals with validated exact arguments, never network execution',async()=>{
 const m=transport(i=>i===0?tool([call('docs','request_docs_read',{tool:'search_openai_docs',query:'Responses API'}),call('mcp','request_mcp_read',{pluginId:'external-demo',serverId:'demo',intent:'Review public repository metadata'})]):answer('Please approve the proposed reads.'));
 const events:ChatEvent[]=[];
 await run({...request,messages:[{role:'user',content:'Look up docs'}]},m,events);
 const proposals=events.filter(e=>e.type==='tool'&&e.status==='approval-required');
 assert.equal(proposals.length,2);
 assert.deepEqual(proposals[0].type==='tool'&&proposals[0].proposal,{kind:'docs',tool:'search_openai_docs',query:'Responses API'});
 assert.deepEqual(proposals[1].type==='tool'&&proposals[1].proposal,{kind:'mcp',pluginId:'external-demo',serverId:'demo',intent:'Review public repository metadata'});
 assert.equal(m.payloads.length,2);assert.equal(JSON.parse(m.payloads[1].messages.at(-1).content).status,'approval-required');
});
test('installed allowlist rejects unknown function, unsafe docs URL, mismatched third-party pair and secret',async()=>{
 const ev:ChatEvent[]=[];
 const bad=transport(()=>tool([call('evil','shell',{command:'rm -rf /'})]));
 await assert.rejects(run(request,bad,ev),/unknown, duplicate or oversized/);
 assert.equal(ev.filter(e=>e.type==='tool'&&e.status==='completed').length,0);
 const m=transport(i=>i===0?tool([
  call('bad-url','request_docs_read',{tool:'fetch_openai_doc',query:'https://evil.example/x'}),
  call('bad-server','request_mcp_read',{pluginId:'external-demo',serverId:'other',intent:'read'}),
  call('secret','request_docs_read',{tool:'search_openai_docs',query:key})
 ]):answer('No external request was performed.'));
 const events:ChatEvent[]=[];
 await run(request,m,events);
 assert.equal(events.filter(e=>e.type==='tool'&&e.status==='failed').length,3);
 assert.equal(events.filter(e=>e.type==='tool'&&e.status==='approval-required').length,0);
});
test('unsupported catalog, no install and opt-out preserve ordinary streaming and no tool exposure',async()=>{
 for(const [catalog,inv,input] of [[{...cat,supported_parameters:['temperature']},inventory,request],
  [cat,{installed:[],servers:[]},request],[cat,inventory,{...request,autoTools:false}]] as const){
  const m=transport((_,body)=>{assert.equal(body.stream,true);assert.equal(body.tools,undefined);return normal()},catalog);
  const events:ChatEvent[]=[];
  assert.equal((await run(input,m,events,inv)).reply,'Ordinary text');
 }
 assert.equal(parseFreeCatalog({data:[{...cat,pricing:{prompt:'0',completion:'0',image:'1'}}]})[0]?.toolCalling,undefined);
});
test('bounded call budget forces no more tools; no paid fallback on mid-loop 429',async()=>{
 const m=transport((i,body)=>i<2?tool([call('a'+i,'calculate',{expression:'1+1'}),call('b'+i,'calculate',{expression:'2+2'})]):(assert.equal(body.tool_choice,'none'),answer('Finished.')));
 await run(request,m,[]);
 assert.equal(m.payloads.length,3);
 const q=transport(i=>i===0?tool([call('a','calculate',{expression:'1+1'})]):Response.json({error:'quota'},{status:429}));
 await assert.rejects(run(request,q,[]),{status:429});
 assert.equal(q.payloads.length,2);
});
test('opt-in validation and tool event client contract rejects malformed proposals',async()=>{
 assert.throws(()=>validateChat({...request,autoTools:'yes'},new Set()),/Invalid option/);
 assert.equal(validateChat(request,new Set()).autoTools,true);
 const body=new Response(eventLine({type:'tool',name:'calculate',status:'completed',summary:'Calculated'})+eventLine({type:'done',provider:'openrouter',modelId:model,latency:1,truncated:false})).body;
 const received:ChatEvent[]=[];for await(const e of readChatEvents(body))received.push(e);
 assert.equal(received[0].type,'tool');
 const invalid=new Response(JSON.stringify({type:'tool',name:'request_mcp_read',status:'approval-required',summary:'bad',proposal:{kind:'mcp',pluginId:'x',serverId:'https://evil',intent:'read'}})+'\n').body;
 await assert.rejects(async()=>{for await(const e of readChatEvents(invalid))void e;},/Invalid tool proposal/);
});
test('selected free model failure before any tool call preserves authorized normal free fallback',async()=>{
 const m=transport((i,body)=>{
  if(i===0){assert.equal(body.model,model);assert.ok(body.tools);return Response.json({error:'upstream failed'},{status:500});}
  assert.equal(body.model,'openrouter/free');assert.equal(body.tools,undefined);assert.equal(body.provider.max_price.prompt,0);
  return normal();
 });
 const events:ChatEvent[]=[];
 assert.equal((await run({...request,allowFallback:true},m,events)).reply,'Ordinary text');
 assert.equal(m.payloads.length,2);
 assert.ok(events.some(e=>e.type==='route'&&e.fallback));
 assert.ok(events.some(e=>e.type==='tool'&&e.status==='unavailable'));
});
