import test from 'node:test';
import assert from 'node:assert/strict';
import { ARTIFACT_LIMIT_BYTES, validateArtifact, safeFilename, markdownToHTML, createArtifactDownload, PREVIEW_CSP } from '../src/lib/execution/artifacts.ts';
import { suggestSkills } from '../src/lib/execution/skills.ts';
import { prepareSandboxPlan, runApprovedSandbox, SANDBOX_LIMITS } from '../src/lib/execution/sandbox.ts';

test('artifact validation enforces title, format, UTF-8 size and JSON validity', () => {
  assert.equal(validateArtifact({title:'Demo', kind:'text', source:'Hello'}), null);
  assert.match(validateArtifact({title:'',kind:'text',source:'Hello'}), /title/i);
  assert.match(validateArtifact({title:'Demo',kind:'bad',source:'Hello'}), /unsupported/i);
  assert.match(validateArtifact({title:'Demo',kind:'text',source:'   '}), /content/i);
  assert.match(validateArtifact({title:'Demo',kind:'text',source:'🟢'.repeat(ARTIFACT_LIMIT_BYTES/4+1)}), /100 KB/);
  assert.match(validateArtifact({title:'Demo',kind:'json',source:'{a:2}'}), /JSON/);
});
test('filename safe, deterministic and bounded', () => {
  assert.equal(safeFilename('../My Amazing Plan', 'md'),'my-amazing-plan.md');
  assert.equal(safeFilename('CON','txt'),'artifact-con.txt');
  assert.equal(safeFilename('éclair','html'),'eclair.html');
  assert.ok(safeFilename('a'.repeat(200),'txt').length <= 60);
});
test('Markdown preview escapes tags, supports headings, lists and code', () => {
  const html=markdownToHTML('# Hello\n- Item **one**\n- Item two\n\n```js\n<script>alert(1)</script>\n```\n<img src=x onerror=alert(1)>');
  assert.match(html, /<h1>Hello<\/h1>/);
  assert.match(html, /<ul><li>Item <strong>one<\/strong><\/li><li>Item two<\/li><\/ul>/);
  assert.match(html, /<pre><code>&lt;script&gt;/);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img '));
});
test('deterministic JSON and original HTML source text download', () => {
  assert.deepEqual(createArtifactDownload({title:'Data',kind:'json',source:'{"x":1}'}, undefined), {filename:'data.json',mime:'text/plain;charset=utf-8',content:'{\n  "x": 1\n}\n'});
  const html = '<script>alert(1)</script>';
  assert.deepEqual(createArtifactDownload({title:'Demo',kind:'html',source:html},undefined,true), {filename:'demo.html.txt',mime:'text/plain;charset=utf-8',content:html});
});
test('CSP policy denies network, script, frames, forms and base URL', () => {
  for (const dir of ['default-src','script-src','connect-src','frame-src','form-action','base-uri','object-src']) {
    assert.ok(PREVIEW_CSP.includes(dir+" 'none'"));
  }
  assert.ok(!PREVIEW_CSP.includes('unsafe-eval'));
});
test('skill directory is deterministic, at most three, and only suggests vetted names', () => {
  const first=suggestSkills('Build a responsive website layout with WebGL and 3D geometry');
  assert.equal(first[0].name,'macro-web-build');
  assert.ok(first.some(s=>s.name==='threejs'));
  assert.deepEqual(first,suggestSkills('Build a responsive website layout with WebGL and 3D geometry'));
  assert.deepEqual(suggestSkills(''),[]);
  assert.deepEqual(suggestSkills('random nonsense'),[]);
  assert.ok(suggestSkills('debug tests release 3d video code website').length<=3);
});

