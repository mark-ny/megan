import test from 'node:test';
import assert from 'node:assert/strict';
import {sealPrivate,openPrivate} from '../src/lib/automation/crypto';
import {advance,newSnapshot,recoverExpired,retryInterrupted,transition,type Run,type RunStore,type Snapshot} from '../src/lib/automation/runs';
import {createRunHandlers,schedulerConfig,scheduledTick} from '../src/lib/automation/http';
import {imageReceipt,validateVideoReceipt} from '../src/lib/automation/media';
import {ownerBinding,seal,type JobReceipt} from '../src/lib/video/security';
import {start,dispatch} from '../src/lib/agents/engine';
import {ChatError} from '../src/lib/intelligence/protocol';
const A='11111111-1111-1111-1111-111111111111', B='22222222-2222-2222-2222-222222222222';
const key=Buffer.alloc(32,6).toString('base64');
function memory():RunStore{
 const rows=new Map<string,Run>(),tokens=new Map<string,string>();const k=(a:string,i:string)=>a+'/'+i;
 const get=(a:string,i:string)=>rows.get(k(a,i));
 const copy=structuredClone;
 function put(a:string,s:Snapshot,revision=1,leaseUntil:number|null=null){const r={id:s.job.id,snapshot:s,revision,leaseUntil,updatedAt:new Date().toISOString()};rows.set(k(a,r.id),copy(r));return copy(r);}
 function cas(a:string,r:Run){if(get(a,r.id)?.revision!==r.revision)throw new ChatError(409,'Conflict');}
 return {async list(a){return [...rows.entries()].filter(([x])=>x.startsWith(a+'/')).map(([,r])=>copy(r));},async read(a,i){return copy(get(a,i)||null);},async create(a,s){return copy(get(a,s.job.id)||put(a,s));},async update(a,r,s){cas(a,r);return put(a,s,r.revision+1);},async claim(a,r,s,t,l){cas(a,r);if(r.leaseUntil!=null)throw new ChatError(409,'Active');tokens.set(k(a,r.id),t);return put(a,s,r.revision+1,l);},async finish(a,r,s,t){cas(a,r);if(tokens.get(k(a,r.id))!==t)throw new ChatError(409,'Wrong lease');return put(a,s,r.revision+1);},async due(a,now){return (await this.list(a)).find(r=>r.snapshot.dueAt!==null&&r.snapshot.dueAt<=now&&r.snapshot.job.mode==='local'&&['ready','running'].includes(r.snapshot.job.status))||null;},async remove(a,r){cas(a,r);rows.delete(k(a,r.id))}};
}
test('private AES-GCM authenticates domain, account, id and revision; ciphertext randomized',()=>{
 const payload={secret:'sample private goal'};const cipher=sealPrivate(payload,'agent-run-v1',A,'run',1,key);
 assert.deepEqual(openPrivate(cipher,'agent-run-v1',A,'run',1,key),payload);
 assert.notEqual(cipher,sealPrivate(payload,'agent-run-v1',A,'run',1,key));
 assert.ok(!cipher.includes(payload.secret));
 for(const [domain,a,id,rev] of [['media-library-v1',A,'run',1],['agent-run-v1',B,'run',1],['agent-run-v1',A,'swap',1],['agent-run-v1',A,'run',2]] as const)assert.throws(()=>openPrivate(cipher,domain,a,id,rev,key));
});
test('local DAG advances durable checkpoints, dependencies and approvals',async()=>{
 const store=memory();await store.create(A,newSnapshot({goal:'Research and build a marketing website and video; publish',mode:'local'},'run',null));
 let r=await advance(store,A,'run');assert.equal(r.snapshot.job.tasks[0].status,'succeeded');
 r=await advance(store,A,'run');assert.equal(r.snapshot.job.tasks.filter(t=>t.status==='succeeded').length,3);
 r=await advance(store,A,'run');r=await advance(store,A,'run');r=await advance(store,A,'run');
 assert.equal(r.snapshot.job.status,'awaiting-approval');
 r=await store.update(A,r,transition(r.snapshot,'approve','approval'));
 r=await advance(store,A,'run');assert.equal(r.snapshot.job.status,'completed');assert.match(r.snapshot.job.tasks.at(-1)!.artifact!.text,/has not been sent/);
 assert.equal(await store.read(B,'run'),null);
});
test('parallel model batch calls mocked executor at most two times, stale revision cannot replay',async()=>{
 const store=memory();const r=await store.create(A,newSnapshot({goal:'Build a marketing video',mode:'model'},'m',null));
 let active=0,peak=0,calls=0;
 const run=await advance(store,A,'m',{apiKey:'mock',expectedRevision:r.revision,draft:async(task)=>{calls++;active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,5));active--;return {title:task.title,text:'mock',kind:'model-draft',evidence:[]};}});
 assert.equal(calls,2);assert.equal(peak,2);
 assert.equal(run.snapshot.job.usedSteps,2);
 await assert.rejects(()=>advance(store,A,'m',{expectedRevision:r.revision}),/Run changed/);assert.equal(calls,2);
});
test('expired model lease fails uncertain work without replay; explicit retry reserves new work',()=>{
 const s=newSnapshot({goal:'Build website',mode:'model'},'x',null);
 s.job=dispatch(start(s.job)).job;const recovered=recoverExpired(s);
 assert.equal(recovered.job.tasks[0].status,'failed');assert.equal(recovered.job.tasks[1].status,'blocked');
 const retried=retryInterrupted(recovered);assert.equal(retried.job.tasks[0].status,'pending');assert.equal(retried.job.usedSteps,1);
 const local=newSnapshot({goal:'Build website',mode:'local'},'x',null);local.job=dispatch(start(local.job)).job;
 assert.equal(recoverExpired(local).job.tasks[0].status,'pending');
});
test('bounded local scheduling and secret enforcement',async()=>{
 const now=Date.now();assert.throws(()=>newSnapshot({goal:'Task',mode:'model'},'x',now+1000,now),/Only deterministic/);
 assert.throws(()=>newSnapshot({goal:'Task'},'x',now+8*864e5,now),/seven days/);
 const store=memory();await store.create(A,newSnapshot({goal:'Research',mode:'local'},'later',now+1000,now-10000));
 // Insert a due local job by constructing it with a prior clock.
 await store.create(A,newSnapshot({goal:'Research',mode:'local'},'due',now-500,now-1000));
 const env:NodeJS.ProcessEnv={NODE_ENV:'test',MEGAN_AGENT_CRON_SECRET:'s'.repeat(40),MEGAN_AGENT_SCHEDULE_ACCOUNTS:A,MEGAN_AGENT_SCHEDULER_ACTIVE:'true'};
 assert.equal(schedulerConfig({NODE_ENV:'test'}).enabled,false);
 assert.equal((await scheduledTick(new Request('https://example.test'),store,env)).status,403);
 const r=await scheduledTick(new Request('https://example.test',{headers:{authorization:'Bearer '+env.MEGAN_AGENT_CRON_SECRET}}),store,env);
 assert.equal(r.status,200);assert.equal((await r.json()).advanced,1);assert.equal((await store.read(A,'due'))!.snapshot.job.tasks[0].status,'succeeded');assert.equal((await store.read(A,'later'))!.snapshot.job.status,'ready');
});
test('account API rejects cross-account, cross-origin, unconfigured schedule and extra fields',async()=>{
 const store=memory();
 const api=createRunHandlers({store,currentAccount:async()=>({id:A}),getKey:async()=>undefined,schedulerEnabled:()=>false});
 const req=(body:unknown,account=A,origin='https://example.test')=>new Request('https://example.test/api/account/agent-runs?accountId='+account,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
 const body={action:'create',id:'run',goal:'Task',mode:'local'};
 assert.equal((await api.action(req(body,B))).status,409);
 assert.equal((await api.action(req(body,A,'https://other.test'))).status,403);
 assert.equal((await api.action(req({...body,dueAt:Date.now()+1000}))).status,409);
 assert.equal((await api.action(req({...body,apiKey:'not allowed'}))).status,400);
 assert.equal((await api.action(req(body))).status,201);
 assert.equal((await api.action(req(body))).status,201);
 assert.equal((await store.list(A)).length,1);
 const model=await api.action(req({...body,id:'model',mode:'model'}));assert.equal(model.status,201);
 assert.equal((await api.action(req({action:'advance',id:'model',expectedRevision:1}))).status,403);
 assert.equal((await api.action(req({action:'advance',id:'model',expectedRevision:1,modelConsent:true}))).status,401);
});
test('video library verifies original encrypted receipt/account key and image metadata is bounded',()=>{
 const now=Date.now(),owner={namespace:'account:'+A,key:'fixture'};
 const data:JobReceipt={v:1,kind:'job',owner:ownerBinding(owner,key),expires:now+10000,id:'remote',pollingUrl:'https://example.test',model:'video-model',cost:120000};
 const token=seal(data,key);
 const r=validateVideoReceipt(token,A,'fixture',key,now);assert.equal(r.estimatedCostUsd,.12);assert.equal(r.job,token);
 assert.throws(()=>validateVideoReceipt(token,B,'fixture',key,now));
 assert.throws(()=>validateVideoReceipt(token,A,'other',key,now));assert.throws(()=>validateVideoReceipt(token,A,'fixture',key,now+20000));
 assert.equal(imageReceipt('img-abc','model','Metadata only').kind,'image');assert.throws(()=>imageReceipt('img-abc','x','x'.repeat(401)));
});
