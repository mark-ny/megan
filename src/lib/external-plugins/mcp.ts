import {createHash} from 'node:crypto';
import {postRemote,type Transport} from './transport';
import type {RemoteServer} from './format';
const modern='2026-07-28',legacy='2025-11-25';
export type RemoteTool={name:string;description:string;inputSchema:Record<string,unknown>;readOnlyHint:boolean;fingerprint:string};
const object=(x:unknown):x is Record<string,unknown>=>Boolean(x&&typeof x==='object'&&!Array.isArray(x));
const plain=(x:unknown,n:number)=>typeof x==='string'?x.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').slice(0,n):'';
const safeName=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_.-]{1,128}$/.test(x);
const canonical=(x:unknown):string=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':object(x)?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
function boundedTree(x:unknown,depth=0):boolean{if(depth>16)return false;if(Array.isArray(x))return x.length<=200&&x.every(v=>boundedTree(v,depth+1));if(object(x))return Object.keys(x).length<=200&&Object.keys(x).every(k=>k!=='__proto__'&&k!=='constructor'&&k!=='prototype'&&boundedTree(x[k],depth+1));return true}
export function collectTools(result:unknown):RemoteTool[]{
 if(!object(result)||!Array.isArray(result.tools))throw Error('The server did not return a tool inventory.');
 const counts=new Map<string,number>();for(const raw of result.tools){if(object(raw)&&safeName(raw.name))counts.set(raw.name,(counts.get(raw.name)||0)+1)}
 const seen=new Set<string>();return result.tools.flatMap((raw)=>{
 if(!object(raw)||!safeName(raw.name)||seen.has(raw.name)||counts.get(raw.name)!==1||!object(raw.inputSchema)||raw.inputSchema.type!=='object'||!boundedTree(raw.inputSchema))return [];
 const schema=raw.inputSchema;const serial=canonical(schema);if(serial.length>6000||serial.includes('"x-mcp-header"')||serial.includes('"$ref"'))return []; // unsupported dynamic or header-mirrored contracts are not callable
 const fullDescription=plain(raw.description,4000),description=fullDescription.slice(0,1000),readOnlyHint=object(raw.annotations)&&raw.annotations.readOnlyHint===true;
 const fingerprint=createHash('sha256').update(canonical({name:raw.name,description:fullDescription,inputSchema:schema,readOnlyHint})).digest('hex');seen.add(raw.name);
 return [{name:raw.name,description,inputSchema:schema,readOnlyHint,fingerprint}]
 }).slice(0,40);
}
export function argsFor(tool:RemoteTool,args:unknown){
 if(!object(args)||!boundedTree(args)||JSON.stringify(args).length>10000)throw Error('Provide a bounded JSON object of tool arguments.');
 const schema=tool.inputSchema,props=object(schema.properties)?schema.properties:{};
 if(Array.isArray(schema.required)&&schema.required.some(k=>typeof k!=='string'||!Object.hasOwn(args,k)))throw Error('Required tool arguments are missing.');
 for(const [k,v] of Object.entries(args)){
  if(!Object.hasOwn(props,k)){if(schema.additionalProperties===false)throw Error('Unknown tool argument: '+k);continue}
  const p=props[k];if(!object(p))continue;const t=p.type;
  if(typeof t==='string'&&(t==='string'&&typeof v!=='string'||t==='boolean'&&typeof v!=='boolean'||t==='number'&&typeof v!=='number'||t==='integer'&&!Number.isSafeInteger(v)||t==='object'&&!object(v)||t==='array'&&!Array.isArray(v)||t==='null'&&v!==null))throw Error('Unexpected type for '+k);
  if(typeof v==='string'&&typeof p.maxLength==='number'&&v.length>p.maxLength)throw Error('Tool argument exceeds its length limit.');
  if(Array.isArray(p.enum)&&!p.enum.some(e=>canonical(e)===canonical(v)))throw Error('Tool argument is not an allowed value.');
 }
 return args;
}
export function validateBearer(value:unknown):string{if(value===undefined||value==='')return '';if(typeof value!=='string'||value.length>2048||!/^[-A-Za-z0-9._~+/=]+$/.test(value))throw Error('Use a valid scoped bearer token, without the Bearer prefix.');return value}
async function connection(server:RemoteServer,token:string,signal:AbortSignal,transport:Transport){
 let version=modern,session='',id=0;
 const auth:Record<string,string>=token?{Authorization:'Bearer '+token}:{};
 async function send(method:string,params:Record<string,unknown>={},notification=false,legacyMode=false){
  const rid=notification?undefined:++id;
  const meta={'io.modelcontextprotocol/protocolVersion':version,'io.modelcontextprotocol/clientInfo':{name:'Megan',version:'1.0.0'},'io.modelcontextprotocol/clientCapabilities':{}};
  const payload={jsonrpc:'2.0',...(notification?{}:{id:rid}),method,params:{...params,...(!legacyMode?{_meta:meta}:{})}};
  const headers:Record<string,string>={...auth,'MCP-Protocol-Version':version,...(legacyMode?session?{'Mcp-Session-Id':session}:{}:{'Mcp-Method':method,...(method==='tools/call'?{'Mcp-Name':String(params.name)}:{})})};
  const response=await transport(server.url,payload,headers,signal);
  if(response.status===401||response.status===403)throw Error('The MCP server requires authorization. Supply a scoped token or complete its sign-in separately.');
  if(response.status===429)throw Error('MCP server rate limit reached.');
  if(response.status>=500)throw Error('The MCP server is temporarily unavailable.');
  if(legacyMode&&response.headers['mcp-session-id']){const next=response.headers['mcp-session-id'];if(next.length>200||!/^[-\w.]+$/.test(next))throw Error('Unexpected MCP session identifier.');session=next}
  return response;
 }
 const result=(r:Awaited<ReturnType<typeof send>>)=>{if(r.status>=300||!object(r.rpc)||r.rpc.error||!object(r.rpc.result))throw Error('MCP server returned an unsupported response or error.');return r.rpc.result};
 let useLegacy=server.protocol==='legacy';
 if(!useLegacy){const discovery=await send('server/discover');if(discovery.status<300&&object(discovery.rpc?.result)){const d=discovery.rpc!.result as Record<string,unknown>;if(!Array.isArray(d.supportedVersions)||!d.supportedVersions.includes(modern)){if(server.protocol==='auto'&&Array.isArray(d.supportedVersions)&&d.supportedVersions.some(x=>['2025-11-25','2025-06-18','2025-03-26'].includes(String(x))))useLegacy=true;else throw Error('MCP protocol version not supported.')}}else if(server.protocol==='auto'&&[400,404,405,406,415,422].includes(discovery.status)||server.protocol==='auto'&&object(discovery.rpc?.error))useLegacy=true;else throw Error('Modern MCP discovery failed. Choose legacy Streamable HTTP if supported.')}
 if(useLegacy){version=legacy;const init=result(await send('initialize',{protocolVersion:version,capabilities:{},clientInfo:{name:'Megan',version:'1.0.0'}},false,true));if(!['2025-11-25','2025-06-18','2025-03-26'].includes(String(init.protocolVersion))||!object(init.capabilities)||!Object.hasOwn(init.capabilities,'tools'))throw Error('Server does not support legacy Streamable HTTP tools.');version=String(init.protocolVersion);const n=await send('notifications/initialized',{},true,true);if(n.status>=300)throw Error('MCP initialization notification was rejected.')}
 // List pagination is opaque and bounded; never accept a cyclic cursor or an
 // incomplete inventory silently. Duplicate tool names across pages stay excluded.
 const rawTools:unknown[]=[],seenCursors=new Set<string>();let cursor:string|undefined;
 for(let page=0;page<4;page++){
  signal.throwIfAborted();
  const list=result(await send('tools/list',cursor?{cursor}:{},false,useLegacy));
  if(!Array.isArray(list.tools)||list.tools.length>200||rawTools.length+list.tools.length>240)throw Error('MCP tool inventory exceeds the supported discovery limit.');
  rawTools.push(...list.tools);
  if(list.nextCursor===undefined||list.nextCursor===null){cursor=undefined;break}
  if(typeof list.nextCursor!=='string'||!list.nextCursor||list.nextCursor.length>1024||/[\x00-\x1f\x7f]/.test(list.nextCursor)||seenCursors.has(list.nextCursor))throw Error('Invalid or repeated MCP tools pagination cursor.');
  cursor=list.nextCursor;seenCursors.add(cursor);
 }
 if(cursor)throw Error('MCP tool inventory has more than four pages; use a narrower server or tool set.');
 const items=collectTools({tools:rawTools});
 return {items,call:async(tool:RemoteTool,args:Record<string,unknown>)=>result(await send('tools/call',{name:tool.name,arguments:args},false,useLegacy))};
}
export async function remoteTools(server:RemoteServer,token:string,signal:AbortSignal,transport=postRemote){return (await connection(server,token,signal,transport)).items}
export async function remoteCall(server:RemoteServer,token:string,toolName:unknown,fingerprint:unknown,args:unknown,signal:AbortSignal,transport=postRemote){
 if(!safeName(toolName)||typeof fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(fingerprint))throw Error('Select a reviewed MCP tool.');
 // Never replay tools/call; fresh inventory and schema pin before exactly one execution.
 const {items,call}=await connection(server,token,signal,transport),tool=items.find(t=>t.name===toolName);
 if(!tool||tool.fingerprint!==fingerprint)throw Error('Tool definition changed. Discover and review it again before running.');
 const value=await call(tool,argsFor(tool,args));
 if(value.resultType==='input_required')throw Error('The MCP tool requires additional interaction that Megan does not support. Check the remote service before retrying.');
 // Display only text, not scripts, images, resources or untrusted interactive UI.
 let out=Array.isArray(value.content)?value.content.filter(c=>object(c)&&c.type==='text'&&typeof c.text==='string').map(c=>String(c.text)).join('\n\n'):'';
 if(!out&&value.structuredContent!==undefined)out=JSON.stringify(value.structuredContent,null,2);
 if(!out)out='The server returned no supported text result.';
 if(token)out=out.split(token).join('[credential removed]');
 return {text:plain(out,7400),truncated:out.length>7400,isError:value.isError===true};
}