async function fixture() {
  const plan=await prepareSandboxPlan('javascript','console.log("fixture")');
  const approval={id:'approval-1',ownerId:'owner-1',digest:plan.digest,expiresAtMs:Date.now()+60_000};
  let calls=0, disposals=0, consumed=false;
  const trusted={enabled:true,verifiedOwnerId:'owner-1',
    approvals:{async consume(id,owner,digest) {
      if (consumed || id!==approval.id || owner!==approval.ownerId || digest!==approval.digest) return false;
      consumed=true; return true;
    }},
    adapter:{enforcesPolicy(policy){return policy.network==='deny-all' && policy.persistence===false;},
      async open(policy) {
        assert.equal(policy.network,'deny-all'); calls++;
        return {async run(actual){assert.equal(actual.executable,'node');assert.deepEqual(actual.args,['main.mjs']);return {stdout:'fixture only',stderr:'',exitCode:0}},async dispose(){disposals++}};
      }}
  };
  return {plan,approval,trusted,calls:()=>calls,disposals:()=>disposals};
}
test('plan is exact and fixed, rejects oversized code and unsupported runtime', async () => {
  const a=await prepareSandboxPlan('javascript','x');
  const b=await prepareSandboxPlan('javascript','x');
  const c=await prepareSandboxPlan('python','x');
  assert.equal(a.digest,b.digest); assert.notEqual(a.digest,c.digest);
  assert.equal(a.digest.length,64); assert.equal(a.policy.network,'deny-all');
  assert.equal(a.executable,'node'); assert.deepEqual(a.args,['main.mjs']);
  await assert.rejects(prepareSandboxPlan('shell','echo hi'),/unsupported/i);
  await assert.rejects(prepareSandboxPlan('javascript','a'.repeat(SANDBOX_LIMITS.sourceBytes+1)),/24000/);
});
test('runner defaults to disabled and requires owner and an exact, fresh approval', async () => {
  const {plan,approval,trusted,calls}=await fixture();
  await assert.rejects(runApprovedSandbox(plan,approval,{...trusted,enabled:false}),/disabled/);
  await assert.rejects(runApprovedSandbox(plan,approval,{...trusted,verifiedOwnerId:null}),/disabled/);
  await assert.rejects(runApprovedSandbox({...plan,source:'different'},approval,trusted),/changed/);
  await assert.rejects(runApprovedSandbox({...plan,executable:'sh'},approval,trusted),/changed/);
  await assert.rejects(runApprovedSandbox(plan,{...approval,ownerId:'other'},trusted),/owner approval/);
  await assert.rejects(runApprovedSandbox(plan,{...approval,expiresAtMs:Date.now()-1},trusted),/owner approval/);
  await assert.rejects(runApprovedSandbox(plan,approval,{...trusted,adapter:{...trusted.adapter,enforcesPolicy(){return false}}}),/isolation/);
  assert.equal(calls(),0);
});
test('only the trusted mock adapter executes one approved plan; disposal and replay protection', async () => {
  const {plan,approval,trusted,calls,disposals}=await fixture();
  assert.deepEqual(await runApprovedSandbox(plan,approval,trusted),{stdout:'fixture only',stderr:'',exitCode:0});
  await assert.rejects(runApprovedSandbox(plan,approval,trusted),/consumed/);
  assert.equal(calls(),1); assert.equal(disposals(),1);
});
test('output byte caps and cleanup on failure', async () => {
  let f=await fixture();
  let cleaned=false;
  f.trusted.adapter.open=async()=>({async run(){return {stdout:'a'.repeat(15999)+'🟢',stderr:'more',exitCode:0}},async dispose(){cleaned=true}});
  const result=await runApprovedSandbox(f.plan,f.approval,f.trusted);
  assert.ok(new TextEncoder().encode(result.stdout+result.stderr).length<=SANDBOX_LIMITS.outputBytes);
  assert.ok(cleaned);
  f=await fixture(); cleaned=false;
  f.trusted.adapter.open=async()=>({async run(){throw new Error('fixture failure')},async dispose(){cleaned=true}});
  await assert.rejects(runApprovedSandbox(f.plan,f.approval,f.trusted),/fixture failure/);
  assert.ok(cleaned);
});
