import {timingSafeEqual} from 'node:crypto';
import {ChatError} from '../intelligence/protocol';
import {identity,json,response,failure} from './http';
import {validId,validAccount} from './db';
import {makeWorkflow,setWorkflowEnabled,tickWorkflow,MAX_WORKFLOWS,MAX_OCCURRENCES,type WorkflowStore} from './workflows';
import type {RunStore,DraftExecutor} from './runs';
type Deps={workflows:WorkflowStore;runs:RunStore;getKey:(a:string)=>Promise<string|undefined>;currentAccount:()=>Promise<{id:string}|null>;schedulerReady:()=>boolean;draft?:DraftExecutor};
export function schedulerReady(env:NodeJS.ProcessEnv=process.env){return env.MEGAN_AGENT_SCHEDULER_ACTIVE==='true'&&Boolean((env.CRON_SECRET||env.MEGAN_AGENT_CRON_SECRET||'').length>=32)}
export function createWorkflowHandlers(deps:Deps){
 return {
  async list(req:Request){try {const account=await identity(req,deps.currentAccount);return response({workflows:await deps.workflows.list(account),schedulerReady:deps.schedulerReady(),maxWorkflows:MAX_WORKFLOWS,maxOccurrences:MAX_OCCURRENCES})}catch(e){return failure(e)}},
  async action(req:Request){try{
   const account=await identity(req,deps.currentAccount,true),body=await json(req);
   if(!validId(body.id))throw new ChatError(400,'Invalid workflow ID.');
   const id=body.id,act=body.action;
   const allowed=(fields:string[])=>{if(Object.keys(body).some(k=>!fields.includes(k)))throw new ChatError(400,'Unexpected workflow fields.')};
   if(act==='create'){
    allowed(['id','action','goal','context','mode','cadence','startAt','maxRuns','enabled','includeApproval','modelConsent']);
    const s=makeWorkflow(body,deps.schedulerReady());
    if(s.mode==='model'&&s.enabled&&!await deps.getKey(account))throw new ChatError(401,'Save your OpenRouter key before enabling model schedules.');
    return response({workflow:await deps.workflows.create(account,id,s)},201);
   }
   allowed(['id','action','expectedRevision','modelConsent']);
   if(!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<1||Number(body.expectedRevision)>2147483645)throw new ChatError(400,'Invalid workflow revision.');
   const row=await deps.workflows.read(account,id);if(!row)throw new ChatError(404,'Workflow not found.');
   if(row.revision!==body.expectedRevision)throw new ChatError(409,'Workflow changed. Refresh.');
   if(act==='delete'){
    if(row.snapshot.enabled)throw new ChatError(409,'Pause first.');
    await deps.workflows.remove(account,row);return response({deleted:true});
   }
   if(act==='enable'||act==='pause'){
    const s=setWorkflowEnabled(row,act==='enable',deps.schedulerReady(),body.modelConsent===true);
    if(act==='enable'&&s.mode==='model'&&!await deps.getKey(account))throw new ChatError(401,'Save your OpenRouter key in Connections.');
    return response({workflow:await deps.workflows.update(account,row,s)});
   }
   if(act==='run-now')return response({workflow:await tickWorkflow(deps,account,id,{manual:true,expectedRevision:row.revision,modelConsent:body.modelConsent===true,signal:req.signal,maxBatches:row.snapshot.mode==='model'?1:4})});
   throw new ChatError(400,'Unknown workflow action.');
  }catch(e){return failure(e)}}
 };
}
export async function scheduledWorkflowTick(req:Request,deps:Pick<Deps,'workflows'|'runs'|'getKey'|'draft'>&{dueIds:()=>Promise<{account:string;id:string}[]>},env:NodeJS.ProcessEnv=process.env){
 if(!schedulerReady(env))return response({error:'Scheduler unavailable or unauthorized.'},403);
 const expected=env.CRON_SECRET||env.MEGAN_AGENT_CRON_SECRET||'',header=req.headers.get('authorization')||'';
 const a=Buffer.from(header),b=Buffer.from('Bearer '+expected);
 if(a.length!==b.length||!timingSafeEqual(a,b))return response({error:'Scheduler unavailable or unauthorized.'},403);
 let advanced=0;
 try{
  // At most five distinct account batches concurrently. Per-account run
  // locks and quota remain authoritative; the request remains bounded.
  const candidates=(await deps.dueIds()).filter(i=>validAccount(i.account)&&validId(i.id)).slice(0,5);
  const distinct=[...new Map(candidates.map(item=>[item.account,item])).values()];
  const results=await Promise.allSettled(distinct.map(item=>tickWorkflow(deps,item.account,item.id,{manual:false,signal:req.signal})));
  advanced=results.filter(r=>r.status==='fulfilled').length;
  if(results.some(r=>r.status==='rejected'&&!(r.reason instanceof ChatError&&r.reason.status===409)))return response({error:'Some scheduled workflows temporarily unavailable.',advanced},503);
  return response({advanced,scheduler:'bounded opted-in workflow batch'});
 }catch{return response({error:'Scheduled workflow temporarily unavailable.'},503)}
}
