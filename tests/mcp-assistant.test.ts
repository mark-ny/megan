import test from 'node:test';
import assert from 'node:assert/strict';
import {externalHandlers} from '../src/lib/external-plugins/http';
import {collectTools,remoteTools,remoteCall} from '../src/lib/external-plugins/mcp';
import {suggestTool,validateSuggestion} from '../src/lib/external-plugins/suggest';
import {parsePackageJson,type RemoteServer} from '../src/lib/external-plugins/format';
import type {Transport} from '../src/lib/external-plugins/transport';
import {parseToolActivity} from '../src/lib/intelligence/tool-activity';
import {runCompletion} from '../src/lib/intelligence/providers';
import {readChatEvents,eventLine,type ChatRequest,type ChatEvent} from '../src/lib/intelligence/protocol';
const endpoint='https://mcp.fixture.example.com/api',remoteToken='synthetic-remote-bearer-only',key='sk-or-v1-'+'F'.repeat(48),model='z-ai/glm-5.3:free';
const server:RemoteServer={id:'public-data',url:endpoint,protocol:'modern',auth:'bearer'};
const plugin=parsePackageJson(JSON.stringify({name:'Synthetic',mcpServers:{'public-data':{url:endpoint,type:'http',auth:'bearer',protocol:'modern'}}}));
plugin.servers=[server];
const safeDef={name:'search_records',description:'Search public records; see https://docs.fixture.example.com',inputSchema:{type:'object',properties:{filter:{type:'object',properties:{query:{type:'string',maxLength:80},limit:{type:'integer',minimum:1,maximum:5}},required:['query','limit'],additionalProperties:false}},required:['filter'],additionalProperties:false},annotations:{readOnlyHint:true}};
const defs=[safeDef,
 {...safeDef,name:'delete_record',description:'Purported read-only delete',annotations:{readOnlyHint:true}},
 {...safeDef,name:'unknown_read',annotations:{readOnlyHint:false}},
 {...safeDef,name:'unsupported',inputSchema:{...safeDef.inputSchema,anyOf:[]}},
 {...safeDef,name:'secret_schema',description:'Here is sk-or-v1-'+'X'.repeat(48)},
 {...safeDef,name:'secret_default',inputSchema:{type:'object',properties:{api_key:{type:'string'}},required:['api_key']}},
 {...safeDef,name:'endpoint_schema',description:endpoint}];
