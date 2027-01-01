import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {workerFeatures,v1Features,type EditFeatures} from '../src/lib/video-edit/features';
import {WORKER_PROFILES,type WorkerId} from '../src/lib/video-edit/profiles';
import {createEditDecision,validateEditDecisionInput,validateEditPlan,validateEditDecision,FREE_TEXT_MODEL,FREE_VISION_MODEL,type EditPlanV2,type AssetObservation} from '../src/lib/video-edit/plan';
import {createVideoEditHandlers} from '../src/lib/video-edit/routes';
const railway=WORKER_PROFILES.railway,render=WORKER_PROFILES.render;
const railV2:EditFeatures={editPlanVersions:[1,2],captions:true,speedRamps:true,beatHints:true};
const quickV2:EditFeatures={...railV2,speedRamps:false};
const source:AssetObservation={id:'a'.repeat(32),role:'source',durationMs:8000,width:640,height:360,fps:24,hasAudio:true,shotsMs:[0,1300,3000],beatsMs:[230,400,1280]};
const reference:AssetObservation={...source,id:'b'.repeat(32),role:'reference'};
const preview:AssetObservation={...source,id:'c'.repeat(32),role:'preview',durationMs:2000,width:360,height:640,fps:24,shotsMs:[0,1300]};
const plan:EditPlanV2={version:2,sourceId:source.id,aspect:'9:16',segments:[{startMs:0,endMs:1201,speed:1,grade:'warm',transition:'cut',speedRamp:[0.75,1,1.5]},{startMs:3000,endMs:3900,speed:1,grade:'cool',transition:'fade'}],rationale:'Open on source cue near 230ms; use reference cut density without copying footage. Metadata only.',captions:[{startMs:100,endMs:900,text:'Make the moment count.',style:'clean'},{startMs:1100,endMs:1800,text:'Motion that matters',style:'kinetic'}]};
const noRamp:EditPlanV2={...plan,segments:plan.segments.map(({speedRamp,...s})=>s)};
const input={planVersion:2,mode:'plan',brief:'A short original motion edit',aspect:'9:16',assets:[source,reference],providerConsent:true};
const v1Plan={version:1,sourceId:source.id,aspect:'9:16',segments:noRamp.segments,rationale:plan.rationale};
function rejectPlan(bad:unknown,profile=railway,features=railV2){assert.throws(()=>validateEditPlan(bad,source,'9:16',profile,2,features),{status:400});}
test('optional feature handshake is strict and conservative for absent/invalid/old workers',()=>{
  assert.deepEqual(workerFeatures(undefined,railway),v1Features());
  assert.deepEqual(workerFeatures(v1Features(),railway),v1Features());
  assert.deepEqual(workerFeatures(railV2,railway),railV2);
  assert.deepEqual(workerFeatures(quickV2,render),quickV2);
  for(const invalid of [
    {...railV2,unknown:true},{...railV2,captions:false},{...railV2,beatHints:false},
    {...railV2,speedRamps:'true'},{...railV2,editPlanVersions:[2]},{...railV2,editPlanVersions:[1,2,3]}
  ])assert.deepEqual(workerFeatures(invalid,railway),v1Features());
  assert.deepEqual(workerFeatures(railV2,render),v1Features());
  assert.deepEqual(workerFeatures(railV2,WORKER_PROFILES.legacy),v1Features());
});
test('valid v2 exact integer and frame-bound ramps/captions, quick captions-only, v1 strict',()=>{
  assert.deepEqual(validateEditPlan(plan,source,'9:16',railway,2,railV2),plan);
  assert.deepEqual(validateEditPlan(noRamp,source,'9:16',render,2,quickV2),noRamp);
  rejectPlan(plan,render,quickV2);
  rejectPlan(plan,railway,quickV2);
  assert.throws(()=>validateEditPlan(plan,source,'9:16'),{status:400});
  assert.throws(()=>validateEditPlan(v1Plan,source,'9:16',railway,2,railV2),{status:400});
  const segment={...noRamp.segments[0],startMs:0,endMs:1201,speed:1.5 as const};
  const exact={...noRamp,segments:[segment],captions:[{startMs:0,endMs:791,text:'Café!',style:'clean'}]}; // 19 rounded frames => 791ms floor vs nominal 800ms.
  assert.doesNotThrow(()=>validateEditPlan(exact,source,'9:16',railway,2,railV2));
  rejectPlan({...exact,captions:[{...exact.captions[0],endMs:792}]});
  // A nominal duration just below 6s can exceed profile after rounding each segment to whole 24fps frames.
  const roundingOver={...noRamp,captions:[],segments:Array.from({length:3},()=>({...noRamp.segments[0],startMs:0,endMs:2000,speed:1 as const}))};
  assert.doesNotThrow(()=>validateEditPlan(roundingOver,source,'9:16',render,2,quickV2)); // exact 144 frames.
  rejectPlan({...roundingOver,segments:[2021,2021,1958].map(endMs=>({...roundingOver.segments[0],endMs}))},render,quickV2); // nominal 6000ms but 145 frames.
});
test('strict ramps, captions, limits, Unicode and no-audio validation prevent injection and unsafe plans',()=>{
  const ramp=(speedRamp:unknown,endMs=1600)=>({...plan,segments:[{...plan.segments[0],endMs,speedRamp}]});
  for(const invalid of [
    ramp([1,1]),ramp([1,1,1]),ramp([0.5,2,1]),ramp([0.5,1,3]),ramp([0.5,1,2],899),
    ramp([0.5,0.75,1,1.25,1.5]),ramp([0.5,0.5,0.75],8000),
    {...plan,segments:[plan.segments[0],{...plan.segments[0],startMs:3000,endMs:4600}]},
    {...plan,sourceId:reference.id},{...plan,aspect:'1:1'},{...plan,command:'ffmpeg'},
    {...plan,captions:undefined},
    {...plan,captions:Array(4).fill(plan.captions[0])},
    {...plan,captions:[plan.captions[1],plan.captions[0]]},
    {...plan,captions:[{...plan.captions[0],endMs:499}]},
    {...plan,captions:[{...plan.captions[0],startMs:600,endMs:999}]},
    {...plan,captions:[{...plan.captions[0],endMs:4000}]},
    ...['','   ','line\n','bad\r','bad\t','../path','%{pict_type}','<b>','https://x','a_b','😀','a'.repeat(37), "x\u0000"].map(text=>({...plan,captions:[{...plan.captions[0],text}]})),
    {...plan,captions:[{...plan.captions[0],style:'arbitrary'}]},
    {...plan,captions:[{...plan.captions[0],filter:'drawtext'}]}
  ])rejectPlan(invalid);
  rejectPlan({...noRamp,captions:[{...plan.captions[0],startMs:0,endMs:400},{...plan.captions[0],startMs:400,endMs:800},{...plan.captions[0],startMs:800,endMs:1200}]},render,quickV2);
  assert.doesNotThrow(()=>validateEditPlan({...plan,captions:[{...plan.captions[0],text:"L'été, 你好: 27!"}]},source,'9:16',railway,2,railV2));
  assert.throws(()=>validateEditDecisionInput({...input,assets:[{...source,hasAudio:false},reference]},railway,railV2),{status:400});
  assert.throws(()=>validateEditDecisionInput({...input,features:railV2},railway,railV2),{status:400});
  assert.throws(()=>validateEditDecisionInput(input,railway,v1Features()),{status:400});
});
test('reviews pass full exact v2 plan; caption-only/ramp revision must change actual edit',()=>{
  const verified=validateEditDecisionInput({...input,mode:'review',preview,previousPlan:plan},railway,railV2);
  const result={model:FREE_TEXT_MODEL,plan,review:{verdict:'pass',issues:[]}};
  assert.deepEqual(validateEditDecision(result,verified,railway,railV2),result);
  const changed={...plan,captions:[{...plan.captions[0],text:'Make the cut'}]};
  assert.throws(()=>validateEditDecision({...result,plan:changed},verified,railway,railV2),{status:400});
  assert.equal(validateEditDecision({...result,plan:changed,review:{verdict:'revise',issues:['Shorten caption.']}},verified,railway,railV2).review?.verdict,'revise');
  assert.throws(()=>validateEditDecision({...result,plan:{...plan,rationale:'New words only'},review:{verdict:'revise',issues:['Noise.']}},verified,railway,railV2),{status:400});
  const newRamp={...plan,segments:[{...plan.segments[0],speedRamp:[1,1.25,1.5]},plan.segments[1]],captions:[plan.captions[0]]};
  assert.throws(()=>validateEditDecision({...result,plan:newRamp},verified,railway,railV2),{status:400});
  assert.equal(validateEditDecision({...result,plan:newRamp,review:{verdict:'revise',issues:['Tighten ramp.']}},verified,railway,railV2).review?.verdict,'revise');
});
const origin='https://megan.example.test',railUrl='https://rail.example.test',renderUrl='https://quick.example.test';
const auth={id:'fake-account',email:'fake@example.test'},key='sk-or-v1-'+'k'.repeat(40);
const now=1_800_000_000_000;
const env={NODE_ENV:'production' as const,MEGAN_VIDEO_EDIT_RAILWAY_URL:railUrl,MEGAN_VIDEO_EDIT_RAILWAY_SECRET:'r'.repeat(48),MEGAN_VIDEO_EDIT_RENDER_URL:renderUrl,MEGAN_VIDEO_EDIT_RENDER_SECRET:'s'.repeat(48)};
const declarations=[{role:'source',bytes:1000,durationMs:8000,width:640,height:360,fps:24},{role:'reference',bytes:1000,durationMs:8000,width:640,height:360,fps:24}];
function capability(id:'railway'|'render',feature:unknown){
  const {ttlSeconds,...limits}=WORKER_PROFILES[id].limits;
  return {limits:{...limits,profile:WORKER_PROFILES[id].profile,retentionSeconds:ttlSeconds,maxGlobalJobs:1,ephemeral:id==='render'},...(feature===undefined?{}:{features:feature})};
}
function fixture(options:{initial?:unknown;after?:unknown;render?:unknown;decision?:unknown;clock?:number;account?:typeof auth}={}){
  const calls={worker:[] as string[],vault:0,model:0,features:[] as unknown[]};
  let railwayProbes=0;
  const routes=createVideoEditHandlers({account:async()=>options.account??auth,privateWorkspace:()=>false,env,now:()=>options.clock??now,key:async()=>{calls.vault++;return key;},
    workerFetch:async(url,init)=>{assert.equal(init?.redirect,'error');calls.worker.push(String(url));const rail=String(url).startsWith(railUrl);const features=rail?(++railwayProbes===1?options.initial:('after'in options?options.after:options.initial)):options.render;return Response.json(capability(rail?'railway':'render',features));},
    decide:async(v,k,o)=>{assert.equal(k,key);calls.model++;calls.features.push(o?.features);return (options.decision??{plan:(v as {planVersion?:number}).planVersion===2?plan:v1Plan,model:FREE_TEXT_MODEL}) as any;}});
  return {routes,calls};
}
function req(body:unknown,requestOrigin=origin){
  return new Request(origin+'/api/video/edit/test',{method:'POST',headers:{Origin:requestOrigin,'content-type':'application/json'},body:JSON.stringify(body)});
}
async function start(f:ReturnType<typeof fixture>,worker:WorkerId='railway'){
  const r=await f.routes.session(req({workerId:worker,quality:worker==='render'?'quick':'standard',assets:declarations}));
  assert.equal(r.status,200,await r.clone().text());return r.json();
}
test('old worker session remains v1; explicit v2 live capability recheck rejects downgrade before vault/provider',async()=>{
  const old=fixture();const s=await start(old);
  assert.deepEqual(s.features,v1Features());
  assert.equal((await old.routes.plan(req({...input,planVersion:1,workerId:'railway',workerToken:s.token}))).status,200);
  assert.equal(old.calls.worker.length,1); // v1 no new ping
  assert.equal((await old.routes.plan(req({...input,workerId:'railway',workerToken:s.token}))).status,409);
  assert.equal(old.calls.vault,1);
  const downgraded=fixture({initial:railV2,after:undefined});const sd=await start(downgraded);
  assert.deepEqual(sd.features,railV2);
  assert.equal((await downgraded.routes.plan(req({...input,workerId:'railway',workerToken:sd.token}))).status,409);
  assert.equal(downgraded.calls.model,0);assert.equal(downgraded.calls.vault,0);
  const malformed=fixture({initial:railV2,after:{...railV2,unexpected:true}});const sm=await start(malformed);
  assert.equal((await malformed.routes.plan(req({...input,workerId:'railway',workerToken:sm.token}))).status,409);
  assert.equal(malformed.calls.model,0);
});
test('named v2 authorization stays pinned; no raw client features; server validates model result',async()=>{
  const f=fixture({initial:railV2,render:quickV2});const r=await start(f),q=await start(f,'render');
  const b={...input,workerId:'railway',workerToken:r.token};
  const result=await f.routes.plan(req(b));assert.equal(result.status,200,await result.clone().text());assert.deepEqual((await result.json()).plan,plan);
  assert.deepEqual(f.calls.features,[railV2]);
  const before=f.calls.worker.length;
  assert.equal((await f.routes.plan(req({...b,workerToken:q.token}))).status,401);
  assert.equal((await f.routes.plan(req({...b,workerId:'render'}))).status,401);
  assert.equal((await f.routes.plan(req({...b,features:railV2}))).status,400);
  assert.equal((await f.routes.plan(req(b,'https://evil.example.test'))).status,403);
  assert.equal(f.calls.worker.length,before);
  const malicious=fixture({initial:railV2,decision:{model:FREE_TEXT_MODEL,plan:{...plan,captions:[{...plan.captions[0],text:'%{eif:1}'}]}}});const m=await start(malicious);
  assert.equal((await malicious.routes.plan(req({...b,workerToken:m.token}))).status,502);
  const quick=fixture({render:quickV2,decision:{model:FREE_TEXT_MODEL,plan}});const sq=await start(quick,'render');
  assert.equal((await quick.routes.plan(req({...input,workerId:'render',workerToken:sq.token}))).status,502);
});
test('real free-model adapter structured schema roundtrip for v2 plan and visual review; no credentials or invented beat/transcript assertions in request',async()=>{
  let calls=0;
  const makeMock=(answer:unknown,vision:boolean,profile=railway,features=railV2)=>async(url:RequestInfo|URL,init?:RequestInit)=>{
    const model=vision?FREE_VISION_MODEL:FREE_TEXT_MODEL;
    if(String(url).endsWith('/models'))return Response.json({data:[{id:model,pricing:{prompt:'0',completion:'0'},architecture:{input_modalities:vision?['text','image']:['text'],output_modalities:['text']},supported_parameters:['response_format','structured_outputs','tools']}]});
    calls++;
    assert.equal(String(url),'https://openrouter.ai/api/v1/chat/completions');
    const body=JSON.parse(String(init?.body));const metadata=JSON.parse(vision?body.messages[1].content[0].text:body.messages[1].content);
    assert.equal(metadata.planVersion,2);assert.equal(metadata.professionalLimits.maxRamps,features.speedRamps?1:0);assert.equal(metadata.professionalLimits.maxCaptions,profile.workerId==='render'?2:3);
    assert.equal(body.provider.allow_fallbacks,false);assert.deepEqual(body.provider.max_price,{prompt:0,completion:0,image:0,request:0});
    const schema=body.response_format.json_schema.schema.properties.plan;
    assert.deepEqual(schema.properties.version.enum,[2]);assert.ok(schema.required.includes('captions'));
    assert.equal(JSON.stringify(schema).includes('speedRamp'),features.speedRamps);
    assert.match(body.messages[0].content,/NOT transcription/);assert.match(body.messages[0].content,/not a proven beat grid/);
    assert.doesNotMatch(String(init?.body),/fake-account|workerToken|sk-or-v1/);
    return Response.json({model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]});
  };
  assert.deepEqual(await createEditDecision({...input,accountId:auth.id},key,{profile:railway,features:railV2,fetcher:makeMock({plan},false)}),{plan,model:FREE_TEXT_MODEL});
  const revised={...plan,captions:[{...plan.captions[0],text:'One focused hook.'}]};
  const reviewInput={...input,mode:'review',preview,previousPlan:plan,visualConsent:true,frames:[{id:preview.id,dataUrl:'data:image/jpeg;base64,/9j/2Q=='}]};
  assert.deepEqual(await createEditDecision(reviewInput,key,{profile:railway,features:railV2,fetcher:makeMock({plan:revised,review:{verdict:'revise',issues:['Simplify suggested caption.']}},true)}),{plan:revised,model:FREE_VISION_MODEL,review:{verdict:'revise',issues:['Simplify suggested caption.']}});
  assert.deepEqual(await createEditDecision({...input},key,{profile:render,features:quickV2,fetcher:makeMock({plan:noRamp},false,render,quickV2)}),{plan:noRamp,model:FREE_TEXT_MODEL});
  assert.equal(calls,3);
});
test('actual local HTTP session+v2 plan handlers with mocked capability/provider',async()=>{
  const f=fixture({initial:railV2});
  const server=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
    const action=req.url?.endsWith('session')?'session':'plan';
    const r=await f.routes[action](new Request(origin+req.url,{method:'POST',headers:req.headers as Record<string,string>,body:Buffer.concat(chunks).toString()}));
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text());
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');
    const post=(end:string,body:unknown)=>fetch('http://127.0.0.1:'+addr.port+'/api/video/edit/'+end,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const s=await post('session',{workerId:'railway',quality:'standard',assets:declarations});assert.equal(s.status,200);const session=await s.json();
    const p=await post('plan',{...input,workerId:'railway',workerToken:session.token});assert.equal(p.status,200);assert.deepEqual((await p.json()).plan,plan);
    const bad=await post('plan',{...input,workerId:'render',workerToken:session.token});assert.equal(bad.status,401);
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
