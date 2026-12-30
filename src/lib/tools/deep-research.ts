import {validSearchQuery,safeSourceUrl,parseWebEvidence,type WebEvidence} from '../web-search/sources';
export const MAX_QUERIES=4;
export const MAX_EVIDENCE=16;
export type ResearchPlan={question:string;queries:string[];creditBudget:number};
export type ResearchSource={id:number;title:string;url:string;excerpt:string;checkedAt:string;queryIndexes:number[]};
export type ResearchCoverage={sources:number;domains:number;uncovered:number[];reason:string;followUp?:string};
export type ResearchClaim={text:string;sourceIds:number[]};
export type ResearchSynthesis={claims:ResearchClaim[];limitations:string[];modelId?:string};
export type DeepResearchEvent=
 | {kind:'plan';plan:ResearchPlan}
 | {kind:'searching';index:number;query:string;phase:'initial'|'follow-up'}
 | {kind:'result';index:number;evidence:WebEvidence}
 | {kind:'failure';index:number;message:string}
 | {kind:'coverage';coverage:ResearchCoverage}
 | {kind:'sources';sources:ResearchSource[]}
 | {kind:'synthesizing'}
 | {kind:'synthesis';synthesis:ResearchSynthesis}
 | {kind:'done';attempted:number;completed:number;status:'complete'|'partial'|'empty';notice?:string};