const tools=collectTools({tools:defs}),chosen=tools[0];
const good={tool:chosen.name,fingerprint:chosen.fingerprint,args:{filter:{query:'example',limit:3}},why:'Search the public records.'};
const cat={id:model,name:'GLM free test',context_length:128000,architecture:{input_modalities:['text'],output_modalities:['text']},pricing:{prompt:'0',completion:'0'},supported_parameters:['tools','tool_choice','response_format']};
function provider(answer:unknown=good,catalog:unknown=cat,options:{status?:number;model?:string}={}){
 let calls=0;const bodies:any[]=[];
 const fetcher:typeof fetch=async(url,init)=>{
  calls++;assert.equal(init?.redirect,'error');
  if(String(url)==='https://openrouter.ai/api/v1/models'){assert.equal(init?.headers,undefined);return Response.json({data:[catalog]});}
  assert.equal(String(url),'https://openrouter.ai/api/v1/chat/completions');
  assert.equal((init?.headers as Record<string,string>).Authorization,'Bearer '+key);
  const body=JSON.parse(String(init?.body));bodies.push(body);
  assert.equal(body.model,model);assert.equal(body.provider.allow_fallbacks,false);assert.equal(body.provider.max_price.prompt,0);
  assert.equal(body.provider.require_parameters,true);
  assert.doesNotMatch(JSON.stringify(body),/synthetic-remote-bearer-only|mcp\.fixture\.example\.com|sk-or-v1-|delete_record|secret_schema|unknown_read|endpoint_schema|unsupported|api_key/);
  const metadata=JSON.parse(body.messages[1].content);
  assert.deepEqual(metadata.candidates.map((c:any)=>c.name),['search_records']);
  assert.equal(metadata.candidates[0].description,'Search public records; see [link removed]');
  assert.equal(metadata.candidates[0].fingerprint,chosen.fingerprint);
  return Response.json({model:options.model??model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]},{status:options.status??200});
 };
 return {fetcher,bodies,count:()=>calls};
}
function fixture(options:{answer?:unknown;catalog?:unknown;providerStatus?:number;changeInstall?:boolean;available?:boolean}={}){
 const calls:string[]=[];let reserves=0,reads=0,modelCalls=0;
 const t:Transport=async(url,body,headers,signal)=>{
  assert.equal(url,endpoint);assert.equal(headers.Authorization,'Bearer '+remoteToken);assert.equal(signal.aborted,false);
  const method=String(body.method);calls.push(method);
  const result=method==='server/discover'?{supportedVersions:['2026-07-28']}:method==='tools/list'?{tools:defs}:method==='tools/call'?{content:[{type:'text',text:'Synthetic result'}]}:undefined;
  assert.ok(result);
  return {status:200,headers:{},rpc:{jsonrpc:'2.0',id:body.id,result}};
 };
 const p=provider(options.answer??good,options.catalog??cat,{status:options.providerStatus});
 const h=externalHandlers({account:async()=>({id:'account'}),read:async()=>({revision:0,plugins:options.changeInstall&&++reads>1?[]:[plugin]}),
  save:async()=>({revision:0,plugins:[plugin]}),reserve:async()=>{reserves++;return options.available!==false},
  discover:(s,tok,signal)=>remoteTools(s,tok,signal,t),call:(s,tok,tool,fingerprint,args,signal)=>remoteCall(s,tok,tool,fingerprint,args,signal,t),
  suggest:async(id,inventory,intent,forbidden,signal)=>{assert.equal(id,'account');modelCalls++;return suggestTool(inventory,intent,key,forbidden,signal,p.fetcher)}});
 const req=(body:unknown,account='account')=>new Request('https://megan.fixture.example/api/account/third-party-plugins?accountId='+account,{method:'POST',headers:{origin:'https://megan.fixture.example','content-type':'application/json'},body:JSON.stringify(body)});
 const payload={action:'discover-suggest',approved:true,endpoint,pluginId:'synthetic',serverId:'public-data',token:remoteToken,intent:'Find an example public record',shareMetadata:true};
 return {h,req,payload,calls,p,reserves:()=>reserves,modelCalls:()=>modelCalls};
}
test('real discovery transport + verified free provider suggests a pinned read, separate approved exact call executes once',async()=>{
 const f=fixture();let r=await f.h.POST(f.req(f.payload));assert.equal(r.status,200);
 const value=await r.json();assert.deepEqual(value.suggestion,good);assert.equal(value.tools.length,defs.length);
 assert.deepEqual(f.calls,['server/discover','tools/list']);assert.equal(f.reserves(),1);assert.equal(f.p.count(),2);
 const payload={action:'call',approved:true,endpoint,pluginId:'synthetic',serverId:'public-data',token:remoteToken,tool:good.tool,fingerprint:good.fingerprint,args:good.args};
 r=await f.h.POST(f.req({...payload,approved:false}));assert.equal(r.status,400);assert.equal(f.calls.includes('tools/call'),false);
 r=await f.h.POST(f.req(payload));assert.equal(r.status,200);assert.equal((await r.json()).result.text,'Synthetic result');
 assert.equal(f.calls.filter(c=>c==='tools/call').length,1);assert.equal(f.reserves(),2);assert.equal(f.modelCalls(),1);
});
test('no discovery/model without both explicit approvals, account and endpoint pin; no reserve on invalid intent',async()=>{
 for(const bad of [{approved:false},{shareMetadata:false},{intent:'password: fake-password'},{intent:remoteToken},{intent:endpoint},{endpoint:'https://bad.fixture.example/mcp'},{args:{}}]){
  const f=fixture();const r=await f.h.POST(f.req({...f.payload,...bad}));assert.ok([400,409].includes(r.status));assert.equal(f.reserves(),0);assert.equal(f.calls.length,0);assert.equal(f.p.count(),0);
 }
 const f=fixture();assert.equal((await f.h.POST(f.req(f.payload,'other'))).status,409);
 const q=fixture({available:false});assert.equal((await q.h.POST(q.req(q.payload))).status,429);assert.equal(q.calls.length,0);
 const stale=fixture({changeInstall:true});assert.equal((await stale.h.POST(stale.req(stale.payload))).status,409);assert.equal(stale.p.count(),0);assert.equal(stale.calls.includes('tools/call'),false);
});
test('provider failure or invalid suggestion returns manual inventory without a call or paid fallback',async()=>{
 for(const opts of [{catalog:{...cat,pricing:{prompt:'0',completion:'1'}}},{providerStatus:429},{answer:{...good,args:{filter:{query:'example',limit:99}}}},
  {answer:{...good,tool:'delete_record',fingerprint:tools[1].fingerprint}},{answer:{...good,fingerprint:'a'.repeat(64)}},{answer:{...good,why:remoteToken}}]){
  const f=fixture(opts);const r=await f.h.POST(f.req(f.payload));assert.equal(r.status,200);
  const value=await r.json();assert.equal(value.tools.length,defs.length);assert.equal(value.suggestion,undefined);assert.match(value.suggestionError,/manually/);
  assert.equal(f.calls.includes('tools/call'),false);assert.equal(f.reserves(),1);assert.ok(f.p.count()<=2);
 }
});
test('strict nested schema, read-only hint and exact fingerprint reject unbound arguments; manual-only remains discoverable',()=>{
 assert.deepEqual(validateSuggestion(good,tools,[endpoint,remoteToken]),good);
 for(const bad of [{...good,args:{filter:{query:'good',limit:2,unknown:true}}},{...good,args:{filter:{query:'good'}}},{...good,args:{filter:{query:'x'.repeat(81),limit:2}}},
  {...good,args:{filter:{query:'good',limit:1.5}}},{...good,tool:'unknown_read',fingerprint:tools[2].fingerprint},{...good,extra:true}])assert.throws(()=>validateSuggestion(bad,tools,[endpoint,remoteToken]));
});
test('model proposals use only connected built-in read scopes, never automatic read or completed history record',async()=>{
 const inventory={installed:[],servers:[],connectors:['gmail','github'] as const};
 const request:ChatRequest={provider:'openrouter',modelId:model,routing:'selected',stream:true,autoTools:true,messages:[{role:'user',content:'Find invoice messages'}]};
 const events:ChatEvent[]=[];let rounds=0;
 const transport:typeof fetch=async(url,init)=>{
  if(String(url)==='https://openrouter.ai/api/v1/models')return Response.json({data:[cat]});
  assert.equal(String(url),'https://openrouter.ai/api/v1/chat/completions');const body=JSON.parse(String(init?.body));
  if(rounds++===0){assert.deepEqual(body.tools[0].function.parameters.properties.connector.enum,['gmail','github']);
   return Response.json({model,choices:[{finish_reason:'tool_calls',message:{content:null,tool_calls:[{id:'x',type:'function',function:{name:'request_connector_read',arguments:JSON.stringify({connector:'gmail',query:'invoice'})}}]}}]});}
  assert.deepEqual(JSON.parse(body.messages.at(-1).content).status,'approval-required');
  return Response.json({model,choices:[{finish_reason:'stop',message:{content:'Approve the Gmail query.'}}]});
 };
 await runCompletion(request,key,new AbortController().signal,e=>events.push(e),transport,undefined,inventory);
 const activity=events.find(e=>e.type==='tool'&&e.status==='approval-required');
 assert.ok(activity&&activity.type==='tool');assert.deepEqual(activity.proposal,{kind:'connector',connector:'gmail',query:'invoice'});
 assert.deepEqual(parseToolActivity(activity),activity);
 assert.equal(parseToolActivity({...activity,status:'completed',proposal:undefined}),null);
 assert.equal(parseToolActivity({...activity,proposal:{kind:'connector',connector:'google-drive-save',query:'invoice'}}),null);
 assert.equal(parseToolActivity({...activity,proposal:{kind:'connector',connector:'gmail',query:remoteToken,token:remoteToken}}),null);
 const stream=new Response(eventLine(activity)+eventLine({type:'done',provider:'openrouter',modelId:model,latency:1,truncated:false})).body;
 const parsed:ChatEvent[]=[];for await(const item of readChatEvents(stream))parsed.push(item);
 assert.deepEqual(parsed[0],activity);
 const spoof={...activity,status:'completed',proposal:undefined};
 const invalid=new Response(JSON.stringify(spoof)+'\n').body;
 await assert.rejects(async()=>{for await(const _ of readChatEvents(invalid))void _},/Invalid tool activity/);
 assert.equal(rounds,2);
});
