import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createVideoEditHandlers,getEditWorkerConfig} from '../src/lib/video-edit/routes';
import {EditDecisionError,FREE_TEXT_MODEL,type EditDecisionInput,type EditDecision,type EditPlan,type AssetObservation} from '../src/lib/video-edit/plan';
import {POST as realSession} from '../src/app/api/video/edit/session/route';
import {POST as realPlan} from '../src/app/api/video/edit/plan/route';
const ui='https://megan.example.test',worker='https://worker.example.test';
const secret='s'.repeat(48), key='sk-or-v1-'+('a'.repeat(40));
const env={MEGAN_VIDEO_EDIT_WORKER_URL:worker,MEGAN_VIDEO_EDIT_WORKER_SECRET:secret,NODE_ENV:'production'} as const;
const account={id:'account-1',email:'owner@example.test'};
const now=1800000000450;
const source:AssetObservation={id:'a'.repeat(32),role:'source',durationMs:10000,width:1280,height:720,fps:24,hasAudio:true,shotsMs:[0,2000],beatsMs:[300,500,700]};
const reference:AssetObservation={...source,id:'b'.repeat(32),role:'reference'};
const preview:AssetObservation={...source,id:'c'.repeat(32),role:'preview'};
const plan:EditPlan={version:1,sourceId:source.id,aspect:'9:16',segments:[{startMs:0,endMs:3000,speed:1.5,grade:'neutral',transition:'cut'}],rationale:'Tighter first shot.'};
const input:EditDecisionInput={mode:'plan',aspect:'9:16',brief:'Tighten opening with reference pacing',assets:[source,reference],providerConsent:true};
const validDecision:EditDecision={plan,model:FREE_TEXT_MODEL};
const jpeg='data:image/jpeg;base64,/9j/2Q=='; // Minimal marker-bound fixture; no real user image.
function request(body:unknown,headers:Record<string,string>={}){
  return new Request(ui+'/api/video/edit/plan',{method:'POST',headers:{'origin':ui,'content-type':'application/json',...headers},body:JSON.stringify(body)});
}
function fixture(overrides:Parameters<typeof createVideoEditHandlers>[0]={}){
  const calls={keys:[] as string[],decisions:[] as unknown[]};
  const routes=createVideoEditHandlers({env,now:()=>now,account:async()=>account,
    // Keep the real sameOrigin checker: Request URL has the canonical test origin.
    privateWorkspace:()=>false,key:async id=>{calls.keys.push(id);return key;},
    decide:async (v,k)=>{assert.equal(k,key);calls.decisions.push(v);return validDecision;},...overrides});
  return {routes,calls};
}
test('session token is scoped, independently verified HMAC and exactly 900 seconds',async()=>{
  const {routes,calls}=fixture();
  const response=await routes.session(request({accountId:account.id}));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  const result=await response.json();
  assert.equal(result.workerUrl,worker);
  assert.deepEqual(result.limits,{maxAssetBytes:67108864,maxReferences:3,maxDurationMs:120000});
  const [payload,signature]=result.token.split('.');
  assert.equal(signature,createHmac('sha256',secret).update(payload).digest('base64url'));
  const data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
  assert.deepEqual(data,{aud:'megan-video-edit',sub:createHmac('sha256',secret).update('owner:'+account.id).digest('hex'),iat:Math.floor(now/1000),exp:Math.floor(now/1000)+900,origin:ui});
  assert.equal(result.expiresAt,data.exp);
  assert.equal(JSON.stringify(result).includes(secret),false);
  assert.equal(JSON.stringify(data).includes(account.id),false);
  assert.deepEqual(calls.keys,[]);
  const different=await fixture({account:async()=>({...account,id:'account-2'})}).routes.session(request({}));
  const other=JSON.parse(Buffer.from((await different.json()).token.split('.')[0],'base64url').toString('utf8'));
  assert.notEqual(other.sub,data.sub);
});
test('verified-account, private workspace, origin and stale-account gates cover both endpoints',async()=>{
  for(const action of ['session','plan'] as const){
    const body=action==='session'?{}:input;
    const noAccount=fixture({account:async()=>null});
    assert.equal((await noAccount.routes[action](request(body))).status,401);
    assert.equal((await fixture({privateWorkspace:()=>true,authorizeWorkspace:async()=>false}).routes[action](request(body))).status,401);
    assert.equal((await fixture().routes[action](request(body,{origin:'https://evil.example.test'}))).status,403);
    assert.equal((await fixture().routes[action](request(body,{'sec-fetch-site':'cross-site'}))).status,403);
    assert.equal((await fixture().routes[action](request({...body,accountId:'other'}))).status,401);
    assert.equal((await fixture().routes[action](request({...body,accountId:null}))).status,400);
    assert.equal((await fixture().routes[action](request({...body,apiKey:key}))).status,400);
    assert.equal((await fixture().routes[action](request({...body,workerUrl:'https://evil.example'}))).status,400);
    assert.deepEqual(noAccount.calls.keys,[]);
  }
});
test('worker config strict HTTPS canonical origins, no paths/fragments/query/userinfo, fail closed',async()=>{
  for(const url of ['http://worker.example.test','http://localhost:8000','https://a.test/a','https://u:p@a.test','https://a.test?x=1','https://a.test#q','https://a.test/./','https://a.test/..','https://a.test ']){
    assert.throws(()=>getEditWorkerConfig({...env,MEGAN_VIDEO_EDIT_WORKER_URL:url}));
  }
  assert.equal(getEditWorkerConfig({...env,MEGAN_VIDEO_EDIT_WORKER_URL:worker+'/'}).workerUrl,worker);
  assert.equal(getEditWorkerConfig({...env,NODE_ENV:'development',MEGAN_VIDEO_EDIT_WORKER_URL:'http://127.0.0.1:8000'}).workerUrl,'http://127.0.0.1:8000');
  const {routes,calls}=fixture({env:{...env,MEGAN_VIDEO_EDIT_WORKER_SECRET:'short'}});
  assert.equal((await routes.session(request({}))).status,503);
  assert.equal((await routes.plan(request(input))).status,503);
  assert.deepEqual(calls.keys,[]);
});
test('consent and strict payload validation runs before vault/provider access',async()=>{
  const {routes,calls}=fixture();
  const bad=[
    {...input,providerConsent:false},
    {...input,frames:[{id:source.id,dataUrl:jpeg}]},
    {...input,visualConsent:true,frames:[{id:preview.id,dataUrl:jpeg}]},
    {...input,visualConsent:true,frames:[{id:source.id,dataUrl:'https://evil.example.test/video.mp4'}]},
    {...input,assets:[{...source,width:8192},reference]},
    {...input,assets:[source,{...source,id:reference.id}]},
    {...input,assets:[source,{...reference,beatsMs:[500,300]}]},
    {...input,mode:'review',previousPlan:plan},
    {...input,mode:'review',previousPlan:plan,preview,visualConsent:true,frames:[{id:source.id,dataUrl:jpeg}]},
    {...input,mode:'review',previousPlan:{...plan,sourceId:reference.id},preview},
    {...input,brief:'x'.repeat(10000)}
  ];
  for(const invalid of bad)assert.equal((await routes.plan(request(invalid))).status,400);
  assert.deepEqual(calls.keys,[]);assert.deepEqual(calls.decisions,[]);
  assert.equal((await routes.plan(request(input,{'content-type':'text/plain'}))).status,415);
  assert.equal((await routes.plan(request(input,{'content-length':'1900001'}))).status,413);
  const oversized=request({...input,brief:'x'.repeat(1900001)});
  assert.equal((await routes.plan(oversized)).status,413);
});
test('plan uses only current account vault credential and strips client account identity',async()=>{
  const {routes,calls}=fixture();
  const response=await routes.plan(request({...input,accountId:account.id}));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),validDecision);
  assert.deepEqual(calls.keys,[account.id]);
  assert.deepEqual(calls.decisions,[input]);
});
test('visual and review routes accept properly scoped sheets and plan',async()=>{
  const {routes,calls}=fixture();
  const visual={...input,visualConsent:true,frames:[{id:source.id,dataUrl:jpeg}]};
  // Output model must match vision route.
  const vision=fixture({decide:async()=>({...validDecision,model:'nvidia/nemotron-3.5-super-vl:free'})});
  assert.equal((await vision.routes.plan(request(visual))).status,200);
  const review=fixture({decide:async()=>({...validDecision,review:{verdict:'pass',issues:[]}})});
  const response=await review.routes.plan(request({...input,mode:'review',previousPlan:plan,preview}));
  assert.equal(response.status,200);
  assert.equal((await response.json()).review.verdict,'pass');
  assert.deepEqual(calls.keys,[]);
});
test('missing personal key and upstream error never leak key/provider response',async()=>{
  let decision=0;
  const noKey=fixture({key:async()=>undefined,decide:async()=>{decision++;return validDecision;}});
  assert.equal((await noKey.routes.plan(request(input))).status,400);
  assert.equal(decision,0);
  for(const code of [401,403,429,502,503,504]){
    const failed=fixture({decide:async()=>{throw new EditDecisionError(code,'provider echoed private credential '+key);}});
    const response=await failed.routes.plan(request(input));
    assert.equal(response.status,code);
    assert.equal((await response.text()).includes(key),false);
  }
});
test('reject malicious model output (reference source, unexpected commands, paid model, bounds)',async()=>{
  for(const malicious of [
    {model:FREE_TEXT_MODEL,plan:{...plan,sourceId:reference.id}},
    {model:FREE_TEXT_MODEL,plan:{...plan,segments:[{...plan.segments[0],command:'ffmpeg -f concat'}]}},
    {model:'vendor/model:paid',plan},
    {model:FREE_TEXT_MODEL,plan:{...plan,segments:[{...plan.segments[0],endMs:10001}]}}
  ]){
    const failed=fixture({decide:async()=>malicious as EditDecision});
    const response=await failed.routes.plan(request(input));
    assert.equal(response.status,502);
    assert.equal((await response.text()).includes('ffmpeg'),false);
  }
});
test('real Next route POST exports enforce origin in production dependencies',async()=>{
  // Cross-site short-circuit: no live auth or provider calls.
  for(const action of [realSession,realPlan]){
    const response=await action(request({}, {'sec-fetch-site':'cross-site'}));
    assert.ok([401,403].includes(response.status));
    assert.equal(response.headers.get('cache-control'),'private, no-store');
  }
});
test('actual local HTTP requests through fixture-injected handlers',async()=>{
  const {routes}=fixture();
  const server=createServer(async(req,res)=>{
    const parts:Buffer[]=[];
    for await (const p of req)parts.push(Buffer.from(p));
    const action=req.url?.endsWith('session')?'session':'plan';
    const r=await routes[action](new Request(ui+req.url,{method:'POST',headers:req.headers as Record<string,string>,body:Buffer.concat(parts).toString()}));
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text());
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const url='http://127.0.0.1:'+address.port+'/api/video/edit/';
    const headers={'origin':ui,'content-type':'application/json'};
    const s=await fetch(url+'session',{method:'POST',headers,body:'{}'});
    assert.equal(s.status,200);
    const p=await fetch(url+'plan',{method:'POST',headers,body:JSON.stringify(input)});
    assert.equal(p.status,200);assert.deepEqual(await p.json(),validDecision);
    const forbidden=await fetch(url+'plan',{method:'POST',headers:{...headers,origin:'https://evil.example.test'},body:JSON.stringify(input)});
    assert.equal(forbidden.status,403);
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