const cleanQuestion=(q:unknown):q is string=>validSearchQuery(q)&&q.length<=500;
export function suggestQueries(question:string){
 const q=question.trim();
 if(!cleanQuestion(q))throw Error('Enter a public question up to 500 characters.');
 return [q,q+' primary sources official documentation'];
}
export function validateResearchPlan(question:unknown,queries:unknown,creditBudget:unknown):ResearchPlan{
 if(!cleanQuestion(question)||!Array.isArray(queries)||queries.length<1||queries.length>3||!queries.every(validSearchQuery)||new Set(queries.map(q=>q.toLowerCase())).size!==queries.length||!Number.isInteger(creditBudget)||Number(creditBudget)!==queries.length+1||Number(creditBudget)>MAX_QUERIES)throw Error('Approve 1–3 distinct initial public queries and exactly one possible follow-up credit.');
 return {question,queries,creditBudget:Number(creditBudget)};
}
function canonical(raw:string){const u=new URL(raw);for(const key of [...u.searchParams.keys()])if(/^utm_|^(fbclid|gclid|msclkid)$/i.test(key))u.searchParams.delete(key);u.searchParams.sort();return u.href;}
export function collectResearchSources(results:{index:number;evidence:WebEvidence}[]):ResearchSource[]{
 const out:ResearchSource[]=[];const where=new Map<string,ResearchSource>();
 for(const r of [...results].sort((a,b)=>a.index-b.index)){
  const evidence=parseWebEvidence(JSON.stringify(r.evidence));
  if(!evidence)continue;
  for(const s of evidence.sources){
   if(!safeSourceUrl(s.url))continue;
   const key=canonical(s.url),old=where.get(key);
   if(old){if(!old.queryIndexes.includes(r.index))old.queryIndexes.push(r.index);continue;}
   if(out.length>=MAX_EVIDENCE)continue;
   const source={...s,id:out.length+1,checkedAt:evidence.checkedAt,queryIndexes:[r.index]};
   where.set(key,source);out.push(source);
  }
 }
 return out;
}
export function assessCoverage(plan:ResearchPlan,sources:ResearchSource[],attempted:number):ResearchCoverage{
 const domains=new Set(sources.map(s=>new URL(s.url).hostname.replace(/^www\./,'')));
 const uncovered=plan.queries.map((_,i)=>i).filter(i=>!sources.some(s=>s.queryIndexes.includes(i)));
 const sparse=sources.length<5||domains.size<3||uncovered.length>0;
 const reason=sparse?'Limited independent result coverage or an unanswered query.':'Initial result diversity is adequate; checking contrary evidence and limitations.';
 // Follow-up words are derived strictly from the approved public question/queries.
 // Untrusted evidence text can never alter an outbound query or choose a tool.
 let followUp:string|undefined;
 if(attempted<plan.creditBudget){
  const base=uncovered.length?plan.queries[uncovered[0]].slice(0,850):plan.question;
  const q=(base+(sparse?' independent evidence additional sources':' contrary evidence limitations updated findings')).trim().slice(0,1000);
  if(validSearchQuery(q)&&!plan.queries.some(x=>x.toLowerCase()===q.toLowerCase()))followUp=q;
 }
 return {sources:sources.length,domains:domains.size,uncovered,reason,followUp};
}
/** Output evidence fallback uses actual provider excerpts, not model-invented findings. */
export function extractiveResearch(sources:ResearchSource[],coverage:ResearchCoverage):ResearchSynthesis{
 return {claims:sources.slice(0,8).map(s=>({text:s.title+': '+s.excerpt,sourceIds:[s.id]})),limitations:['Evidence excerpts are retrieved search snippets, not independently verified full-page content.','This is an extractive evidence digest, not model reasoning or proof of a claim.',coverage.reason]};
}
/** Strict citation binding. Semantic verification still requires reviewing each source. */
export function validateSynthesis(raw:unknown,sources:ResearchSource[]):ResearchSynthesis|undefined{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return;
 const v=raw as Record<string,unknown>;
 if(Object.keys(v).some(k=>!['claims','limitations'].includes(k))||!Array.isArray(v.claims)||!v.claims.length||v.claims.length>10||!Array.isArray(v.limitations)||v.limitations.length>6)return;
 const ids=new Set(sources.map(s=>s.id));
 const clean=(x:unknown,n:number):x is string=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=n&&validSearchQuery(x)&&!/(?:https?:\/\/|\[S\d+\])/i.test(x);
 const claims:ResearchClaim[]=[];
 for(const c of v.claims){if(!c||typeof c!=='object'||Object.keys(c).some(k=>!['text','sourceIds'].includes(k))||!clean(c.text,700)||!Array.isArray(c.sourceIds)||!c.sourceIds.length||c.sourceIds.length>5||new Set(c.sourceIds).size!==c.sourceIds.length||!c.sourceIds.every((id:unknown)=>typeof id==='number'&&ids.has(id)))return;claims.push({text:c.text,sourceIds:c.sourceIds});}
 if(!v.limitations.every(x=>clean(x,500)))return;
 return {claims,limitations:v.limitations};
}
export async function* executeDeepResearch(plan:ResearchPlan,search:(query:string,signal:AbortSignal)=>Promise<WebEvidence>,signal:AbortSignal,synthesize?:(sources:ResearchSource[],signal:AbortSignal)=>Promise<ResearchSynthesis>):AsyncGenerator<DeepResearchEvent>{
 plan=validateResearchPlan(plan.question,plan.queries,plan.creditBudget);
 let attempted=0,completed=0,failed=false;const results:{index:number;evidence:WebEvidence}[]=[];
 yield {kind:'plan',plan};
 // At most two searches concurrently. Stop launching more after the first
 // failed batch (already transmitted requests may still use quota).
 const batch=async(queries:string[],offset:number)=>{
  const tasks=queries.map(async(query,i)=>{
   const index=offset+i;
   try{const evidence=await search(query,signal);if(signal.aborted)return;
    const safe=parseWebEvidence(JSON.stringify(evidence));if(!safe||safe.query!==query)throw Error();
    return {kind:'result' as const,index,evidence:safe};
   }catch{if(!signal.aborted)return {kind:'failure' as const,index,message:'Search failed or search quota was reached. No further searches will be launched.'};}
  });
  return Promise.all(tasks);
 };
 for(let i=0;i<plan.queries.length&&!signal.aborted&&!failed;i+=2){
  const queries=plan.queries.slice(i,i+2);
  for(const [n,query] of queries.entries()){yield {kind:'searching',index:i+n,query,phase:'initial'};}
  if(signal.aborted)break;
  attempted+=queries.length;
  for(const e of await batch(queries,i)){if(!e)continue;if(e.kind==='result'){results.push(e);completed++;}else failed=true;yield e;}
 }
 let sources=collectResearchSources(results),coverage=assessCoverage(plan,sources,attempted);
 if(signal.aborted)return;
 if(failed)coverage={...coverage,followUp:undefined};
 yield {kind:'coverage',coverage};
 if(coverage.followUp&&!signal.aborted&&!failed){
  const query=coverage.followUp,index=attempted;
  yield {kind:'searching',index,query,phase:'follow-up'};
  if(!signal.aborted){attempted++;
   for(const e of await batch([query],index)){if(!e)continue;if(e.kind==='result'){results.push(e);completed++;}else failed=true;yield e;}
  }
 }
 if(signal.aborted)return;
 sources=collectResearchSources(results);
 const final={...assessCoverage(plan,sources,plan.creditBudget),followUp:undefined};
 yield {kind:'coverage',coverage:final};yield {kind:'sources',sources};
 let notice:string|undefined;
 if(sources.length){
  let synthesis=extractiveResearch(sources,final);
  if(synthesize){yield {kind:'synthesizing'};try{synthesis=await synthesize(sources,signal);}catch{notice='Free model synthesis unavailable or invalid; evidence digest retained.';}}
  if(signal.aborted)return;
  yield {kind:'synthesis',synthesis};
 }
 yield {kind:'done',attempted,completed,status:!sources.length?'empty':failed?'partial':'complete',notice};
}
