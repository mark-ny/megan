import type {Connector} from '../connectors/protocol';
/** Public, bounded display/history records. Never tool arguments, credentials, remote results or executable instructions. */
export type ToolProposal={kind:'docs';tool:'search_openai_docs'|'fetch_openai_doc';query:string}|{kind:'mcp';pluginId:string;serverId:string;intent:string}|{kind:'connector';connector:Connector;query:string};
export type ToolActivity={type:'tool';name:'calculate'|'format_json'|'request_docs_read'|'request_mcp_read'|'request_connector_read';status:'running'|'completed'|'failed'|'approval-required'|'unavailable';summary:string;proposal?:ToolProposal};
export const MAX_TOOL_ACTIVITY=32;
const secret=/(?:github_pat_[A-Za-z0-9_]{12,}|sk-proj-[A-Za-z0-9_-]{12,}|tvly-[A-Za-z0-9_-]{15,250}|sk-or-v1-[A-Za-z0-9_-]{24,200}|AIza[A-Za-z0-9_-]{20,100}|AQ\.[A-Za-z0-9._~+/-]{16,509}={0,2}|Bearer\s+[A-Za-z0-9._~+/-]{12,}|(?:api[_ -]?key|access[_ -]?token|password)\s*[:=]\s*\S{6,})/i;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const safe=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!secret.test(v)&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v);
const identifier=(v:unknown):v is string=>safe(v,64)&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
export function parseToolActivity(v:unknown):ToolActivity|null{
 if(!object(v)||!only(v,['type','name','status','summary','proposal'])||v.type!=='tool'||!['calculate','format_json','request_docs_read','request_mcp_read','request_connector_read'].includes(String(v.name))||!['running','completed','failed','approval-required','unavailable'].includes(String(v.status))||!safe(v.summary,600))return null;
 let proposal:ToolProposal|undefined;
 if(v.status==='approval-required'){
  const p=v.proposal;if(!object(p))return null;
  if(v.name==='request_docs_read'&&p.kind==='docs'&&only(p,['kind','tool','query'])&&['search_openai_docs','fetch_openai_doc'].includes(String(p.tool))&&safe(p.query,500)){
   if(p.tool==='fetch_openai_doc'){try{const url=new URL(p.query);if(url.protocol!=='https:'||!['developers.openai.com','platform.openai.com','learn.chatgpt.com'].includes(url.hostname)||url.username||url.password||url.port||url.search||url.pathname==='/'||!/^\/[A-Za-z0-9_./%-]+$/.test(url.pathname)||/%(?:2f|5c|00|25)/i.test(url.pathname))return null;if(url.hostname==='developers.openai.com'&&!/^\/(?:api\/docs(?:\/|$)|codex(?:\/|$)|learn(?:\/|$)|apps-sdk(?:\/|$)|docs(?:\/|$)|guides(?:\/|$))/.test(url.pathname)||url.hostname==='platform.openai.com'&&!/^\/docs(?:\/|$)/.test(url.pathname))return null}catch{return null}}
   proposal={kind:'docs',tool:p.tool as 'search_openai_docs'|'fetch_openai_doc',query:p.query};
  }else if(v.name==='request_mcp_read'&&p.kind==='mcp'&&only(p,['kind','pluginId','serverId','intent'])&&identifier(p.pluginId)&&identifier(p.serverId)&&safe(p.intent,600))proposal={kind:'mcp',pluginId:p.pluginId,serverId:p.serverId,intent:p.intent};
  else if(v.name==='request_connector_read'&&p.kind==='connector'&&only(p,['kind','connector','query'])&&['google-drive','gmail','google-calendar','github'].includes(String(p.connector))&&safe(p.query,200)&&!/[\x00-\x1f\x7f]/.test(p.query))proposal={kind:'connector',connector:p.connector as Connector,query:p.query};
  else return null;
 }else if(v.proposal!==undefined)return null;
 // External requests must never display a successful external read from this automatic engine.
 if((v.name==='request_docs_read'||v.name==='request_mcp_read'||v.name==='request_connector_read')&&v.status==='completed')return null;
 return {type:'tool',name:v.name as ToolActivity['name'],status:v.status as ToolActivity['status'],summary:v.summary,...(proposal?{proposal}:{})};
}
export function appendToolActivity(events:ToolActivity[],next:ToolActivity):ToolActivity[]{
 // Keep proposals and outcomes; bounded tail of the timeline. Running events are
 // informational and do not imply successful completion.
 // Consecutive identical status updates need not duplicate; keep separate call pairs.
 if(events.length&&JSON.stringify(events.at(-1))===JSON.stringify(next))return events;
 return [...events,next].slice(-MAX_TOOL_ACTIVITY);
}
