import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorkflow,tickWorkflow,setWorkflowEnabled,occurrenceId,DAY,type Workflow,type WorkflowSnapshot,type WorkflowStore} from '../src/lib/automation/workflows';
import {createWorkflowHandlers,schedulerReady,scheduledWorkflowTick} from '../src/lib/automation/workflow-http';
import {ChatError} from '../src/lib/intelligence/protocol';
import {type RunStore,type Run,type Snapshot,transition} from '../src/lib/automation/runs';
import {sealPrivate,openPrivate} from '../src/lib/automation/crypto';
const A='11111111-1111-1111-1111-111111111111',B='22222222-2222-2222-2222-222222222222',now=Date.now();
const seed={goal:'Research and build marketing video',context:'Supplied facts',mode:'local',cadence:'daily',startAt:now,maxRuns:3,enabled:true,includeApproval:false};
const key=Buffer.alloc(32,2).toString('base64');
function mockStores(){
 const ws=new Map<string,Workflow>(),rs=new Map<string,Run>(),tokens=new Map<string,string>(),rt=new Map<string,string>(),k=(a:string,id:string)=>a+'/'+id;
 const clone=structuredClone,conflict=()=>new ChatError(409,'Conflict');
 const wf=(a:string,id:string,s:WorkflowSnapshot,rev=1,leaseUntil:number|null=null)=>{const r={id,revision:rev,snapshot:s,leaseUntil,updatedAt:new Date().toISOString()};ws.set(k(a,id),clone(r));return clone(r)};
 const run=(a:string,s:Snapshot,rev=1,leaseUntil:number|null=null)=>{const r={id:s.job.id,revision:rev,snapshot:s,leaseUntil,updatedAt:new Date().toISOString()};rs.set(k(a,r.id),clone(r));return clone(r)};
 const check=(a:string,r:Workflow)=>{if(ws.get(k(a,r.id))?.revision!==r.revision)throw conflict()};
 const checkRun=(a:string,r:Run)=>{if(rs.get(k(a,r.id))?.revision!==r.revision)throw conflict()};
 const workflows:WorkflowStore={
  async list(a){return [...ws.entries()].filter(([i])=>i.startsWith(a+'/')).map(([,r])=>clone(r))},
  async read(a,id){return clone(ws.get(k(a,id))||null)},
  async create(a,id,s){return clone(ws.get(k(a,id))||wf(a,id,s))},
  async update(a,r,s){check(a,r);return wf(a,r.id,s,r.revision+1)},
  async claim(a,r,s,t,l){check(a,r);tokens.set(k(a,r.id),t);return wf(a,r.id,s,r.revision+1,l)},
  async checkpoint(a,r,s,t){check(a,r);if(tokens.get(k(a,r.id))!==t)throw conflict();return wf(a,r.id,s,r.revision+1,r.leaseUntil)},
  async finish(a,r,s,t){check(a,r);if(tokens.get(k(a,r.id))!==t)throw conflict();return wf(a,r.id,s,r.revision+1)},
  async due(a,n){return (await this.list(a)).find(r=>r.snapshot.enabled&&r.snapshot.nextDue!==null&&r.snapshot.nextDue<=n)||null},
  async remove(a,r){check(a,r);ws.delete(k(a,r.id))}
 };
 const runs:RunStore={
  async list(a){return [...rs.entries()].filter(([i])=>i.startsWith(a+'/')).map(([,r])=>clone(r))},
  async read(a,id){return clone(rs.get(k(a,id))||null)},
  async create(a,s){return clone(rs.get(k(a,s.job.id))||run(a,s))},async update(a,r,s){checkRun(a,r);return run(a,s,r.revision+1)},
  async claim(a,r,s,t,l,_,guard){checkRun(a,r);if(guard){const w=await workflows.read(a,guard.id);if(!w||w.revision!==guard.revision||tokens.get(k(a,w.id))!==guard.token)throw conflict()}rt.set(k(a,r.id),t);return run(a,s,r.revision+1,l)},
  async finish(a,r,s,t){checkRun(a,r);if(rt.get(k(a,r.id))!==t)throw conflict();return run(a,s,r.revision+1)},
  async due(){return null},async remove(a,r){checkRun(a,r);rs.delete(k(a,r.id))}
 };
 return {workflows,runs,getKey:async()=>undefined as string|undefined,now:()=>now};
}
test('recurring occurrence idempotent, completes local DAG, skips backlog and respects finite allowance',async()=>{
 const d=mockStores(),s=makeWorkflow(seed,true,now);const w=await d.workflows.create(A,'work',s);
 let r=await tickWorkflow(d,A,'work',{manual:false});
 assert.equal(r.snapshot.usedRuns,1);assert.equal(r.snapshot.activeRun,null);assert.equal(r.snapshot.history[0].status,'completed');assert.equal(r.snapshot.nextDue,now+DAY);
 assert.equal((await d.runs.list(A)).length,1);assert.equal(await d.workflows.read(B,'work'),null);
 await assert.rejects(()=>tickWorkflow(d,A,'work',{manual:false}),/not due/);
 await assert.rejects(()=>tickWorkflow(d,A,'work',{manual:true,expectedRevision:w.revision}),/changed/);
 const later={...d,now:()=>now+3*DAY+100};
 r=await tickWorkflow(later,A,'work',{manual:false});assert.equal(r.snapshot.usedRuns,2);assert.equal(r.snapshot.nextDue,now+4*DAY);assert.equal((await d.runs.list(A)).length,2);
});
test('standing consent explicit, expired/missing key pauses; manual opt-in required independently',async()=>{
 assert.throws(()=>makeWorkflow({...seed,mode:'model'},true,now),/Explicit consent/);
 const d=mockStores();const s=makeWorkflow({...seed,mode:'model',modelConsent:true},true,now);
 await d.workflows.create(A,'model',s);
 let r=await tickWorkflow(d,A,'model',{manual:false});assert.equal(r.snapshot.enabled,false);assert.match(r.snapshot.notice,/key missing/);
 assert.equal((await d.runs.list(A)).length,0);
 await assert.rejects(()=>tickWorkflow(d,A,'model',{manual:true}),/Confirm model/);
 const renewed=await d.workflows.update(A,r,setWorkflowEnabled(r,true,true,true,now));
 r=await tickWorkflow({...d,now:()=>now+31*DAY},A,'model',{manual:false});assert.equal(r.snapshot.enabled,false);assert.match(r.snapshot.notice,/consent expired/);assert.ok(renewed.snapshot.consentUntil);
});
test('bounded model execution persists pending batch; next tick resumes same occurrence with no duplicate call',async()=>{
 const d=mockStores();let calls=0;
 const deps={...d,getKey:async()=> 'fixture',draft:async(task:any)=>{calls++;return {kind:'model-draft' as const,title:task.title,text:'Mocked specialist',evidence:[]}}};
 await d.workflows.create(A,'model',makeWorkflow({...seed,mode:'model',modelConsent:true},true,now));
 let r=await tickWorkflow(deps,A,'model',{manual:false});const id=r.snapshot.activeRun!;assert.ok(id);assert.equal(r.snapshot.usedRuns,1);assert.equal(calls,1);
 r=await tickWorkflow(deps,A,'model',{manual:false});assert.equal(r.snapshot.activeRun,id);assert.equal(r.snapshot.usedRuns,1);assert.equal(calls,3);
 assert.equal((await d.runs.list(A)).length,1);
 await d.workflows.update(A,r,setWorkflowEnabled(r,false,true,false));
 await assert.rejects(()=>tickWorkflow(deps,A,'model',{manual:false}),/not due/);
 assert.equal(calls,3);
});
test('consequential action review stops recurrence and never executes action',async()=>{
 const d=mockStores();await d.workflows.create(A,'review',makeWorkflow({...seed,goal:'Publish a marketing campaign'},true,now));
 let w=await tickWorkflow(d,A,'review',{manual:false});
 assert.equal(w.snapshot.enabled,false);assert.ok(w.snapshot.activeRun);assert.equal(w.snapshot.history[0].status,'awaiting-approval');
 const run=(await d.runs.read(A,w.snapshot.activeRun!))!;assert.equal(run.snapshot.job.status,'awaiting-approval');
 await d.runs.update(A,run,transition(run.snapshot,'approve','approval'));
 w=await tickWorkflow(d,A,'review',{manual:true});assert.equal(w.snapshot.history[0].status,'completed');
 const finished=(await d.runs.list(A))[0];assert.match(finished.snapshot.job.tasks.at(-1)!.artifact!.text,/has not been sent/);
});
test('crash after occurrence reservation resumes deterministic ID; no second occurrence',async()=>{
 const d=mockStores();const s=makeWorkflow(seed,true,now),id=occurrenceId('crash',now);
 let row=await d.workflows.create(A,'crash',s);
 row=await d.workflows.claim(A,row,{...s,activeRun:id,activeDue:now,usedRuns:1,history:[{at:now,runId:id,status:'started',note:'Reserved'}]},'old',now-1);
 const r=await tickWorkflow(d,A,'crash',{manual:false});
 assert.equal(r.snapshot.usedRuns,1);assert.equal((await d.runs.list(A))[0].id,id);
});
test('API rejects untrusted account, cross-origin, invalid fields, unconfigured enable, model consent, replay',async()=>{
 const d=mockStores(),api=createWorkflowHandlers({...d,currentAccount:async()=>({id:A}),schedulerReady:()=>false});
 const req=(body:unknown,account=A,origin='https://example.test')=>new Request('https://example.test/api/account/workflows?accountId='+account,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
 const body={...seed,action:'create',id:'w'};
 assert.equal((await api.action(req(body,B))).status,409);assert.equal((await api.action(req(body,A,'https://bad.test'))).status,403);
 assert.equal((await api.action(req(body))).status,409);assert.equal((await api.action(req({...body,enabled:false,apiKey:'no'}))).status,400);
 assert.equal((await api.action(req({...body,enabled:false,mode:'model'}))).status,403);
 assert.equal((await api.action(req({...body,enabled:false}))).status,201);
 assert.equal((await api.action(req({id:'w',action:'enable',expectedRevision:1}))).status,409);
 assert.equal((await api.action(req({id:'w',action:'run-now',expectedRevision:1}))).status,200);
 assert.equal((await api.action(req({id:'w',action:'run-now',expectedRevision:1}))).status,409);
});
test('scheduler secret is mandatory and discovery never invoked before authorization; global IDs bounded',async()=>{
 const d=mockStores(),secret='a'.repeat(40),env:NodeJS.ProcessEnv={NODE_ENV:'test',CRON_SECRET:secret,MEGAN_AGENT_SCHEDULER_ACTIVE:'true'};let discoveries=0;
 const deps={...d,dueIds:async()=>{discoveries++;return [{account:A,id:'a'},{account:A,id:'a'},{account:B,id:'b'}]}};
 for(const [account,id] of [[A,'a'],[B,'b']])await d.workflows.create(account,id,makeWorkflow(seed,true,now));
 assert.equal(schedulerReady({NODE_ENV:'test'}),false);
 assert.equal((await scheduledWorkflowTick(new Request('https://example.test'),deps,env)).status,403);assert.equal(discoveries,0);
 const res=await scheduledWorkflowTick(new Request('https://example.test',{headers:{authorization:'Bearer '+secret}}),deps,env);
 assert.equal(res.status,200);assert.equal((await res.json()).advanced,2);assert.equal(discoveries,1);
 assert.equal((await d.runs.list(A)).length,1);assert.equal((await d.runs.list(B)).length,1);
});
test('workflow snapshots encrypt against own tenant, separate domain, revision',()=>{
 const s=makeWorkflow(seed,true,now),ct=sealPrivate(s,'agent-workflow-v1',A,'w',1,key);
 assert.deepEqual(openPrivate(ct,'agent-workflow-v1',A,'w',1,key),s);
 assert.throws(()=>openPrivate(ct,'agent-workflow-v1',B,'w',1,key));
 assert.throws(()=>openPrivate(ct,'agent-run-v1',A,'w',1,key));
});
test('pause during in-flight model draft cannot restore scheduling or dispatch a second batch',async()=>{
 const d=mockStores();await d.workflows.create(A,'race',makeWorkflow({...seed,mode:'model',modelConsent:true},true,now));
 let entered!:()=>void,release!:()=>void;
 const running=new Promise<void>(resolve=>{entered=resolve}),hold=new Promise<void>(resolve=>{release=resolve});let calls=0;
 const deps={...d,getKey:async()=> 'fixture',draft:async(task:any)=>{calls++;entered();await hold;return {kind:'model-draft' as const,title:task.title,text:'Mock draft',evidence:[]}}};
 const pending=tickWorkflow(deps,A,'race',{manual:false});await running;
 const current=(await d.workflows.read(A,'race'))!;
 await d.workflows.update(A,current,setWorkflowEnabled(current,false,true,false));release();
 await assert.rejects(()=>pending,/changed/);
 const paused=(await d.workflows.read(A,'race'))!;
 assert.equal(paused.snapshot.enabled,false);assert.equal(paused.snapshot.consentUntil,null);
 await assert.rejects(()=>tickWorkflow(deps,A,'race',{manual:false}),/not due/);
 assert.equal(calls,1);
});
test('deleted linked occurrence is never recreated or replayed automatically',async()=>{
 const d=mockStores();let calls=0;const deps={...d,getKey:async()=> 'fixture',draft:async(task:any)=>{calls++;return {kind:'model-draft' as const,title:task.title,text:'Mock',evidence:[]}}};
 await d.workflows.create(A,'delete',makeWorkflow({...seed,mode:'model',modelConsent:true},true,now));
 let w=await tickWorkflow(deps,A,'delete',{manual:false});
 const r=(await d.runs.read(A,w.snapshot.activeRun!))!;await d.runs.remove(A,r);
 w=await tickWorkflow(deps,A,'delete',{manual:false});assert.equal(w.snapshot.enabled,false);assert.match(w.snapshot.notice,/deleted/);assert.equal(calls,1);assert.equal((await d.runs.list(A)).length,0);
});
