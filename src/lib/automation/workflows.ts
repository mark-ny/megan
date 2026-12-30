import {randomUUID,createHash} from 'node:crypto';
import {ChatError} from '../intelligence/protocol';
import {LIMITS} from '../agents/engine';
import {advance,newSnapshot,transition,type RunStore,type Run,type DraftExecutor,type WorkflowGuard} from './runs';
export const MAX_WORKFLOWS=10, MAX_OCCURRENCES=14, WORKFLOW_LEASE=70_000, DAY=86400000, CONSENT_WINDOW=30*DAY;
export type Cadence='once'|'daily'|'weekly';
export type WorkflowEvent={at:number;runId:string;status:string;note:string};
export type WorkflowSnapshot={goal:string;context:string;mode:'local'|'model';cadence:Cadence;maxRuns:number;usedRuns:number;includeApproval:boolean;consentUntil:number|null;nextDue:number|null;enabled:boolean;activeRun:string|null;activeDue:number|null;history:WorkflowEvent[];notice:string};
export type Workflow={id:string;revision:number;snapshot:WorkflowSnapshot;leaseUntil:number|null;updatedAt:string};
export interface WorkflowStore{
 list(account:string):Promise<Workflow[]>;
 read(account:string,id:string):Promise<Workflow|null>;
 create(account:string,id:string,snapshot:WorkflowSnapshot):Promise<Workflow>;
 update(account:string,row:Workflow,snapshot:WorkflowSnapshot):Promise<Workflow>;
 claim(account:string,row:Workflow,snapshot:WorkflowSnapshot,token:string,leaseUntil:number):Promise<Workflow>;
 checkpoint(account:string,row:Workflow,snapshot:WorkflowSnapshot,token:string):Promise<Workflow>;
 finish(account:string,row:Workflow,snapshot:WorkflowSnapshot,token:string):Promise<Workflow>;
 due(account:string,now:number):Promise<Workflow|null>;
 remove(account:string,row:Workflow):Promise<void>;
}
export function makeWorkflow(body:Record<string,unknown>,schedulerEnabled:boolean,now=Date.now()):WorkflowSnapshot{
 const {goal,context,mode,cadence,startAt,maxRuns,modelConsent,enabled,includeApproval}=body;
 if(typeof goal!=='string'||!goal.trim()||goal.length>LIMITS.maxGoal||typeof context!=='string'||context.length>LIMITS.maxContext||
 !['local','model'].includes(String(mode))||!['once','daily','weekly'].includes(String(cadence))||typeof enabled!=='boolean'||typeof includeApproval!=='boolean'||
 typeof startAt!=='number'||!Number.isSafeInteger(startAt)||startAt<now-60_000||startAt>now+CONSENT_WINDOW||
 !Number.isInteger(maxRuns)||Number(maxRuns)<1||Number(maxRuns)>MAX_OCCURRENCES||cadence==='once'&&maxRuns!==1)throw new ChatError(400,'Invalid scheduled workflow. Choose a bounded start time, cadence and run count.');
 if(enabled&&!schedulerEnabled)throw new ChatError(409,'Background scheduler is not configured. Save paused and use Run now.');
 if(mode==='model'&&modelConsent!==true)throw new ChatError(403,'Explicit consent to free-model processing is required.');
 return {goal:goal.trim(),context:context.trim(),mode:mode as 'local'|'model',cadence:cadence as Cadence,maxRuns:Number(maxRuns),usedRuns:0,includeApproval,consentUntil:mode==='model'?now+CONSENT_WINDOW:null,nextDue:startAt,enabled,activeRun:null,activeDue:null,history:[],notice:''};
}
const event=(s:WorkflowSnapshot,runId:string,status:string,note:string,at:number):WorkflowEvent[]=>[{at,runId,status,note},...s.history].slice(0,30);
export function occurrenceId(id:string,due:number){return 'wf-'+createHash('sha256').update(id+'|'+due).digest('hex').slice(0,48)}
function upcoming(s:WorkflowSnapshot,now:number){
 if(s.cadence==='once'||s.usedRuns>=s.maxRuns)return null;
 const period=s.cadence==='daily'?DAY:7*DAY;
 const anchor=s.activeDue??now;
 return anchor+(Math.floor(Math.max(0,now-anchor)/period)+1)*period;
}
export function endOccurrence(s:WorkflowSnapshot,run:Run,now:number):WorkflowSnapshot{
 const status=run.snapshot.job.status,finished=status==='completed';
 // Failures, approval wait and cancellation intentionally stop recurrence until user review.
 const next=finished?upcoming(s,now):null;
 return {...s,activeRun:status==='awaiting-approval'?run.id:null,activeDue:status==='awaiting-approval'?s.activeDue:null,
  nextDue:next,enabled:finished&&next!==null&&s.enabled,
  history:event(s,run.id,status,finished?'Draft complete.':status==='awaiting-approval'?'Review required; future occurrences paused.':'Run stopped; review before re-enabling.',now),notice:finished?'':status==='awaiting-approval'?'Awaiting review in Agents.':'Run stopped; inspect its drafts.'};
}
type TickDeps={workflows:WorkflowStore;runs:RunStore;getKey:(a:string)=>Promise<string|undefined>;draft?:DraftExecutor;now?:()=>number};
export async function tickWorkflow(deps:TickDeps,account:string,id:string,settings:{manual:boolean;expectedRevision?:number;modelConsent?:boolean;signal?:AbortSignal;maxBatches?:number}):Promise<Workflow>{
 const {workflows,runs}=deps,now=deps.now||Date.now;
 let row=await workflows.read(account,id);if(!row)throw new ChatError(404,'Workflow not found.');
 if(settings.expectedRevision!==undefined&&row.revision!==settings.expectedRevision)throw new ChatError(409,'Workflow changed; refresh.');
 if(row.leaseUntil!==null&&row.leaseUntil>now())throw new ChatError(409,'Workflow is already executing.');
 let s=row.snapshot;
 if(!settings.manual&&(!s.enabled||s.nextDue===null||s.nextDue>now()))throw new ChatError(409,'Workflow not due.');
 if(s.mode==='model'&&((settings.manual&&settings.modelConsent!==true)||(!settings.manual&&(s.consentUntil===null||s.consentUntil<=now())))){
  if(settings.manual)throw new ChatError(403,'Confirm model processing before running.');
  return workflows.update(account,row,{...s,enabled:false,notice:'Model consent expired. Renew consent to resume.'});
 }
 if(!s.activeRun&&s.usedRuns>=s.maxRuns)throw new ChatError(409,'Workflow run allowance exhausted.');
 const apiKey=s.mode==='model'?await deps.getKey(account):undefined;
 if(s.mode==='model'&&!apiKey){
  if(settings.manual)throw new ChatError(401,'Connect your own OpenRouter key in Connections.');
  return workflows.update(account,row,{...s,enabled:false,notice:'Saved OpenRouter key missing; workflow paused.'});
 }
 // Deterministic occurrence ID persists BEFORE execution; crash after create cannot duplicate it.
 const fresh=!s.activeRun,due=s.activeDue??(settings.manual?now():s.nextDue!);
 const runId=s.activeRun||occurrenceId(id,due),token=randomUUID();
 if(fresh)s={...s,activeRun:runId,activeDue:due,usedRuns:s.usedRuns+1,history:event(s,runId,'started','Occurrence reserved.',now()),notice:''};
 row=await workflows.claim(account,row,s,token,now()+WORKFLOW_LEASE);
 let guard:WorkflowGuard={id:row.id,revision:row.revision,token};
 let run:Run|null=null;const began=now();
 try{
  run=await runs.read(account,runId);
  if(!run){
   // Only a newly reserved occurrence or an interrupted reservation may create the deterministic run.
   // A previously deleted run must never be replayed (run creation reserved via started record).
   if(!fresh&&s.history.some(h=>h.runId===runId&&h.status!=='started'))throw new ChatError(409,'The related run was deleted; create a new workflow.');
   run=await runs.create(account,newSnapshot({goal:s.goal,context:s.context,mode:s.mode,includeApproval:s.includeApproval},runId,null,now()));
  }
  // Mark linkage durably before dispatch: if the user later deletes the run, a
  // crash/retry cannot recreate it and repeat model work. A crash before linkage
  // cannot have dispatched any workflow-controlled inference.
  if(!s.history.some(h=>h.runId===runId&&h.status==='linked')){
   s={...s,history:event(s,runId,'linked','Run linked before any provider dispatch.',now())};
   row=await workflows.checkpoint(account,row,s,token);
   guard={id:row.id,revision:row.revision,token};
  }
  const batches=Math.min(settings.maxBatches??(s.mode==='model'?1:4),4);
  for(let i=0;i<batches&&now()-began<28_000;i++){
   if(['completed','failed','cancelled','awaiting-approval'].includes(run.snapshot.job.status))break;
   // Pause/revoke/cancel changes the workflow revision. The DB run claim rechecks it under the account lock.
   const current=await workflows.read(account,id);
   if(!current||current.revision!==guard.revision)throw new ChatError(409,'Workflow paused or changed.');
   run=await advance(runs,account,runId,{apiKey,expectedRevision:run.revision,signal:settings.signal,draft:deps.draft,workflow:guard,now});
  }
  if(['completed','failed','cancelled','awaiting-approval'].includes(run.snapshot.job.status))s=endOccurrence(s,run,now());
  else s={...s,history:event(s,runId,'checkpoint','Run checkpoint saved. Remaining work continues on a later scheduler tick or Run now.',now()),notice:'Checkpoint saved. Remaining steps will continue on the next scheduler tick or Run now.'};
  return await workflows.finish(account,row,s,token);
 }catch(e){
  // Quota, key, missing dependent state, or concurrency trouble pauses without dropping the run. Never blindly resubmit.
  const current=await workflows.read(account,id);if(!current||current.revision!==guard.revision)throw new ChatError(409,'Workflow changed; refresh.');
  const error=e instanceof ChatError&&[401,409,429,507].includes(e.status)?e.message:'Workflow interrupted; inspect checkpoints before continuing.';
  s={...s,enabled:false,notice:error,history:event(s,runId,'paused',error,now())};
  return workflows.finish(account,row,s,token);
 }
}
export function setWorkflowEnabled(row:Workflow,enable:boolean,schedulerReady:boolean,modelConsent:boolean,now=Date.now()):WorkflowSnapshot{
 const s=row.snapshot;
 if(!enable)return {...s,enabled:false,consentUntil:null,notice:'Paused by you. No new background batches will start.'};
 if(!schedulerReady)throw new ChatError(409,'Background scheduler is not configured.');
 if(!s.activeRun&&s.usedRuns>=s.maxRuns)throw new ChatError(409,'Workflow run allowance exhausted.');
 if(s.mode==='model'&&!modelConsent)throw new ChatError(403,'Confirm standing free-model data processing.');
 return {...s,enabled:true,nextDue:s.activeRun?now:Math.max(s.nextDue??now,now),consentUntil:s.mode==='model'?now+CONSENT_WINDOW:null,notice:''};
}
