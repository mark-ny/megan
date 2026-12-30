import {boundedResponse} from './fetch';
import {clean,ConnectorError} from './protocol';
export const MCP_SERVERS=[{id:'openai-docs',name:'OpenAI documentation',url:'https://developers.openai.com/mcp',access:'Read-only tool discovery'}] as const;
const protocol='2025-03-26';
export async function discoverMcp(id:unknown,transport:typeof fetch=fetch){
 const server=MCP_SERVERS.find(s=>s.id===id);if(!server)throw new ConnectorError(400,'Unknown allowlisted MCP server.');
 let session:string|undefined,version=protocol;
 async function send(payload:object,notification=false){
  const {response,text}=await boundedResponse(server!.url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream','MCP-Protocol-Version':version,...(session?{'Mcp-Session-Id':session}:{})},body:JSON.stringify(payload)},transport);
  if(notification)return null;
  const s=response.headers.get('Mcp-Session-Id');if(s){if(s.length>200||!/^[-\w.]+$/.test(s))throw new ConnectorError(502,'Unexpected MCP session format.');session=s}
  const objects=response.headers.get('content-type')?.includes('text/event-stream')?text.split(/\r?\n\r?\n/).map(event=>event.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n')).filter(Boolean).map(x=>JSON.parse(x)):[JSON.parse(text)];
  const rpc=objects.find(x=>x.id===(payload as {id?:number}).id&&x.jsonrpc==='2.0');
  if(!rpc||rpc.error||!rpc.result)throw new ConnectorError(502,'MCP server did not return a valid response.');return rpc.result;
 }
 const init=await send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:protocol,capabilities:{},clientInfo:{name:'Megan',version:'1.0'}}});
 if(!['2025-03-26','2025-06-18','2025-11-25'].includes(init.protocolVersion)||!init.capabilities?.tools)throw new ConnectorError(502,'MCP server is not compatible.');
 version=init.protocolVersion;
 await send({jsonrpc:'2.0',method:'notifications/initialized'},true);
 const list=await send({jsonrpc:'2.0',id:2,method:'tools/list',params:{}});
 if(!Array.isArray(list.tools))throw new ConnectorError(502,'MCP tool inventory unavailable.');
 // Listing is real; arbitrary tool execution is deliberately not enabled.
 return list.tools.slice(0,20).map((t:any)=>({name:clean(t.name,100),description:clean(t.description,500)}));
}
