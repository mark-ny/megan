import {analyzeTable} from './data';
import {validSearchQuery,type WebEvidence} from '../web-search/sources';
/** No arbitrary code/function names. Tool arguments are validated independently from any model. */
export type ToolCall={name:'data.analyze';input:{text:string;delimiter:','|'\t'}}|{name:'research.search';input:{queries:string[]}};
export type ToolPermissions={localRead:boolean;publicSearch:boolean;maxQueries:number};
export function validateToolCall(raw:unknown,permissions:ToolPermissions):ToolCall{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid tool request.');const r=raw as Record<string,unknown>;if(Object.keys(r).some(k=>!['name','input'].includes(k))||!r.input||typeof r.input!=='object'||Array.isArray(r.input))throw Error('Invalid tool arguments.');const p=r.input as Record<string,unknown>;
 if(r.name==='data.analyze'){if(!permissions.localRead||Object.keys(p).some(k=>!['text','delimiter'].includes(k))||typeof p.text!=='string'||!['\t',','].includes(String(p.delimiter)))throw Error('Local analysis denied or invalid.');return {name:r.name,input:{text:p.text,delimiter:p.delimiter as ','|'\t'}};}
 if(r.name==='research.search'){if(!permissions.publicSearch||Object.keys(p).some(k=>k!=='queries')||!Array.isArray(p.queries)||p.queries.length<1||p.queries.length>Math.min(3,permissions.maxQueries)||!p.queries.every(validSearchQuery)||new Set(p.queries.map(q=>q.toLowerCase())).size!==p.queries.length)throw Error('Research requires 1–3 distinct public queries within your approved credit budget.');return {name:r.name,input:{queries:p.queries}};}
 throw Error('Unknown or unavailable tool.');
}
export function executeLocalTool(raw:unknown,permissions:ToolPermissions){const c=validateToolCall(raw,permissions);if(c.name!=='data.analyze')throw Error('External tool not allowed in local execution.');return analyzeTable(c.input.text,c.input.delimiter);}
export type ResearchEvent={kind:'result';index:number;evidence:WebEvidence}|{kind:'error';index:number;message:string}|{kind:'done';attempted:number;completed:number};
export async function* executeResearch(raw:unknown,permissions:ToolPermissions,search:(query:string,signal:AbortSignal)=>Promise<WebEvidence>,signal:AbortSignal):AsyncGenerator<ResearchEvent>{
 const call=validateToolCall(raw,permissions);if(call.name!=='research.search')throw Error('Expected research tool.');let attempted=0,completed=0;
 for(const query of call.input.queries){if(signal.aborted)break;const index=attempted++;try{const evidence=await search(query,signal);if(signal.aborted)break;completed++;yield {kind:'result',index,evidence};}catch(e){if(signal.aborted)break;yield {kind:'error',index,message:e instanceof Error?e.message:'Search failed.'};break;}}
 yield {kind:'done',attempted,completed};
}
