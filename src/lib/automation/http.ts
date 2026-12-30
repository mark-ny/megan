import {timingSafeEqual} from 'node:crypto';
import {sameOrigin} from '../accounts/origin';
import {ChatError,readBounded} from '../intelligence/protocol';
import {workspaceIsPrivate,workspaceAuthorized} from '../workspace-auth';
import {validId,validAccount} from './db';
import {advance,newSnapshot,transition,MAX_DAILY_DRAFTS,MAX_RUNS,type RunStore,type DraftExecutor} from './runs';
import {LIMITS} from '../agents/engine';
export const privateHeaders={'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'};
export const response=(data:unknown,status=200)=>Response.json(data,{status,headers:privateHeaders});
export const failure=(error:unknown)=>error instanceof ChatError?response({error:error.message},error.status):response({error:'Private workspace operation unavailable. Refresh before retrying.'},503);
export async function json(req:Request,max=12_000){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ChatError(415,'Expected JSON.');
 if(Number(req.headers.get('content-length')||0)>max)throw new ChatError(413,'Request too large.');
 try{
  const data=JSON.parse(await readBounded(req.body,max));
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
  return data as Record<string,unknown>;
 }catch(e){if(e instanceof ChatError)throw e;throw new ChatError(400,'Invalid request.');}
}
type Account={id:string};
export async function identity(req:Request,currentAccount:()=>Promise<Account|null>,write=false){
 if(workspaceIsPrivate()&&!await workspaceAuthorized(req))throw new ChatError(401,'Private workspace sign-in required.');
 if(!sameOrigin(req,write)||req.headers.get('sec-fetch-site')==='cross-site')throw new ChatError(403,'Cross-origin request rejected.');
 const account=await currentAccount();
 if(!account)throw new ChatError(401,'Sign in with your verified account.');
 if(new URL(req.url).searchParams.get('accountId')!==account.id)throw new ChatError(409,'Your sign-in changed. Refresh the workspace.');
 return account.id;
}
type Deps={store:RunStore;currentAccount:()=>Promise<Account|null>;getKey:(account:string)=>Promise<string|undefined>;schedulerEnabled:(account:string)=>boolean;draft?:DraftExecutor};
const allowed=(body:Record<string,unknown>,fields:string[])=>{if(Object.keys(body).some(key=>!fields.includes(key)))throw new ChatError(400,'Unexpected request fields.');};
export function createRunHandlers(deps:Deps){
 return {
  async list(req:Request){try{
   const account=await identity(req,deps.currentAccount);
   return response({runs:await deps.store.list(account),schedulerEnabled:deps.schedulerEnabled(account),limits:{maxRuns:MAX_RUNS,maxDailyModelSteps:MAX_DAILY_DRAFTS,maxParallelSteps:LIMITS.maxConcurrency,maxSteps:LIMITS.maxSteps}});
  }catch(e){return failure(e)}},
  async action(req:Request){try{
   const account=await identity(req,deps.currentAccount,true),body=await json(req);
   if(!validId(body.id))throw new ChatError(400,'Invalid run ID.');
   const id=body.id,action=body.action;
   if(action==='create'){
    allowed(body,['action','id','goal','context','mode','includeApproval','dueAt']);
    if(typeof body.goal!=='string'||!body.goal.trim()||body.goal.length>LIMITS.maxGoal||
      (body.context!==undefined&&(typeof body.context!=='string'||body.context.length>LIMITS.maxContext))||
      !['local','model'].includes(String(body.mode))||(body.includeApproval!==undefined&&typeof body.includeApproval!=='boolean'))throw new ChatError(400,'Invalid plan input.');
    if(body.dueAt!=null&&!deps.schedulerEnabled(account))throw new ChatError(409,'Background scheduling is not configured for your account. Run the plan manually.');
    const snapshot=newSnapshot({goal:body.goal,context:body.context as string|undefined,mode:body.mode as 'local'|'model',includeApproval:body.includeApproval===true},id,body.dueAt);
    return response({run:await deps.store.create(account,snapshot)},201);
   }
   allowed(body,['action','id','expectedRevision','taskId','modelConsent']);
   if(!Number.isInteger(body.expectedRevision)||Number(body.expectedRevision)<1||Number(body.expectedRevision)>2147483645)throw new ChatError(400,'Invalid run revision.');
   const current=await deps.store.read(account,id);
   if(!current)throw new ChatError(404,'Run not found.');
   if(current.revision!==body.expectedRevision)throw new ChatError(409,'Run changed. Refresh before retrying.');
   if(action==='advance'){
    if(current.snapshot.job.mode==='model'&&body.modelConsent!==true)throw new ChatError(403,'Confirm free-model draft processing before advancing.');
    const apiKey=current.snapshot.job.mode==='model'?await deps.getKey(account):undefined;
    return response({run:await advance(deps.store,account,id,{apiKey,expectedRevision:current.revision,signal:req.signal,draft:deps.draft})});
   }
   if(action==='delete'){await deps.store.remove(account,current);return response({deleted:true})}
   if(action==='recover'){
    if(current.leaseUntil===null||current.leaseUntil>Date.now())throw new ChatError(409,'No expired run lease to recover.');
   }else if(current.leaseUntil!==null&&action!=='cancel')throw new ChatError(409,'This run is active or interrupted. Cancel or recover first.');
   if(body.taskId!==undefined&&!validId(body.taskId))throw new ChatError(400,'Invalid task ID.');
   if(!['cancel','approve','decline','retry','recover'].includes(String(action)))throw new ChatError(400,'Unknown run action.');
   const snapshot=transition(current.snapshot,action as 'cancel'|'approve'|'decline'|'retry'|'recover',body.taskId as string|undefined);
   return response({run:await deps.store.update(account,current,snapshot)});
  }catch(e){return failure(e)}}
 };
}
export function schedulerConfig(env:NodeJS.ProcessEnv=process.env){
 const secret=env.MEGAN_AGENT_CRON_SECRET?.trim()||'';
 const raw=(env.MEGAN_AGENT_SCHEDULE_ACCOUNTS||'').split(',').map(a=>a.trim()).filter(Boolean);
 // Explicit allowlist at most three accounts; bounded one batch per invocation.
 const accounts=[...new Set(raw.filter(validAccount))];
 return {secret,accounts,enabled:env.MEGAN_AGENT_SCHEDULER_ACTIVE==='true'&&secret.length>=32&&accounts.length>0&&accounts.length<=3&&raw.every(validAccount)};
}
function authorizedCron(req:Request,secret:string){
 const header=req.headers.get('authorization')||'';
 if(!header.startsWith('Bearer '))return false;
 const given=Buffer.from(header.slice(7)),expected=Buffer.from(secret);
 return given.length===expected.length&&timingSafeEqual(given,expected);
}
export async function scheduledTick(req:Request,store:RunStore,env:NodeJS.ProcessEnv=process.env){
 const config=schedulerConfig(env);
 if(!config.enabled||!authorizedCron(req,config.secret))return response({error:'Scheduler unavailable or unauthorized.'},403);
 let advanced=0;
 // One batch total per invocation, no provider calls, no account data in output.
 for(const account of config.accounts){
  try{
   const due=await store.due(account,Date.now());
   if(due){await advance(store,account,due.id,{scheduled:true,signal:req.signal});advanced=1;break;}
  }catch(e){
   if(e instanceof ChatError&&e.status===409)continue;
   return response({error:'Scheduled run temporarily unavailable.'},503);
  }
 }
 return response({advanced,scheduler:'one bounded local batch'});
}
