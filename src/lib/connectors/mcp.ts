import {boundedResponse} from './fetch';
import {clean,ConnectorError} from './protocol';
export const MCP_SERVERS=[{id:'openai-docs',name:'OpenAI documentation',url:'https://developers.openai.com/mcp',access:'Read-only search and documentation fetch'}] as const;
const protocol='2025-03-26';
async function setupMcp(id:unknown,transport:typeof fetch=fetch){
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
 return {send,tools:list.tools.slice(0,30)};
}

export const DOCS_TOOLS=['search_openai_docs','fetch_openai_doc'] as const;
export type DocsTool=typeof DOCS_TOOLS[number];
export function docsInput(tool:unknown,value:unknown){
 if(typeof value!=='string'||!value.trim()||value.length>500||/[\x00-\x1f\x7f]/.test(value))throw new ConnectorError(400,'Enter a valid public documentation query or URL.');
 const text=value.trim();
 if(/(?:github_pat_|sk-or-v1-|sk-proj-|tvly-|AIza|AQ\.|Bearer\s)[A-Za-z0-9_.-]{12,}/i.test(text))throw new ConnectorError(400,'Do not send credentials in a documentation query.');
 if(tool==='search_openai_docs')return {query:text,limit:3};
 if(tool==='fetch_openai_doc'){
  let u:URL;try{u=new URL(text)}catch{throw new ConnectorError(400,'Use an official OpenAI documentation URL.')}
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||!['developers.openai.com','platform.openai.com','learn.chatgpt.com'].includes(u.hostname)||!u.pathname.startsWith('/')||u.pathname==='/'||!/^\/[A-Za-z0-9_./%-]+$/.test(u.pathname)||/%(?:2f|5c|00|25)/i.test(u.pathname))throw new ConnectorError(400,'Only exact HTTPS OpenAI documentation domains and paths are permitted.');
  if(u.hostname==='developers.openai.com'&&!/^\/(?:api\/docs(?:\/|$)|codex(?:\/|$)|learn(?:\/|$)|apps-sdk(?:\/|$)|docs(?:\/|$)|guides(?:\/|$))/.test(u.pathname)||u.hostname==='platform.openai.com'&&!/^\/docs(?:\/|$)/.test(u.pathname))throw new ConnectorError(400,'Use a public documentation path, not an API endpoint or account page.');
  // Keep anchors out of URL argument; the server can fetch the whole doc.
  u.hash='';return {url:u.href};
 }
 throw new ConnectorError(400,'This MCP tool is not approved for execution.');
}
export async function discoverMcp(id:unknown,transport:typeof fetch=fetch){
 const {tools}=await setupMcp(id,transport);return tools.map((t:any)=>({name:clean(t.name,100),description:clean(t.description,500),callable:DOCS_TOOLS.includes(t.name)}));
}
export async function callDocsMcp(id:unknown,tool:unknown,value:unknown,transport:typeof fetch=fetch){
 const args=docsInput(tool,value);
 const {tools,send}=await setupMcp(id,transport);
 const advertised=tools.find((t:any)=>t.name===tool);
 if(!advertised||advertised.inputSchema?.type!=='object'||!advertised.inputSchema.properties||Object.keys(args).some(k=>!Object.hasOwn(advertised.inputSchema.properties,k))||(advertised.inputSchema.required||[]).some((k:string)=>!Object.hasOwn(args,k)))throw new ConnectorError(502,'The approved MCP tool is not currently available or its input contract changed.');
 const result=await send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:tool,arguments:args}});
 if(result.isError||!Array.isArray(result.content))throw new ConnectorError(502,'The MCP server could not complete the requested documentation read.');
 let text=result.content.filter((c:any)=>c.type==='text'&&typeof c.text==='string').map((c:any)=>c.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'')).join('\n\n');
 if(tool==='search_openai_docs'){
  try{const payload=JSON.parse(text);if(Array.isArray(payload.hits)){
   const hits=payload.hits.slice(0,3).map((hit:any)=>{
    const doc=docsInput('fetch_openai_doc',hit.url) as {url:string};
    return {title:clean(hit.hierarchy?.lvl1||hit.title,250),excerpt:clean(hit.content,1800),url:doc.url};
   });text=JSON.stringify({hits},null,2);
  }}catch{/* preserve bounded text if upstream changes format */}
 }
 if(!text)throw new ConnectorError(502,'The MCP server returned no supported text.');
 return {title:tool==='fetch_openai_doc'?'OpenAI documentation page':'OpenAI documentation search',text:text.slice(0,7400),truncated:text.length>7400,source:'https://developers.openai.com/mcp'};
}
