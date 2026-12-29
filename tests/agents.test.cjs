// Run: bash tests/run-agents-tests.sh (after npm ci). No live provider calls.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const E=require(path.join(process.env.AGENTS_COMPILED,'engine.js'));
const M=require(path.join(process.env.AGENTS_COMPILED,'model.js'));
const id='fixture-run';
const run=goal=>E.start(E.makePlan({goal},id),100);
function finishWave(job,now=101){
 const d=E.dispatch(job,now);
 for(const t of d.tasks) d.job=E.resolve(d.job,t.id,E.localArtifact(t,d.job));
 return d;
}

test('role selection and dependency ordering enforce concurrency budget',()=>{
 const j=run('Research a website marketing campaign and creative video');
 assert.equal(j.tasks.length,5);
 let a=finishWave(j);assert.deepEqual(a.tasks.map(t=>t.role),['research']);
 let b=finishWave(a.job);assert.equal(b.tasks.length,2);assert.equal(b.job.usedSteps,3);
 let c=finishWave(b.job);assert.equal(c.tasks.length,1);
 let d=finishWave(c.job);assert.deepEqual(d.tasks.map(t=>t.role),['review']);
 assert.equal(d.job.status,'completed');assert.equal(d.job.usedSteps,5);
 assert.match(d.job.tasks.at(-1).artifact.text,/No independent research/i);
});
test('approval is explicit; approval only creates a record',()=>{
 let j=run('Build and deploy a website');j=finishWave(j).job;j=finishWave(j).job;
 let d=E.dispatch(j,200);assert.equal(d.job.status,'awaiting-approval');assert.equal(d.tasks.length,0);
 const blocked=d.job.tasks.at(-1);assert.equal(blocked.approval,'none');
 assert.throws(()=>E.localArtifact(blocked,d.job),/approval/i);
 assert.equal(E.dispatch(d.job,201).tasks.length,0);
 const approved=E.decideApproval(d.job,blocked.id,true);d=finishWave(approved,202);
 assert.equal(d.job.status,'completed');assert.equal(d.job.tasks.at(-1).artifact.kind,'approval-record');
 assert.match(d.job.tasks.at(-1).artifact.text,/has not been sent/);
});
test('decline is terminal and does not dispatch',()=>{
 let j=run('Send a marketing campaign');j=finishWave(j).job;j=finishWave(j).job;
 const a=E.dispatch(j,200).job;const b=E.decideApproval(a,'approval',false);
 assert.equal(b.status,'failed');assert.equal(b.tasks.at(-1).status,'rejected');assert.equal(E.dispatch(b,201).tasks.length,0);
});
test('failed dependency blocks downstream nodes',()=>{
 const d=E.dispatch(run('Research and build a website'),101);
 const failed=E.resolve(d.job,d.tasks[0].id,new Error('fixture failure'));
 assert.equal(failed.status,'failed');
 assert.equal(failed.tasks[1].status,'blocked');
 assert.equal(failed.tasks[2].status,'blocked');
});
test('cancel cancels outstanding nodes and ignores late result',()=>{
 const d=E.dispatch(run('Create a video and website'),101);
 const c=E.cancel(d.job);
 assert.equal(c.status,'cancelled');assert.equal(E.dispatch(c).tasks.length,0);
 assert.equal(E.resolve(c,d.tasks[0].id,E.localArtifact(d.tasks[0],d.job)),c);
});
test('step and elapsed budget stop future dispatch',()=>{
 const j=run('Build a website');j.budget.steps=1;
 let a=finishWave(j).job; a=E.dispatch(a,102).job;
 assert.equal(a.status,'failed');assert.match(a.tasks.at(-1).error,/budget/);
 const expired=E.dispatch(run('Research a website'),100+E.LIMITS.maxDurationMs).job;
 assert.equal(expired.status,'failed');
});
test('cyclic and invalid dependencies are rejected',()=>{
 const j=run('Build a website');j.tasks[0].dependsOn=['review'];
 assert.throws(()=>E.assertPlan(j),/cyclic/i);
 j.tasks[0].dependsOn=['missing'];assert.throws(()=>E.assertPlan(j),/invalid task dependency/i);
});
test('restored incomplete run is cancelled; no scheduling or secret persisted',()=>{
 const d=E.dispatch(run('Plan a creative video'),101);
 const restored=E.restoreSession(JSON.stringify(d.job));
 assert.equal(restored.status,'cancelled');assert.equal(restored.schedule.enabled,false);
 assert.equal(E.restoreSession('{"version":1}'),null);
});
test('explicit user key is mandatory even if environment contains a server key',()=>{
 process.env.OPENROUTER_API_KEY='test-server-fixture-key';
 const input={role:'research',goal:'Find sources',context:'facts',dependencies:''};
 assert.equal(M.validateDraft(input),null);
 assert.equal(M.validateDraft({...input,apiKey:'test-server-fixture-key'}),null);
 delete process.env.OPENROUTER_API_KEY;
});
test('mocked free-model request uses exact free route and BYOK, no tools or paid fallback',async()=>{
 const key='sk-or-v1-'+('a'.repeat(32));
 const input=M.validateDraft({role:'review',goal:'Review facts',context:'provided',dependencies:'draft',apiKey:key});
 assert.ok(input);
 const reply=await M.modelDraft(input,async(url,config)=>{
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
  const body=JSON.parse(config.body);
  assert.equal(config.headers.Authorization,'Bearer '+key);
  assert.equal(body.model,'openrouter/free');
  assert.equal(body.max_tokens,1200);
  assert.equal(body.tools,undefined);assert.equal(body.models,undefined);
  assert.equal(config.body.includes(key),false);
  return new Response(JSON.stringify({choices:[{message:{content:'A useful reviewed draft'}}]}),{status:200});
 });
 assert.equal(reply,'A useful reviewed draft');
 await assert.rejects(()=>M.modelDraft(input,async()=>new Response('',{status:429})),/HTTP 429/);
});
