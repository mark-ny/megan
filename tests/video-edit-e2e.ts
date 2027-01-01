import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomBytes} from 'node:crypto';
import {createVideoEditHandlers} from '../src/lib/video-edit/routes';
import {createEditDecision,FREE_TEXT_MODEL,FREE_VISION_MODEL,type AssetObservation,type EditPlan} from '../src/lib/video-edit/plan';

// Run from the repository with: node --import tsx tests/video-edit-e2e.ts
const proofOverride=process.env.MEGAN_VIDEO_EDIT_PROOF_DIR;
const proof=proofOverride?resolve(proofOverride):mkdtempSync(join(tmpdir(),'megan-video-edit-proof-'));
mkdirSync(proof,{recursive:true,mode:0o700});
const worker=resolve(__dirname,'..','worker','video-edit','server.py');
const work=mkdtempSync(join(tmpdir(),'megan-video-edit-fixture-'));
let origin='',workerUrl='';
const previousPublicOrigin=process.env.MEGAN_PUBLIC_ORIGIN;
const secret=randomBytes(32).toString('hex');
const key='sk-or-v1-'+'a'.repeat(40);
const first={id:'test-account-a',email:'account-a@example.invalid'};
const other={id:'test-account-b',email:'account-b@example.invalid'};
const history:unknown[]=[];
const evidence:Record<string,unknown>={};
let providerCalls=0,reviewCalls=0;
const fetcher:typeof fetch=async(url,init)=>{
  assert.ok(['https://openrouter.ai/api/v1/models','https://openrouter.ai/api/v1/chat/completions'].includes(String(url)));
  const catalog=(id:string)=>({id,pricing:{prompt:'0',completion:'0'},architecture:{input_modalities:id===FREE_VISION_MODEL?['text','image']:['text'],output_modalities:['text']},supported_parameters:['response_format','structured_outputs','tools']});
  if(String(url).endsWith('/models')){
    assert.equal(init?.headers,undefined);
    return Response.json({data:[catalog(FREE_TEXT_MODEL),catalog(FREE_VISION_MODEL)]});
  }
  providerCalls++;
  assert.equal((init?.headers as Record<string,string>).Authorization,'Bearer '+key);
  const payload=JSON.parse(String(init?.body));
  assert.equal(payload.provider.allow_fallbacks,false);
  assert.deepEqual(payload.provider.max_price,{prompt:0,completion:0,image:0,request:0});
  assert.doesNotMatch(String(init?.body),/test-account|account-[ab]@|sk-or-v1/);
  const content=payload.messages[1].content;
  const metadata=JSON.parse(typeof content==='string'?content:content[0].text);
  const source=metadata.assets.find((x:AssetObservation)=>x.role==='source');
  assert.equal(metadata.assets.length,2);
  const initial:EditPlan={version:1,sourceId:source.id,aspect:'9:16',segments:[
    {startMs:0,endMs:1600,speed:1.25,grade:'neutral',transition:'cut'},
    {startMs:2000,endMs:3400,speed:1,grade:'warm',transition:'fade'}
  ],rationale:'Synthetic fixture: two source shots with a tightened opening.'};
  let answer:unknown;
  if(metadata.mode==='plan'){
    assert.equal(payload.model,FREE_TEXT_MODEL);
    assert.equal(typeof content,'string');
    answer={plan:initial};
  }else{
    reviewCalls++;
    assert.equal(payload.model,FREE_VISION_MODEL);
    assert.equal(content.length,3);
    assert.equal(content[1].text,'Contact sheet for asset '+metadata.preview.id);
    assert.match(content[2].image_url.url,/^data:image\/jpeg;base64,/);
    const bytes=Buffer.from(content[2].image_url.url.split(',')[1],'base64');
    assert.equal(bytes[0],255);
    assert.equal(bytes[1],216);
    assert.ok(bytes.length<=256*1024);
    assert.ok(metadata.preview.durationMs>0);
    const plan=metadata.previousPlan;
    answer=reviewCalls===1?{plan:{...plan,segments:plan.segments.map((s:EditPlan['segments'][0],i:number)=>i===0?{...s,speed:1.5}:s)},review:{verdict:'revise',issues:['Fixture asks for tighter first segment.']}}:{plan,review:{verdict:'pass',issues:[]}};
  }
  history.push({mode:metadata.mode,model:payload.model,hasVisualSheet:Array.isArray(content),sourceId:source.id});
  return Response.json({model:payload.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]});
};
const deps={env:{MEGAN_VIDEO_EDIT_WORKER_URL:workerUrl,MEGAN_VIDEO_EDIT_WORKER_SECRET:secret,NODE_ENV:'development' as const},privateWorkspace:()=>false, key:async(id:string)=>{assert.ok([first.id,other.id].includes(id));return key;},decide:(v:unknown,k:string,o?:{signal?:AbortSignal})=>createEditDecision(v,k,{fetcher,signal:o?.signal})};
const routes=createVideoEditHandlers({...deps,account:async()=>first});
const otherRoutes=createVideoEditHandlers({...deps,account:async()=>other});
const expiredRoutes=createVideoEditHandlers({...deps,account:async()=>first,now:()=>Date.now()-1000*901});
const server=createServer(async(req,res)=>{
  const raw:Buffer[]=[];for await(const chunk of req)raw.push(Buffer.from(chunk));
  const handler=req.headers['x-test-fixture']==='other'?otherRoutes:req.headers['x-test-fixture']==='expired'?expiredRoutes:routes;
  const action=req.url?.endsWith('/session')?'session':'plan';
  const request=new Request(origin+req.url,{method:'POST',headers:req.headers as Record<string,string>,body:Buffer.concat(raw).toString()});
  const result=await handler[action](request);
  res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());
});
const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const fileHash=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
function ff(args:string[]){execFileSync('ffmpeg',['-v','error','-y',...args],{stdio:'pipe'});}
function probe(path:string){return JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path],{encoding:'utf8'}));}
async function backend(path:string,body:unknown,who?:string,expected=200){
  const response=await fetch(origin+'/api/video/edit/'+path,{method:'POST',headers:{Origin:origin,'content-type':'application/json',...(who?{'x-test-fixture':who}:{})},body:JSON.stringify(body)});
  assert.equal(response.status,expected,await response.clone().text());
  return response.json();
}
async function workerCall(path:string,token:string,init:RequestInit={},expected=200,orig=origin){
  const response=await fetch(workerUrl+path,{...init,headers:{Origin:orig,Authorization:'Bearer '+token,...init.headers}});
  assert.equal(response.status,expected, response.ok?'':await response.clone().text());
  if(orig===origin)assert.equal(response.headers.get('access-control-allow-origin'),origin);
  else assert.equal(response.headers.get('access-control-allow-origin'),null);
  return response;
}
async function makeJob(plan:EditPlan,mode:'preview'|'final',token:string){
  let {job}=await (await workerCall('/v1/jobs',token,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({plan,mode})},202)).json();
  const firstStatus=job.status;
  const end=Date.now()+90000;
  while(['queued','running'].includes(job.status)&&Date.now()<end){
    await pause(250);
    ({job}=await (await workerCall('/v1/jobs/'+job.id,token)).json());
  }
  assert.equal(job.status,'completed',JSON.stringify(job));
  assert.equal(job.output.role,'preview');
  assert.equal(job.output.id,job.id);
  assert.equal(job.output.hasAudio,true);
  assert.equal(job.output.fps,24);
  assert.equal(job.output.width,mode==='preview'?360:720);
  assert.equal(job.output.height,mode==='preview'?640:1280);
  assert.equal(typeof job.engine,'string');
  console.log(mode,firstStatus,'->',job.status,'engine:',job.engine,'actual duration:',job.output.durationMs,'dimensions:',job.output.width,job.output.height);
  return job;
}
async function main(){
  assert.ok(existsSync(worker));
  ff(['-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=4','-f','lavfi','-i','anoisesrc=color=white:amplitude=0.04:duration=4:sample_rate=48000','-c:v','libx264','-pix_fmt','yuv420p','-threads','2','-c:a','aac','-t','4',join(work,'source.mp4')]);
  ff(['-f','lavfi','-i','smptebars=size=320x180:rate=24:duration=3','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',join(work,'reference.mp4')]);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address();assert.ok(address&&typeof address!=='string');
  origin='http://127.0.0.1:'+address.port;
  process.env.MEGAN_PUBLIC_ORIGIN=origin;
  const reservation=createServer();reservation.listen(0,'127.0.0.1');await once(reservation,'listening');
  const workerAddress=reservation.address();assert.ok(workerAddress&&typeof workerAddress!=='string');
  workerUrl='http://127.0.0.1:'+workerAddress.port;
  deps.env.MEGAN_VIDEO_EDIT_WORKER_URL=workerUrl;
  await new Promise<void>(resolve=>reservation.close(()=>resolve()));
  const child=spawn('python3',[worker,'--host','127.0.0.1','--port',String(workerAddress.port)],{env:{NODE_ENV:'test',PATH:process.env.PATH,HOME:work,LANG:'C.UTF-8',MEGAN_VIDEO_EDIT_WORKER_SECRET:secret,MEGAN_VIDEO_EDIT_ORIGIN:origin,MEGAN_VIDEO_EDIT_DATA_DIR:join(work,'data'),PYTHONDONTWRITEBYTECODE:'1'},stdio:['ignore','pipe','pipe']});
  let startup='';
  child.stdout.on('data',v=>{startup+=String(v)});
  child.stderr.on('data',v=>{startup+=String(v)});
  try{
    for(let i=0;i<100&&!startup.includes('ready.');i++){if(child.exitCode!==null)break;await pause(100);}
    assert.match(startup,/ready\./,startup);
    const session=await backend('session',{accountId:first.id});
    const otherSession=await backend('session',{accountId:other.id},'other');
    const expired=await backend('session',{accountId:first.id},'expired');
    assert.equal(session.workerUrl,workerUrl);
    const token=session.token, otherToken=otherSession.token;
    const preflight=await fetch(workerUrl+'/v1/assets?role=source',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'Authorization, Content-Type'}});
    assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
    const upload=async(role:'source'|'reference')=>(await (await workerCall('/v1/assets?role='+role,token,{method:'POST',headers:{'content-type':'video/mp4'},body:readFileSync(join(work,role+'.mp4'))},201)).json()).asset;
    const source=await upload('source');const reference=await upload('reference');
    assert.equal(source.role,'source');assert.equal(reference.role,'reference');assert.equal(source.hasAudio,true);assert.equal(reference.hasAudio,false);
    assert.ok(source.durationMs>=3900);
    await workerCall('/v1/assets/'+source.id+'/contact-sheet',otherToken,{},404);
    await workerCall('/v1/assets/'+source.id+'/contact-sheet',expired.token,{},401);
    await workerCall('/v1/assets/'+source.id+'/contact-sheet',token,{},403,'http://evil.example');
    const input={mode:'plan',brief:'Demonstrate source-only timing changes using synthetic reference.',aspect:'9:16',assets:[source,reference],providerConsent:true,accountId:first.id};
    const {plan}=await backend('plan',input);
    await workerCall('/v1/jobs',token,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({plan:{...plan,sourceId:reference.id},mode:'preview'})},400);
    const preview=await makeJob(plan,'preview',token);
    const sheetBuffer=Buffer.from(await (await workerCall('/v1/jobs/'+preview.id+'/contact-sheet',token)).arrayBuffer());
    writeFileSync(join(proof,'preview-sheet.jpg'),sheetBuffer);
    const reviewInput=(prior:EditPlan,p:any,jpg:Buffer)=>({...input,mode:'review',previousPlan:prior,preview:p.output,visualConsent:true,frames:[{id:p.id,dataUrl:'data:image/jpeg;base64,'+jpg.toString('base64')}]});
    const reviewed=await backend('plan',reviewInput(plan,preview,sheetBuffer));
    assert.equal(reviewed.review.verdict,'revise');assert.notDeepEqual(reviewed.plan.segments,plan.segments);
    const revised=await makeJob(reviewed.plan,'preview',token);
    const revisedJpg=Buffer.from(await (await workerCall('/v1/jobs/'+revised.id+'/contact-sheet',token)).arrayBuffer());
    writeFileSync(join(proof,'revised-preview-sheet.jpg'),revisedJpg);
    const reviewed2=await backend('plan',reviewInput(reviewed.plan,revised,revisedJpg));
    assert.equal(reviewed2.review.verdict,'pass');
    assert.deepEqual(reviewed2.plan,reviewed.plan);
    const final=await makeJob(reviewed2.plan,'final',token);
    await workerCall('/v1/jobs/'+final.id+'/media',otherToken,{},404);
    await workerCall('/v1/jobs/'+final.id+'/media',expired.token,{},401);
    const bytes=Buffer.from(await (await workerCall('/v1/jobs/'+final.id+'/media',token)).arrayBuffer());
    const output=join(proof,'synthetic-final.mp4');writeFileSync(output,bytes);
    const info=probe(output), video=info.streams.find((s:any)=>s.codec_type==='video'), audio=info.streams.find((s:any)=>s.codec_type==='audio');
    assert.equal(video.codec_name,'h264');assert.equal(video.width,720);assert.equal(video.height,1280);assert.equal(video.r_frame_rate,'24/1');assert.equal(audio.codec_name,'aac');assert.ok(Number(info.format.duration)>2);
    execFileSync('ffmpeg',['-v','error','-i',output,'-f','null','-'],{stdio:'pipe'});
    const expected=(1600/1.5+1400)/1000;
    assert.ok(Math.abs(Number(info.format.duration)-expected)<0.17);
    for(const job of [preview,revised,final]){
      await workerCall('/v1/jobs/'+job.id,token,{method:'DELETE'});
      await workerCall('/v1/jobs/'+job.id,token,{},404);
    }
    for(const asset of [source,reference]){
      await workerCall('/v1/assets/'+asset.id,token,{method:'DELETE'});
      await workerCall('/v1/assets/'+asset.id+'/contact-sheet',token,{},404);
    }
    assert.equal(providerCalls,3);assert.equal(reviewCalls,2);
    Object.assign(evidence,{syntheticInputs:{sourceHash:fileHash(join(work,'source.mp4')),referenceHash:fileHash(join(work,'reference.mp4'))},actualAnalysis:{source,reference},renderProof:[preview.output,revised.output,final.output],decisionCalls:history,final:{durationSeconds:Number(info.format.duration),sha256:fileHash(output),video:{codec:video.codec_name,width:video.width,height:video.height,fps:video.r_frame_rate},audio:{codec:audio.codec_name,sampleRate:audio.sample_rate}},checks:{firstPlan:'text-only, fake authenticated account, real strict provider adapter',revision:'real preview JPEG passed to mocked free model',paidFallback:false,foreignOwnerBlocked:true,wrongOriginBlocked:true,expiredTokenBlocked:true,referenceAsSourceRejected:true,authenticatedDeletion:true,mediaDecode:true}});
    writeFileSync(join(proof,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');
    console.log('SUCCESS: actual HTTP backend, native worker, strict mocked provider adapter, revised preview, final media decode and owner/deletion gates.');
  }finally{
    child.kill('SIGTERM');
    if(child.exitCode===null)await once(child,'exit');
    server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
    rmSync(work,{recursive:true,force:true});
    if(!proofOverride)rmSync(proof,{recursive:true,force:true});
    if(previousPublicOrigin===undefined)delete process.env.MEGAN_PUBLIC_ORIGIN;else process.env.MEGAN_PUBLIC_ORIGIN=previousPublicOrigin;
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
