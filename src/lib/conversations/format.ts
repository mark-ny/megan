import {ChatError} from '../intelligence/protocol';
import {validateTaskContext,type ChatContext} from '../intelligence/task-context';
import {parseToolActivity,MAX_TOOL_ACTIVITY,type ToolActivity} from '../intelligence/tool-activity';
import {parseRounds,type ClarificationRound} from '../intelligence/clarification';
export const MAX_CONVERSATION_BYTES=1_500_000;
export const MAX_CONVERSATION_REQUEST_BYTES=1_510_000;
export const MAX_MESSAGES=2000;
export const MAX_ACTIVE_CONVERSATIONS=200;
export const MAX_CONVERSATION_RECORDS=5000;
export const MAX_ACCOUNT_HISTORY_BYTES=50_000_000;
export const MAX_REVISION=2_147_483_646;
export type RecoveryCheckpoint={blocked:string[];used:string[];previous?:string;smart:boolean};
export type ArtifactVersion={source:string;createdAt:number};
export type SavedMessage={
 id:string;role:'user'|'assistant';content:string;provider?:'openrouter'|'google';
 modelId?:string;modelName?:string;latency?:number;error?:boolean;interruption?:string;truncated?:boolean;context?:ChatContext[];clarification?:ClarificationRound[];checkpoint?:RecoveryCheckpoint;taskSystem?:string;artifactVersions?:ArtifactVersion[];toolActivity?:ToolActivity[];
};
export type ConversationSnapshot={title:string;modelId:string;systemPrompt:string;messages:SavedMessage[];projectId?:string;parentConversationId?:string};
export type ConversationSummary={id:string;title:string;modelId:string;messageCount:number;revision:number;updatedAt:string;projectId?:string;parentConversationId?:string};
export type SavedConversation={conversation:ConversationSummary;messages:SavedMessage[];systemPrompt:string};
const probableSecret=/(?:tvly-[A-Za-z0-9_-]{15,250}|sk-or-v1-[A-Za-z0-9_-]{24,200}|AIza[A-Za-z0-9_-]{20,100}|AQ\.[A-Za-z0-9._~+/-]{16,509}={0,2})/;
export const validConversationId=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x)&&!probableSecret.test(x);
export const validRevision=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<MAX_REVISION;
const model=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_.:/-]{1,200}$/.test(x);
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const string=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length<=max;
const bad=()=>new ChatError(400,'Invalid conversation snapshot. No history was overwritten.');
const fields=(x:Record<string,unknown>,allowed:readonly string[])=>Object.keys(x).every(k=>allowed.includes(k));
const allowedMessage=['id','role','content','provider','modelId','modelName','latency','error','interruption','truncated','context','clarification','checkpoint','taskSystem','artifactVersions','toolActivity'] as const;
const allowedSnapshot=['title','modelId','systemPrompt','messages','projectId','parentConversationId'] as const;
/** Reject transport credentials and arbitrary nested data; retain the exact user-visible conversation. */
export function normalizeSnapshot(x:unknown):ConversationSnapshot{
 if(!object(x)||!fields(x,allowedSnapshot)||!string(x.title,200)||!x.title.trim()||!model(x.modelId)||!string(x.systemPrompt,50_000)||!Array.isArray(x.messages)||x.messages.length>MAX_MESSAGES)throw bad();
 if(x.projectId!==undefined&&!validConversationId(x.projectId)||x.parentConversationId!==undefined&&!validConversationId(x.parentConversationId))throw bad();
 const ids=new Set<string>();
 const messages:SavedMessage[]=x.messages.map((m:unknown)=>{
  if(!object(m)||!fields(m,allowedMessage)||!validConversationId(m.id)||ids.has(m.id)||(m.role!=='user'&&m.role!=='assistant')||typeof m.content!=='string')throw bad();
  if(m.provider!==undefined&&m.provider!=='google'&&m.provider!=='openrouter')throw bad();
  if(m.modelId!==undefined&&!model(m.modelId)||m.modelName!==undefined&&!string(m.modelName,300)||m.interruption!==undefined&&!string(m.interruption,2000))throw bad();
  if(m.latency!==undefined&&(typeof m.latency!=='number'||!Number.isFinite(m.latency)||m.latency<0||m.latency>1e8))throw bad();
  if(m.error!==undefined&&typeof m.error!=='boolean'||m.truncated!==undefined&&typeof m.truncated!=='boolean')throw bad();
  let context:ChatContext[]|undefined;
  if(m.context!==undefined){
   if(m.role!=='user')throw bad();
   try{context=validateTaskContext(m.context);}catch{throw bad();}
  }
  let clarification:ClarificationRound[]|undefined;
  if(m.clarification!==undefined){if(m.role!=='assistant')throw bad();try{clarification=parseRounds(m.clarification,true);}catch{throw bad();}}
  let checkpoint:RecoveryCheckpoint|undefined;
  if(m.checkpoint!==undefined){
   const c=m.checkpoint;
   if(m.role!=='assistant'||!object(c)||!fields(c,['blocked','used','previous','smart'])||!Array.isArray(c.blocked)||!Array.isArray(c.used)||c.blocked.length>256||c.used.length>256||!c.blocked.every(model)||!c.used.every(model)||typeof c.smart!=='boolean'||c.previous!==undefined&&!model(c.previous))throw bad();
   checkpoint={blocked:c.blocked,used:c.used,smart:c.smart,...(c.previous?{previous:c.previous as string}:{})};
  }
  const taskSystem=m.taskSystem;
  if(taskSystem!==undefined&&(m.role!=='user'||!string(taskSystem,50_000)))throw bad();
  let artifactVersions:ArtifactVersion[]|undefined;
  if(m.artifactVersions!==undefined){
   if(m.role!=='assistant'||!Array.isArray(m.artifactVersions)||m.artifactVersions.length>12)throw bad();
   artifactVersions=m.artifactVersions.map(v=>{if(!object(v)||!fields(v,['source','createdAt'])||!string(v.source,100_000)||new TextEncoder().encode(v.source).length>100_000||typeof v.createdAt!=='number'||!Number.isSafeInteger(v.createdAt)||v.createdAt<0)throw bad();return {source:v.source,createdAt:v.createdAt};});
  }
  let toolActivity:ToolActivity[]|undefined;
  if(m.toolActivity!==undefined){
   if(m.role!=='assistant'||!Array.isArray(m.toolActivity)||m.toolActivity.length>MAX_TOOL_ACTIVITY)throw bad();
   toolActivity=m.toolActivity.map(v=>{const activity=parseToolActivity(v);if(!activity)throw bad();return activity});
  }
  ids.add(m.id);
  return {id:m.id,role:m.role,content:m.content,
   ...(m.provider===undefined?{}:{provider:m.provider}),...(m.modelId===undefined?{}:{modelId:m.modelId}),...(m.modelName===undefined?{}:{modelName:m.modelName}),
   ...(m.latency===undefined?{}:{latency:m.latency}),...(m.error===undefined?{}:{error:m.error}),...(m.interruption===undefined?{}:{interruption:m.interruption}),...(m.truncated===undefined?{}:{truncated:m.truncated}),...(context?{context}:{}),...(clarification?.length?{clarification}:{}),...(checkpoint?{checkpoint}:{}),...(taskSystem!==undefined?{taskSystem}:{}),...(artifactVersions?{artifactVersions}:{}),...(toolActivity?.length?{toolActivity}:{})} as SavedMessage;
 });
 const snapshot={title:x.title,modelId:x.modelId,systemPrompt:x.systemPrompt,messages,...(x.projectId?{projectId:x.projectId as string}:{}),...(x.parentConversationId?{parentConversationId:x.parentConversationId as string}:{})};
 // Reject recognizable provider credentials pasted inadvertently, do not silently redact or truncate.
 if([snapshot.title,snapshot.modelId,snapshot.systemPrompt,...messages.flatMap(m=>[m.content,m.modelId??'',m.modelName??'',m.interruption??'',m.taskSystem??'',...(m.artifactVersions??[]).map(v=>v.source),...(m.context??[]).flatMap(c=>[c.title,c.text])])].some(s=>probableSecret.test(s)))throw new ChatError(400,'A possible provider key was found in this conversation. Remove the key before saving; existing cloud history was preserved.');
 if(snapshotBytes(snapshot)>MAX_CONVERSATION_BYTES)throw new ChatError(413,'Conversation exceeds the 1.5 MB cloud history limit. Export or start a new conversation; nothing was overwritten.');
 return snapshot;
}
export function snapshotBytes(snapshot:ConversationSnapshot){return new TextEncoder().encode(JSON.stringify(snapshot)).length}
export function parseSave(x:unknown):{expectedRevision:number;snapshot:ConversationSnapshot}{
 if(!object(x)||!fields(x,[...allowedSnapshot,'expectedRevision'])||!validRevision(x.expectedRevision))throw bad();
 return {expectedRevision:x.expectedRevision,snapshot:normalizeSnapshot({title:x.title,modelId:x.modelId,systemPrompt:x.systemPrompt,messages:x.messages,projectId:x.projectId,parentConversationId:x.parentConversationId})};
}
export function parseDelete(x:unknown){
 if(!object(x)||!fields(x,['expectedRevision'])||!validRevision(x.expectedRevision))throw bad();
 return x.expectedRevision;
}
