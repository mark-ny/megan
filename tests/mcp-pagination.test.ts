import {test} from 'node:test';
import assert from 'node:assert/strict';
import {remoteTools,remoteCall} from '../src/lib/external-plugins/mcp';
import type {RemoteServer} from '../src/lib/external-plugins/format';
import type {Transport} from '../src/lib/external-plugins/transport';
const server:RemoteServer={id:'fixture',url:'https://mcp.fixture.net/',protocol:'modern',auth:'none'};
const tool=(name:string)=>({name,description:'Search documentation',inputSchema:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false},annotations:{readOnlyHint:true}});
function fixture(pages:Record<string,unknown>[]) {
 const calls:string[]=[];let index=0;
 const transport:Transport=async(_url,payload)=>{const p=payload as {id:number;method:string;params?:{cursor?:string}};calls.push(p.method+':'+(p.params?.cursor??''));const result=p.method==='server/discover'?{supportedVersions:['2026-07-28']}:p.method==='tools/list'?pages[index++]:{content:[{type:'text',text:'fixture result'}]};return {status:200,headers:{},rpc:{jsonrpc:'2.0',id:p.id,result}}};
 return {transport,calls};
}
test('bounded MCP pagination discovers later page, calls once after fresh review',async()=>{
 const pages=[{tools:[tool('first'),tool('same')],nextCursor:'page-2'},{tools:[tool('second'),tool('same')]}];
 const f=fixture(pages);const items=await remoteTools(server,'',new AbortController().signal,f.transport);
 assert.deepEqual(items.map(t=>t.name),['first','second']);assert.deepEqual(f.calls,['server/discover:','tools/list:','tools/list:page-2']);
 const g=fixture(pages);const result=await remoteCall(server,'','second',items[1].fingerprint,{query:'hello'},new AbortController().signal,g.transport);
 assert.equal(result.text,'fixture result');assert.equal(g.calls.filter(x=>x.startsWith('tools/call')).length,1)
});
test('invalid, repeated and excessive cursors fail without a remote call',async()=>{
 for(const pages of [[{tools:[tool('a')],nextCursor:'x'},{tools:[],nextCursor:'x'}],[{tools:[],nextCursor:'\n'}],Array.from({length:4},(_,i)=>({tools:[],nextCursor:'next'+i}))]){
  const f=fixture(pages);await assert.rejects(remoteTools(server,'',new AbortController().signal,f.transport));assert.equal(f.calls.filter(x=>x.startsWith('tools/call')).length,0);
 }
});
