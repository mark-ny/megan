import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createVideoEditHandlers} from '../src/lib/video-edit/routes';
import {WORKER_PROFILES, type WorkerId} from '../src/lib/video-edit/profiles';
import {createEditDecision,FREE_TEXT_MODEL,type EditPlan,type AssetObservation} from '../src/lib/video-edit/plan';
const origin='https://megan.example.test';
const railUrl='https://rail.example.test',renderUrl='https://render.example.test',legacyUrl='https://legacy.example.test';
const railSecret='r'.repeat(48),renderSecret='s'.repeat(48),legacySecret='l'.repeat(48);
const key='sk-or-v1-'+'a'.repeat(40);
const auth={id:'account-a',email:'a@example.test'};
const env={NODE_ENV:'production' as const,MEGAN_VIDEO_EDIT_RAILWAY_URL:railUrl,MEGAN_VIDEO_EDIT_RAILWAY_SECRET:railSecret,MEGAN_VIDEO_EDIT_RENDER_URL:renderUrl,MEGAN_VIDEO_EDIT_RENDER_SECRET:renderSecret};
const now=1_800_000_000_000;
const declare=[{role:'source',bytes:10000,durationMs:4000,width:640,height:360,fps:24},{role:'reference',bytes:10000,durationMs:4000,width:640,height:360,fps:24}];
const source:AssetObservation={role:'source',id:'a'.repeat(32),durationMs:4000,width:640,height:360,fps:24,hasAudio:true,shotsMs:[0,1000],beatsMs:[300]};
const ref:AssetObservation={...source,id:'b'.repeat(32),role:'reference'};
const plan:EditPlan={version:1,sourceId:source.id,aspect:'9:16',segments:[{startMs:0,endMs:1000,speed:1,grade:'neutral',transition:'cut'}],rationale:'Short hook'};
const input={mode:'plan',brief:'Short hook',aspect:'9:16',assets:[source,ref],providerConsent:true};
function request(body:unknown,headers:Record<string,string>={}){
  return new Request(origin+'/api/video/edit/test',{method:'POST',headers:{Origin:origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
}
function capabilities(id:WorkerId){
  const {ttlSeconds,...limits}=WORKER_PROFILES[id].limits;
  return {limits:{...limits,profile:WORKER_PROFILES[id].profile,retentionSeconds:ttlSeconds,maxGlobalJobs:1,ephemeral:id==='render'}};
}
function fixture(overrides:Parameters<typeof createVideoEditHandlers>[0]={}){
  const calls={workers:[] as {url:string,token:string}[],keys:[] as string[],profiles:[] as unknown[]};
  const routes=createVideoEditHandlers({account:async()=>auth,privateWorkspace:()=>false,env,now:()=>now,key:async id=>{calls.keys.push(id);return key;},
    workerFetch:async(url,init)=>{assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');const h=init?.headers as Record<string,string>;
      assert.equal(h.Origin,origin);calls.workers.push({url:String(url),token:h.Authorization.slice(7)});return Response.json(capabilities(String(url).startsWith(railUrl)?'railway':'render'));},
    decide:async(v,k,o)=>{assert.equal(k,key);assert.ok(!JSON.stringify(v).includes('workerToken'));calls.profiles.push(o?.profile);return {plan,model:FREE_TEXT_MODEL};},...overrides});
  return {routes,calls};
}
async function session(routes:ReturnType<typeof createVideoEditHandlers>,body:unknown,status=200){
  const r=await routes.session(request(body));assert.equal(r.status,status,await r.clone().text());return r.json();
}
test('authenticated discovery exposes config-only limits, neither URLs nor keys, no worker wake',async()=>{
  const f=fixture();
  const r=await f.routes.capabilities(request({accountId:auth.id}));
  assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');
  const x=await r.json();assert.equal(x.configured,true);
  assert.deepEqual(x.workers.map((w:any)=>[w.workerId,w.available,w.quality]),[['legacy',false,'standard'],['railway',true,'standard'],['render',true,'quick']]);
  assert.equal(x.workers[1].limits.maxResolution,720);assert.equal(x.workers[2].limits.maxResolution,360);
  assert.doesNotMatch(JSON.stringify(x),/rail\.example|render\.example|token|secret/);
  assert.deepEqual(f.calls.workers,[]);
  assert.equal((await fixture({account:async()=>null}).routes.capabilities(request({}))).status,401);
  assert.equal((await f.routes.capabilities(request({},{Origin:'https://evil.example'}))).status,403);
  assert.equal((await f.routes.capabilities(request({accountId:'other'}))).status,401);
});
test('standard chooses only Railway or legacy; quick uses only explicitly selected Render fitting declarations',async()=>{
  const f=fixture();
  const standard=await session(f.routes,{quality:'standard',assets:declare});
  assert.equal(standard.workerId,'railway');assert.equal(standard.workerUrl,railUrl);assert.equal(standard.limits.maxResolution,720);
  const quick=await session(f.routes,{quality:'quick',assets:declare});
  assert.equal(quick.workerId,'render');assert.equal(quick.workerUrl,renderUrl);assert.equal(quick.limits.maxResolution,360);
  assert.deepEqual(f.calls.workers.map(x=>x.url),[railUrl+'/v1/capabilities',renderUrl+'/v1/capabilities']);
  assert.equal(standard.token,f.calls.workers[0].token);assert.equal(quick.token,f.calls.workers[1].token);
  const [payload,sig]=standard.token.split('.');
  assert.equal(sig,createHmac('sha256',railSecret).update(payload).digest('base64url'));
  assert.notEqual(sig,createHmac('sha256',renderSecret).update(payload).digest('base64url'));
  const a=JSON.parse(Buffer.from(payload,'base64url').toString());
  const b=JSON.parse(Buffer.from(quick.token.split('.')[0],'base64url').toString());
  assert.notEqual(a.sub,b.sub);
  await session(f.routes,{quality:'quick'},400);
  await session(f.routes,{workerId:'render',assets:declare},400);
  await session(f.routes,{quality:'standard',workerId:'render',assets:declare},400);
  await session(fixture({env:{NODE_ENV:'production',MEGAN_VIDEO_EDIT_RENDER_URL:renderUrl,MEGAN_VIDEO_EDIT_RENDER_SECRET:renderSecret}}).routes,{quality:'standard'},503);
  const legacyOnly=fixture({env:{NODE_ENV:'production',MEGAN_VIDEO_EDIT_WORKER_URL:legacyUrl,MEGAN_VIDEO_EDIT_WORKER_SECRET:legacySecret}});
  assert.equal((await session(legacyOnly.routes,{quality:'standard'})).workerId,'legacy');
  await session(legacyOnly.routes,{quality:'quick',assets:declare},503);
});
test('untrusted declared media bounds and explicit pin failures fail before contacting any worker',async()=>{
  const f=fixture();
  for(const patch of [{bytes:4194305},{durationMs:8001},{width:641},{height:640},{fps:25},{width:63},{width:640,height:64}]){
    await session(f.routes,{workerId:'render',quality:'quick',assets:[{...declare[0],...patch},declare[1]]},400);
  }
  await session(f.routes,{quality:'quick',assets:[...declare,{...declare[1]}]},400);
  await session(f.routes,{quality:'standard',assets:[{...declare[0],bytes:12582913},declare[1]]},400);
  await session(f.routes,{quality:'standard',assets:[{...declare[0],width:1280,height:1280},declare[1]]},400);
  await session(f.routes,{quality:'standard',assets:[{...declare[0],path:'/etc/passwd'},declare[1]]},400);
  await session(f.routes,{workerId:'other',workerUrl:'https://evil.example'},400);
  await session(f.routes,{workerId:'legacy',quality:'standard'},503);
  assert.deepEqual(f.calls.workers,[]);
});
test('duplicate host/secret aliases and malformed origins unavailable, mismatched actual profile fails closed',async()=>{
  for(const configured of [{...env,MEGAN_VIDEO_EDIT_RENDER_SECRET:railSecret},{...env,MEGAN_VIDEO_EDIT_RENDER_URL:railUrl}]){
    const f=fixture({env:configured});
    const r=await f.routes.capabilities(request({}));const x=await r.json();assert.equal(x.configured,false);
    await session(f.routes,{quality:'standard'},503);assert.deepEqual(f.calls.workers,[]);
  }
  const invalid=fixture({env:{...env,MEGAN_VIDEO_EDIT_RAILWAY_URL:'https://rail.example.test/a'}});
  await session(invalid.routes,{quality:'standard'},503);
  for(const bad of [new Response('',{status:429}),Response.json(capabilities('render')),Response.json({limits:{...capabilities('railway').limits,maxOutputMs:30000}})]){
    const f=fixture({workerFetch:async()=>bad});await session(f.routes,{quality:'standard'},503);
  }
});
test('renewal pin and planning credential bind worker, origin, owner and expiry',async()=>{
  const f=fixture();
  const r=await session(f.routes,{quality:'standard',assets:declare});
  const q=await session(f.routes,{quality:'quick',assets:declare});
  assert.equal((await session(f.routes,{quality:'quick',workerId:'render',workerToken:q.token})).workerId,'render');
  await session(f.routes,{quality:'quick',workerId:'render',workerToken:r.token},401);
  await session(f.routes,{quality:'standard',workerToken:r.token},400);
  const p=await f.routes.plan(request({...input,workerId:'railway',workerToken:r.token}));assert.equal(p.status,200,await p.clone().text());
  assert.equal((f.calls.profiles[0] as any).workerId,'railway');
  const calls=f.calls.keys.length;
  for(const b of [{...input,workerId:'render',workerToken:r.token},{...input,workerId:'railway'},{...input,workerToken:r.token},{...input,workerId:'railway',workerToken:r.token+'x'}]){
    assert.notEqual((await f.routes.plan(request(b))).status,200);
  }
  assert.equal(f.calls.keys.length,calls);
  const otherAccount=fixture({account:async()=>({...auth,id:'account-b'})});
  assert.equal((await otherAccount.routes.plan(request({...input,workerId:'railway',workerToken:r.token}))).status,401);
  const expired=fixture({now:()=>now+901000});
  assert.equal((await expired.routes.plan(request({...input,workerId:'railway',workerToken:r.token}))).status,401);
  assert.equal((await session(expired.routes,{quality:'standard',workerId:'railway',workerToken:r.token})).workerId,'railway');
});
test('profile limits checked on observations, previous plan and returned revised plans',async()=>{
  const f=fixture();
  const q=await session(f.routes,{quality:'quick',assets:declare});
  const body={...input,workerId:'render',workerToken:q.token};
  const preview={...source,id:'c'.repeat(32),role:'preview',width:360,height:640,durationMs:1000};
  for(const invalid of [
    {...body,assets:[{...source,fps:30},ref]},
    {...body,assets:[{...source,width:1280},ref]},
    {...body,assets:[source,ref,{...ref,id:'d'.repeat(32)}]},
    {...body,mode:'review',previousPlan:{...plan,segments:Array(4).fill(plan.segments[0])},preview},
    {...body,mode:'review',previousPlan:plan,preview:{...preview,durationMs:8000}}
  ])assert.equal((await f.routes.plan(request(invalid))).status,400);
  assert.deepEqual(f.calls.keys,[]);
  const malicious=fixture({decide:async()=>({model:FREE_TEXT_MODEL,plan:{...plan,segments:Array(4).fill(plan.segments[0])}})});
  assert.equal((await malicious.routes.plan(request(body))).status,502);
  const tooLong=fixture({decide:async()=>({model:FREE_TEXT_MODEL,plan:{...plan,segments:[{...plan.segments[0],endMs:4000,speed:.5}]}})});
  assert.equal((await tooLong.routes.plan(request(body))).status,502);
});
test('actual provider adapter receives server-selected profile constraints, no worker identity/token or paid fallback',async()=>{
  let checked=false;
  const f=fixture({decide:(v,k,o)=>createEditDecision(v,k,{...o,fetcher:async(url,init)=>{
    if(String(url).endsWith('/models'))return Response.json({data:[{id:FREE_TEXT_MODEL,pricing:{prompt:'0',completion:'0'},architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:['response_format','structured_outputs','tools']}]});
    const body=JSON.parse(String(init?.body));const metadata=JSON.parse(body.messages[1].content);
    assert.deepEqual(metadata.workerLimits,{maxSegments:3,maxOutputMs:6000,maxResolution:360});
    assert.doesNotMatch(String(init?.body),/workerToken|account-a|render\.example/);assert.equal(body.provider.allow_fallbacks,false);checked=true;
    return Response.json({model:FREE_TEXT_MODEL,choices:[{finish_reason:'stop',message:{content:JSON.stringify({plan})}}]});
  }})});
  const q=await session(f.routes,{quality:'quick',assets:declare});
  assert.equal((await f.routes.plan(request({...input,workerId:'render',workerToken:q.token}))).status,200);assert.equal(checked,true);
});
test('actual local HTTP routing proof with provider/account and profile endpoint mocked',async()=>{
  const f=fixture();
  const server=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
    const action=req.url?.endsWith('capabilities')?'capabilities':req.url?.endsWith('session')?'session':'plan';
    const r=await f.routes[action](new Request(origin+req.url,{method:'POST',headers:req.headers as Record<string,string>,body:Buffer.concat(chunks).toString()}));
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text());
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');
    const post=async(endpoint:string,body:unknown)=>fetch('http://127.0.0.1:'+addr.port+'/api/video/edit/'+endpoint,{method:'POST',headers:{Origin:origin,'content-type':'application/json'},body:JSON.stringify(body)});
    const caps=await post('capabilities',{});assert.equal(caps.status,200);
    const s=await post('session',{quality:'standard',assets:declare});assert.equal(s.status,200);const x=await s.json();
    assert.equal(x.workerId,'railway');
    const result=await post('plan',{...input,workerId:x.workerId,workerToken:x.token});assert.equal(result.status,200);
    const denied=await post('plan',{...input,workerId:'render',workerToken:x.token});assert.equal(denied.status,401);
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('same pinned receipt supports retry after all models return 503; successful route can return rotated verified free model',async()=>{
 const fallback='prime-intellect/intellect-4:free';
 const requested:string[]=[];
 let available=false;
 const catalog=(id:string)=>({id,pricing:{prompt:'0',completion:'0'},architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:['response_format','structured_outputs','tools']});
 const f=fixture({decide:(v,k,o)=>createEditDecision(v,k,{...o,fetcher:async(url,init)=>{
    if(String(url).endsWith('/models'))return Response.json({data:[catalog(FREE_TEXT_MODEL),catalog(fallback)]});
    const body=JSON.parse(String(init?.body));
    requested.push(body.model);
    assert.deepEqual(JSON.parse(body.messages[1].content).assets,[source,ref]);
    assert.doesNotMatch(String(init?.body),/workerToken|account-a/);
    if(body.model===FREE_TEXT_MODEL)return new Response('',{status:429});
    if(!available)return new Response('',{status:503});
    return Response.json({model:fallback,choices:[{finish_reason:'stop',message:{content:JSON.stringify({plan})}}]});
 }})});
 const receipt=await session(f.routes,{quality:'standard',assets:declare});
 const body={...input,workerId:receipt.workerId,workerToken:receipt.token};
 const unavailable=await f.routes.plan(request(body));
 assert.equal(unavailable.status,503);
 assert.match((await unavailable.json()).error,/Retry without reuploading/);
 available=true;
 const retried=await f.routes.plan(request(body));
 assert.equal(retried.status,200);assert.deepEqual(await retried.json(),{plan,model:fallback});
 assert.deepEqual(requested,[FREE_TEXT_MODEL,fallback,FREE_TEXT_MODEL,fallback]);
 assert.deepEqual(f.calls.workers.map(x=>x.url),[railUrl+'/v1/capabilities']);
});
