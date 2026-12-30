import {randomUUID} from 'node:crypto';
import {cancel,decideApproval,dependencyContext,dispatch,localArtifact,makePlan,resolve,start,LIMITS,type AgentTask,type Artifact,type Job,type PlanRequest} from '../agents/engine';
import {modelDraft,validateDraft} from '../agents/model';
import {ChatError} from '../intelligence/protocol';
export const MAX_RUNS=30, MAX_DAILY_DRAFTS=24, LEASE_MS=40_000, SCHEDULE_WINDOW_MS=7*24*60*60*1000;
export type Snapshot={job:Job;activeMs:number;dueAt:number|null};
export type Run={id:string;revision:number;snapshot:Snapshot;leaseUntil:number|null;updatedAt:string};
export type WorkflowGuard={id:string;revision:number;token:string};
export type RunStore={
 list(account:string):Promise<Run[]>;
 read(account:string,id:string):Promise<Run|null>;
 create(account:string,snapshot:Snapshot):Promise<Run>;
 update(account:string,run:Run,snapshot:Snapshot):Promise<Run>;
 claim(account:string,run:Run,snapshot:Snapshot,token:string,leaseUntil:number,modelSteps:number,workflow?:WorkflowGuard):Promise<Run>;
 finish(account:string,run:Run,snapshot:Snapshot,token:string):Promise<Run>;
 due(account:string,now:number):Promise<Run|null>;
 remove(account:string,run:Run):Promise<void>;
};
export function newSnapshot(req:PlanRequest,id:string,dueAt:unknown,now=Date.now()):Snapshot{
 const job=makePlan(req,id);
 if(dueAt!==null&&dueAt!==undefined){
  if(job.mode!=='local')throw new ChatError(400,'Only deterministic local plans can be scheduled. Model drafts need a signed-in manual run.');
  if(typeof dueAt!=='number'||!Number.isSafeInteger(dueAt)||dueAt<=now||dueAt>now+SCHEDULE_WINDOW_MS)throw new ChatError(400,'Choose one start time within the next seven days.');
  return {job,activeMs:0,dueAt};
 }
 return {job,activeMs:0,dueAt:null};
}
const ended=(job:Job)=>['completed','failed','cancelled'].includes(job.status);
const interruptedMessage='Interrupted before result was recorded. Not retried automatically.';
/** Local work is deterministic; model outcomes are uncertain after a crashed lease.
 * Preserve completed results, never replay a model call without explicit retry.
 */
export function recoverExpired(snapshot:Snapshot):Snapshot{
 const job={...snapshot.job,tasks:snapshot.job.tasks.map(t=>({...t}))};
 for(const task of job.tasks){
  if(task.status!=='running')continue;
  if(job.mode==='local'){task.status='pending';}
  else {
   const resolved=resolve(job,task.id,new Error(interruptedMessage));Object.assign(job,resolved);
  }
 }
 return {...snapshot,job,dueAt:job.mode==='model'?null:snapshot.dueAt};
}
export function retryInterrupted(snapshot:Snapshot):Snapshot{
 const {job}=snapshot;
 if(job.mode!=='model'||!job.tasks.some(t=>t.status==='failed'&&t.error===interruptedMessage))throw new ChatError(409,'No interrupted model tasks to retry.');
 if(job.usedSteps>=job.budget.steps||snapshot.activeMs>=job.budget.durationMs)throw new ChatError(409,'This run exhausted its budget. Create a new plan.');
 const tasks=job.tasks.map(t=>{
  if((t.status==='failed'&&t.error===interruptedMessage)||t.status==='blocked'){
   const copy={...t,status:'pending' as const};delete copy.error;return copy;
  }
  return {...t};
 });
 return {...snapshot,job:{...job,tasks,status:'running'},dueAt:null};
}
export type DraftExecutor=(task:AgentTask,job:Job,apiKey:string,signal:AbortSignal)=>Promise<Artifact>;
export const realDraft:DraftExecutor=async(task,job,apiKey,signal)=>{
 const input=validateDraft({role:task.role,goal:job.goal,context:job.context,dependencies:dependencyContext(job,task),apiKey});
 if(!input)throw Error('Connect your own valid OpenRouter key.');
 const text=await modelDraft(input,fetch,AbortSignal.any([signal,AbortSignal.timeout(25_000)]));
 return {title:task.title,text,kind:'model-draft',evidence:[{kind:'user-input',label:'Goal and context supplied by you'},...task.dependsOn.map(id=>({kind:'dependency-output' as const,label:job.tasks.find(t=>t.id===id)?.title||id})),{kind:'model-draft',label:'Free-model draft; not independently verified'}]};
};
/** One bounded batch per request (max two parallel steps), durable at each batch.
 * Credentials never stored, sent back, or used on cron. Reserve quota before
 * external inference; if a lease expires, no automatic model replay.
 */
export async function advance(store:RunStore,account:string,id:string,settings:{apiKey?:string;scheduled?:boolean;expectedRevision?:number;signal?:AbortSignal;now?:()=>number;draft?:DraftExecutor;workflow?:WorkflowGuard}={}):Promise<Run>{
 let current=await store.read(account,id);if(!current)throw new ChatError(404,'Run not found.');
 if(settings.expectedRevision!==undefined&&current.revision!==settings.expectedRevision)throw new ChatError(409,'Run changed. Refresh before retrying.');
 const now=settings.now||Date.now;
 if(current.leaseUntil!==null&&current.leaseUntil>now())throw new ChatError(409,'This run is active. Refresh its progress.');
 let snapshot=current.snapshot;
 if(current.leaseUntil!==null){
  snapshot=recoverExpired(snapshot);
  // Lease expired, CAS recovery first. A crashed model task is never replayed.
  current=await store.update(account,current,snapshot);
  if(snapshot.job.mode==='model')return current;
 }
 if(ended(snapshot.job))return current;
 if(settings.scheduled&&(snapshot.job.mode!=='local'||snapshot.dueAt===null||snapshot.dueAt>now()))throw new ChatError(409,'Run is not scheduled and due.');
 if(snapshot.job.mode==='model'&&!settings.apiKey)throw new ChatError(401,'Connect your own OpenRouter key in Connections.');
 const t0=now();
 const effectiveStart=t0-snapshot.activeMs;
 let job=snapshot.job.status==='ready'?start(snapshot.job,effectiveStart):{...snapshot.job,startedAt:effectiveStart};
 const next=dispatch(job,t0);
 job=next.job;
 if(!next.tasks.length){
  return store.update(account,current,{...snapshot,job,dueAt:null});
 }
 // Local approval tasks are only review records, even in model mode.
 const modelSteps=job.mode==='model'?next.tasks.filter(t=>!t.requiresApproval).length:0;
 const token=randomUUID();
 const running=await store.claim(account,current,{...snapshot,job},token,t0+LEASE_MS,modelSteps,settings.workflow);
 const remaining=Math.max(1,Math.min(25_000,job.budget.durationMs-snapshot.activeMs));
 const signal=AbortSignal.any([settings.signal||new AbortController().signal,AbortSignal.timeout(remaining)]);
 const outputs=await Promise.all(next.tasks.map(async task=>{
  try{
   if(signal.aborted)throw Error('Run paused before task completed.');
   return {task,output:job.mode==='local'||task.requiresApproval?localArtifact(task,job):await (settings.draft||realDraft)(task,job,settings.apiKey!,signal)};
  }catch(e){
   // No provider data or arbitrary error content persisted.
   const message=e instanceof Error&&/^Free provider request failed \(HTTP \d{3}\)\.$/.test(e.message)?e.message:'Task could not complete. Review inputs and try a new plan.';
   return {task,output:new Error(message)};
  }
 }));
 for(const {task,output} of outputs)job=resolve(job,task.id,output);
 const activeMs=Math.min(LIMITS.maxDurationMs,snapshot.activeMs+Math.max(1,now()-t0));
 const dueAt=ended(job)||job.status==='awaiting-approval'?null:snapshot.dueAt;
 return store.finish(account,running,{job,activeMs,dueAt},token);
}
export function transition(snapshot:Snapshot,action:'cancel'|'approve'|'decline'|'retry'|'recover',taskId?:string):Snapshot{
 if(action==='cancel')return {...snapshot,job:cancel(snapshot.job),dueAt:null};
 if(action==='recover')return recoverExpired(snapshot);
 if(action==='retry')return retryInterrupted(snapshot);
 if(!taskId)throw new ChatError(400,'Choose an approval step.');
 const task=snapshot.job.tasks.find(t=>t.id===taskId);
 if(!task||!task.requiresApproval||task.status!=='awaiting-approval')throw new ChatError(409,'Approval step is no longer waiting.');
 return {...snapshot,job:decideApproval(snapshot.job,taskId,action==='approve'),dueAt:null};
}
