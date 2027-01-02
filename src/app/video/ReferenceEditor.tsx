'use client';
import {useEffect,useRef,useState} from 'react';
import {WorkspaceToolLink} from '@/components/WorkspaceToolShell';
import {Clapperboard,Download,Film,Scissors,ShieldCheck,Upload,Trash2} from 'lucide-react';
import styles from './edit.module.css';
import {assetBounds,declaration,inspectLocalVideo,ttlLabel,validateCapability,validateCapabilities,workerForQuality,workerLimits,workerName,type Capabilities,type Capability,type LocalAsset,type Limits,type Quality} from './edit-capabilities';

import {captionEndBound,duration,grades,maxCaptionCount,nearestCue,parseWorkerFeatures,rampSteps,samePlan,speeds,validPlan,type Aspect,type Caption,type EditPlan,type EditVersion,type Grade,type Segment,type Speed,type WorkerFeatures} from './edit-timeline';
type Observation={id:string,role:'source'|'reference'|'preview',durationMs:number,width:number,height:number,fps:number,hasAudio:boolean,shotsMs:number[],beatsMs:number[]};
type Job={id:string,status:'queued'|'running'|'completed'|'failed'|'cancelled',mode:'preview'|'final',engine?:string,progress?:number,error?:string,output?:Observation};
type Connection=Capability&{workerUrl:string,token:string,expiresAt:number,features:WorkerFeatures};
type Pin=Capability&{workerUrl:string,features:WorkerFeatures};
type Decision={plan:EditPlan,model:string,review?:{verdict:'pass'|'revise',issues:string[]}};
type Uploaded={file:File,asset:Observation};
const ids=/^[a-f0-9]{32}$/;
const videoTypes=['video/mp4','video/quicktime','video/webm'];
const maxSize=64*1024*1024;
const seconds=(ms:number)=>(ms/1000).toFixed(2)+'s';
const pending=(j:Job)=>j.status==='queued'||j.status==='running';
const aborted=(s:AbortSignal)=>{if(s.aborted)throw new DOMException('Cancelled','AbortError');};
function message(e:unknown){return e instanceof Error?e.message.slice(0,400):'Request failed.';}
function checkObservation(a:Observation,role:Observation['role']){
  const times=(values:number[])=>Array.isArray(values)&&values.length<=80&&values.every((v,i)=>Number.isInteger(v)&&v>=0&&v<=a.durationMs&&(i===0||v>values[i-1]));
  if(!a||!ids.test(a.id)||a.role!==role||!Number.isInteger(a.durationMs)||a.durationMs<1||a.durationMs>120000||!Number.isInteger(a.width)||a.width<1||a.width>4096||!Number.isInteger(a.height)||a.height<1||a.height>4096||!Number.isFinite(a.fps)||a.fps<1||a.fps>120||typeof a.hasAudio!=='boolean'||!times(a.shotsMs)||!times(a.beatsMs))throw Error('Invalid media analysis returned by worker.');
  return a;
}
function checkJob(j:Job,mode:Job['mode'],limits:Limits,aspect:Aspect,id?:string){
  if(!j||!ids.test(j.id)||id&&j.id!==id||j.mode!==mode||!['queued','running','completed','failed','cancelled'].includes(j.status))throw Error('Invalid render status.');
  if(j.status==='completed'){if(!j.output||j.output.id!==j.id)throw Error('Missing verified render output.');checkObservation(j.output,'preview');
   const short=mode==='final'?limits.maxResolution:360,long=short===720?1280:640;
   const [width,height]=aspect==='9:16'?[short,long]:aspect==='16:9'?[long,short]:[short,short];
   if(j.output.width!==width||j.output.height!==height||j.output.fps!==24||j.output.durationMs>limits.maxOutputMs+50)throw Error('Worker did not verify the selected export quality or duration.');}
  return j;
}
async function json<T>(r:Response):Promise<T>{
  const data=await r.json().catch(()=>null);
  if(!r.ok||!data)throw Error(typeof data?.error==='string'?data.error.slice(0,400):'Service unavailable ('+r.status+').');
  return data;
}
function trustedOrigin(raw:string){
  const u=new URL(raw);
  const loopback=(h:string)=>['127.0.0.1','localhost','[::1]'].includes(h);
  if(u.username||u.password||u.pathname!=='/'||u.search||u.hash||!(u.protocol==='https:'||u.protocol==='http:'&&loopback(u.hostname)&&loopback(location.hostname)))throw Error('The configured worker origin is not trusted.');
  return u.origin;
}
async function readMedia(r:Response,type:string,max:number){
  if(!r.ok)throw Error('Worker media unavailable ('+r.status+').');
  if(r.headers.get('content-type')?.split(';')[0]!==type||Number(r.headers.get('content-length'))>max)throw Error('Unexpected media format or size.');
  const reader=r.body?.getReader();if(!reader)throw Error('Empty media response.');
  const chunks:Uint8Array<ArrayBuffer>[]=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw Error('Media exceeds the studio limit.');}chunks.push(new Uint8Array(value));}}finally{reader.releaseLock();}
  if(!size)throw Error('Empty media response.');
  const blob=new Blob(chunks,{type});
  const head=new Uint8Array(await blob.slice(0,12).arrayBuffer());
  if(type==='image/jpeg'&&(head[0]!==255||head[1]!==216)||type==='video/mp4'&&String.fromCharCode(...head.slice(4,8))!=='ftyp')throw Error('Invalid media container.');
  return blob;
}
async function asDataUrl(blob:Blob){
  const bytes=new Uint8Array(await blob.arrayBuffer());let str='';
  for(let i=0;i<bytes.length;i+=0x8000)str+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return 'data:image/jpeg;base64,'+btoa(str);
}
function Analysis({item}: {item:Uploaded}){
 const a=item.asset;
 return <details className={styles.analysis}><summary><strong>{item.file.name}</strong><span>{seconds(a.durationMs)} · {a.width} × {a.height} · {a.fps} fps</span></summary>
 <div className={styles.timing}><span>Scene-change candidates</span><div className={styles.strip} aria-hidden>{a.shotsMs.map(t=><i key={t} style={{left:Math.min(100,t/a.durationMs*100)+'%'}}/>)}</div><p>{a.shotsMs.length?a.shotsMs.map(seconds).join(' · '):'None detected'}</p></div>
 <div className={styles.timing}><span>Audio energy candidates (not verified beats)</span><div className={styles.strip+' '+styles.energy} aria-hidden>{a.beatsMs.map(t=><i key={t} style={{left:Math.min(100,t/a.durationMs*100)+'%'}}/>)}</div><p>{a.hasAudio?(a.beatsMs.length?a.beatsMs.map(seconds).join(' · '):'No peaks detected'):'No source audio'}</p></div></details>;
}

export default function ReferenceEditor({accountId,keyAvailable,active,onJobStatus}:{accountId:string|null,keyAvailable:boolean,active:boolean,onJobStatus?:(status:string|null)=>void}){
 const [capabilities,setCapabilities]=useState<Capabilities|null>(null),[capabilityError,setCapabilityError]=useState(''),[capabilityLoading,setCapabilityLoading]=useState(true),[capabilityRefresh,setCapabilityRefresh]=useState(0),[quality,setQuality]=useState<Quality>('standard'),[pinInfo,setPinInfo]=useState<Pin|null>(null);
 const [localAssets,setLocalAssets]=useState<LocalAsset[]>([]),[inspecting,setInspecting]=useState(false),[unknownAck,setUnknownAck]=useState(false),[filesKey,setFilesKey]=useState(0),[lost,setLost]=useState(false),[ambiguous,setAmbiguous]=useState(false);
 const [planVersion,setPlanVersion]=useState<EditVersion>(1);
 const [source,setSource]=useState<File|null>(null),[refs,setRefs]=useState<File[]>([]),[uploaded,setUploaded]=useState<Uploaded[]>([]);
 const [brief,setBrief]=useState(''),[aspect,setAspect]=useState<Aspect>('9:16'),[rights,setRights]=useState(false),[providerConsent,setProviderConsent]=useState(false),[visualConsent,setVisualConsent]=useState(false),[autoRevision,setAutoRevision]=useState(false);
 const [plan,setPlan]=useState<EditPlan|null>(null),[model,setModel]=useState(''),[review,setReview]=useState<Decision['review']>(),[reviewModel,setReviewModel]=useState(''),[previewed,setPreviewed]=useState<EditPlan|null>(null),[job,setJob]=useState<Job|null>(null),[media,setMedia]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[revision,setRevision]=useState(0),[acceptIssues,setAcceptIssues]=useState(false);
 const [jobs,setJobs]=useState<string[]>([]),[reviewHistory,setReviewHistory]=useState<string[]>([]);
 const session=useRef<Connection|null>(null),pin=useRef<Pin|null>(null),controller=useRef<AbortController|null>(null),mediaUrl=useRef(''),alive=useRef(true),activeRef=useRef(active);
 activeRef.current=active;
 const completedHandling=useRef(''),jobPlan=useRef<EditPlan|null>(null),videoRef=useRef<HTMLVideoElement>(null);
 useEffect(()=>{if(!active)videoRef.current?.pause();},[active]);
 useEffect(()=>{onJobStatus?.(job?job.status:null);return()=>onJobStatus?.(null)},[job?.status,onJobStatus]);
 const sourceObservation=uploaded.find(u=>u.asset.role==='source')?.asset;
 const selectedWorker=pinInfo??workerForQuality(capabilities,quality),limits=selectedWorker?.limits;
 const inspected=Boolean(source&&localAssets.length===1+refs.length&&localAssets[0]?.file===source&&refs.every((f,i)=>localAssets[i+1]?.file===f));
 const unknownMetadata=inspected&&localAssets.some(a=>!a.metadata);
 const localIssue=limits&&((refs.length>limits.maxReferences?('This worker supports '+limits.maxReferences+' reference(s).'):undefined)||localAssets.map(a=>assetBounds({bytes:a.file.size,...(a.metadata??{})},limits)).find(Boolean));
 const features=pinInfo?.features,canUseV2=Boolean(features?.editPlanVersions.includes(2)),hasRamp=Boolean(features?.speedRamps&&quality==='standard');
 const valid:boolean=validPlan(plan,sourceObservation,aspect,limits,planVersion,features,quality),unchanged=samePlan(plan,previewed);
 const locked=Boolean(busy||job&&pending(job)),hasUpload=uploaded.length>0,canPlan=Boolean(accountId&&keyAvailable&&source&&refs.length&&rights&&providerConsent&&brief.trim()&&!locked&&!lost&&!ambiguous&&selectedWorker&&(!capabilityLoading||pinInfo)&&inspected&&!inspecting&&!localIssue&&(!unknownMetadata||quality==='standard'&&unknownAck));
 const allAnalysed=Boolean(source&&uploaded.length===1+refs.length&&uploaded.some(x=>x.file===source&&x.asset.role==='source')&&refs.every(f=>uploaded.some(x=>x.file===f&&x.asset.role==='reference')));
 const canRetryPlan=Boolean(allAnalysed&&accountId&&keyAvailable&&providerConsent&&rights&&brief.trim()&&!locked&&!lost&&!ambiguous&&pinInfo?.features.editPlanVersions.includes(planVersion));
 const canFinal=Boolean(valid&&unchanged&&media&&job?.status==='completed'&&job.mode==='preview'&&review&&(review.verdict==='pass'||acceptIssues)&&!locked&&!lost&&!ambiguous);
 function clearMedia(){if(mediaUrl.current)URL.revokeObjectURL(mediaUrl.current);mediaUrl.current='';setMedia('');}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();session.current=null;if(mediaUrl.current)URL.revokeObjectURL(mediaUrl.current);};},[]);
 useEffect(()=>{
  if(!accountId||!active)return;const c=new AbortController();setCapabilityError('');setCapabilityLoading(true);
  fetch('/api/video/edit/capabilities',{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId}),signal:c.signal}).then(r=>json<unknown>(r)).then(data=>{if(!c.signal.aborted)setCapabilities(validateCapabilities(data));}).catch(e=>{if(!c.signal.aborted){setCapabilities(null);setCapabilityError('Worker availability could not be verified. '+message(e));}}).finally(()=>{if(!c.signal.aborted)setCapabilityLoading(false)});
  return()=>c.abort();
 },[accountId,active,capabilityRefresh]);
 useEffect(()=>{
  setUnknownAck(false);setLocalAssets([]);if(!source){setInspecting(false);return;}
  const c=new AbortController();setInspecting(true);
  void Promise.all([inspectLocalVideo(source,'source',c.signal),...refs.map(f=>inspectLocalVideo(f,'reference',c.signal))]).then(a=>{if(!c.signal.aborted){setLocalAssets(a);setInspecting(false)}});
  return()=>c.abort();
 },[source,refs]);
 async function connection(signal:AbortSignal){
  if(!accountId)throw Error('Sign in to edit videos.');
  if(session.current&&session.current.expiresAt>Date.now()+15000)return session.current;
  const expected=pin.current??selectedWorker;
  if(!expected)throw Error('No configured worker for the selected quality.');
  const declarations=localAssets.map(declaration),known=inspected&&declarations.every(Boolean);
  if(!pin.current&&quality==='quick'&&!known)throw Error('Quick editing requires all local video metadata. Choose a supported file or Standard explicitly.');
  const r=await fetch('/api/video/edit/session',{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId,quality:expected.quality,workerId:expected.workerId,...(session.current&&pin.current?{workerToken:session.current.token}:known?{assets:declarations}:{})}),signal});
  if(r.status===503)throw Error('The selected private editing worker is not configured or unavailable. No other worker will be used automatically.');
  const d=await json<Omit<Connection,'available'>&{configured:boolean}>(r);aborted(signal);
  const workerOrigin=trustedOrigin(d.workerUrl),expiry=d.expiresAt<1e12?d.expiresAt*1000:d.expiresAt;
  if(d.configured!==true||typeof d.token!=='string'||d.token.length<20||d.token.length>4096||!Number.isFinite(expiry)||expiry<=Date.now()||expiry>Date.now()+16*60*1000)throw Error('Invalid editing session.');
  const cap=validateCapability({...d,available:true});
  if(cap.workerId!==expected.workerId||cap.profile!==expected.profile||cap.quality!==expected.quality||JSON.stringify(cap.limits)!==JSON.stringify(expected.limits)||pin.current&&pin.current.workerUrl!==workerOrigin){
   if(pin.current)setLost(true);
   throw Error('Worker identity, origin or limits changed. No upload or token was sent to a different worker. Clear this local edit explicitly before starting again.');
  }
  const workerFeatures=parseWorkerFeatures(d.features,cap.quality,cap.workerId==='legacy');
  if(pin.current&&planVersion===2&&(!workerFeatures.editPlanVersions.includes(2)||pin.current.features.speedRamps&&!workerFeatures.speedRamps)){setLost(true);throw Error('Professional feature support changed on the pinned worker. No render or upload was moved elsewhere. Clear this local edit explicitly to start another.');}
  const newPin={...cap,workerUrl:workerOrigin,features:workerFeatures};pin.current=newPin;setPinInfo(newPin);
  session.current={...newPin,token:d.token,expiresAt:expiry};return session.current;
 }
 async function worker(path:string,init:RequestInit,signal:AbortSignal){
  const c=await connection(signal);aborted(signal);
  const target=new URL(path,c.workerUrl);if(target.origin!==c.workerUrl)throw Error('Invalid worker target.');
  const headers=new Headers(init.headers);headers.set('Authorization','Bearer '+c.token);
  const response=await fetch(target,{...init,headers,cache:'no-store',credentials:'omit',redirect:'error',signal});
  if(response.status===404&&init.method!=='DELETE'){setLost(true);throw Error('This edit is no longer on its pinned worker. It may have expired or restarted. Download any already loaded file, then explicitly start a new edit. Footage will never be moved or uploaded again automatically.');}
  return response;
 }
 async function perform(label:string,action:(signal:AbortSignal)=>Promise<void>){
  if(controller.current||!activeRef.current)return;
  const next=new AbortController();controller.current=next;setBusy(label);setError('');
  try{await action(next.signal);}catch(e){if(alive.current&&!next.signal.aborted)setError(message(e));}finally{if(controller.current===next){controller.current=null;if(alive.current)setBusy('');}}
 }
 function chosen(file:File|null){return file&&videoTypes.includes(file.type)&&file.size>0&&file.size<=maxSize;}
 function invalidate(){clearMedia();setReview(undefined);setReviewModel('');setPreviewed(null);setAcceptIssues(false);setReviewHistory([]);}
 function updateSegment(index:number,patch:Partial<Segment>){if(!plan)return;invalidate();setPlan({...plan,segments:plan.segments.map((s,i)=>i===index?{...s,...patch}:s)});}
 function replaceDraft(next:EditPlan){invalidate();setPlan(next);}
 function updateCaption(index:number,patch:Partial<Caption>){if(plan?.version!==2)return;replaceDraft({...plan,captions:plan.captions.map((c,i)=>i===index?{...c,...patch}:c)});}
 function addCaption(){if(plan?.version!==2||plan.captions.length>=maxCaptionCount(quality))return;const start=plan.captions.at(-1)?.endMs??0,end=Math.min(captionEndBound(plan),start+1200);if(end-start<400){setError('No caption space at the end. Adjust existing caption timing first.');return;}replaceDraft({...plan,captions:[...plan.captions,{startMs:start,endMs:end,text:'',style:'clean'}]});}
 function changeRamp(index:number,value:string){if(plan?.version!==2||!hasRamp)return;const segment=plan.segments[index];if(value==='constant'){const {speedRamp:_removed,...rest}=segment;replaceDraft({...plan,segments:plan.segments.map((s,i)=>i===index?rest:s)});return;}
  if(plan.segments.some((s,i)=>i!==index&&s.speedRamp)){setError('Only one speed ramp is supported per Standard edit.');return;}
  const presets:Record<string,Speed[]>={'rise3':[0.75,1,1.5],'fall3':[1.5,1,0.75],'rise4':[0.5,0.75,1.25,2],'fall4':[2,1.25,0.75,0.5]};const ramp=presets[value];if(!ramp)return;updateSegment(index,{speedRamp:ramp});}
 function snap(index:number,boundary:'startMs'|'endMs'){if(plan?.version!==2||!sourceObservation?.hasAudio)return;const seg=plan.segments[index],cue=nearestCue(seg[boundary],sourceObservation.beatsMs);
  if(cue===undefined||cue===seg[boundary])return;
  const next={...plan,segments:plan.segments.map((s,i)=>i===index?{...s,[boundary]:cue}:s)};
  if(!validPlan(next,sourceObservation,aspect,limits,planVersion,features,quality)){setError('That nearby source cue would break timing constraints. No changes made.');return;}
  setError('');replaceDraft(next);}
 function checkCreative(){void perform('Checking pinned worker creative features',async signal=>{await connection(signal);});}
 async function decide(mode:'plan'|'review',all:Uploaded[],signal:AbortSignal,previousPlan?:EditPlan,preview?:Observation){
  if(!providerConsent||!keyAvailable)throw Error('Consent and a saved OpenRouter key are required.');
  const frames:Array<{id:string,dataUrl:string}>=[];
  if(visualConsent){
   for(const item of mode==='review'&&preview?[preview]:all.map(a=>a.asset)){
    const path=mode==='review'?'/v1/jobs/'+item.id+'/contact-sheet':'/v1/assets/'+item.id+'/contact-sheet';
    const blob=await readMedia(await worker(path,{},signal),'image/jpeg',256*1024);
    const dataUrl=await asDataUrl(blob);if(dataUrl.length>349551)throw Error('Sampled sheet exceeded provider limit.');
    frames.push({id:item.id,dataUrl});
   }
  }
  const c=await connection(signal);const requestedVersion=previousPlan?.version??planVersion;
  if(!c.features.editPlanVersions.includes(requestedVersion))throw Error('The pinned worker does not support this creative edit version. Choose Basic explicitly before analysing again.');
  const data=await json<Decision>(await fetch('/api/video/edit/plan',{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify({accountId,workerId:c.workerId,...(c.workerId==='legacy'?{}:{workerToken:c.token}),...(requestedVersion===2?{planVersion:2}:{}),mode,brief:brief.trim(),aspect,assets:all.map(x=>x.asset),providerConsent:true,...(visualConsent?{visualConsent:true,frames}:{}),...(previousPlan?{previousPlan}:{}),...(preview?{preview}:{})})}));
  aborted(signal);
  if(!validPlan(data.plan,all.find(a=>a.asset.role==='source')?.asset,aspect,c.limits,requestedVersion,c.features,c.quality)||typeof data.model!=='string'||!data.model||data.model.length>200)throw Error('The editing model returned an invalid timeline.');
  if(mode==='review'&&(!data.review||!['pass','revise'].includes(data.review.verdict)||!Array.isArray(data.review.issues)||data.review.issues.some(i=>typeof i!=='string'||i.length>1000)))throw Error('Review response was incomplete.');
  if(mode==='review'&&data.review?.verdict==='pass'&&!samePlan(data.plan,previousPlan))throw Error('Review changed the approved timeline on a PASS. Existing preview preserved; request another review.');
  return data;
 }
 function retryPlan(){if(!canRetryPlan||!allAnalysed)return;void perform('Retrying verified free model timeline',async signal=>{
  // A completed analysis already has the worker asset IDs. Do not touch the
  // upload path, switch workers, or invalidate the existing media receipts.
  const decision=await decide('plan',uploaded,signal);setPlan(decision.plan);setModel(decision.model);
 });}
 function start(){void perform('Connecting to selected worker (free hosts can take up to 90 seconds)',async signal=>{
  if(!canPlan||!source||allAnalysed)return;invalidate();setPlan(null);setJob(null);setModel('');
  const all=[...uploaded],files=[source,...refs];
  const c=await connection(signal);
  if(!c.features.editPlanVersions.includes(planVersion))throw Error('Professional creative features are unavailable on the pinned worker. Select Basic explicitly before uploading.');
  for(let i=0;i<files.length;i++){
   if(all.some(x=>x.file===files[i]&&x.asset.role===(i===0?'source':'reference')))continue;
   setBusy('Analysing footage '+(i+1)+' of '+files.length);
   const role=i===0?'source':'reference';
   let data:{asset:Observation};
   try{data=await json<{asset:Observation}>(await worker('/v1/assets?role='+role,{method:'POST',headers:{'Content-Type':files[i].type},body:files[i]},signal));aborted(signal);}
   catch(e){if(!signal.aborted){setAmbiguous(true);throw Error('Upload was not confirmed. No automatic retry or host transfer. Discard the edit or clear the local receipt before selecting files again. '+message(e));}throw e;}
   let asset:Observation;try{asset=checkObservation(data.asset,role)}catch(e){setAmbiguous(true);throw Error('Upload receipt was invalid. No automatic retry. '+message(e));}all.push({file:files[i],asset});setUploaded([...all]);
   const issue=assetBounds({bytes:files[i].size,...asset},c.limits);if(issue){setAmbiguous(true);throw Error('The uploaded footage exceeds the selected worker limits. Discard the edit. '+issue);}
  }
  setBusy('Requesting timeline from verified free models');
  const decision=await decide('plan',all,signal);setPlan(decision.plan);setModel(decision.model);
 });}
 async function submit(p:EditPlan,mode:Job['mode'],signal:AbortSignal){
  if(!pin.current||!validPlan(p,sourceObservation,aspect,pin.current.limits,planVersion,pin.current.features,quality)||lost||ambiguous)throw Error('The edit is no longer eligible for this worker.');
  const connected=await connection(signal);if(!validPlan(p,sourceObservation,aspect,connected.limits,planVersion,connected.features,quality))throw Error('The renewed worker does not support the selected professional timeline. No render was submitted.');
  let j:Job;try{const data=await json<{job:Job}>(await worker('/v1/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan:p,mode})},signal));aborted(signal);j=checkJob(data.job,mode,pin.current.limits,p.aspect);}
  catch(e){if(!signal.aborted){setAmbiguous(true);throw Error('Render submission was not confirmed. No automatic retry. Clear or discard the receipt before starting another edit. '+message(e));}throw e;}clearMedia();completedHandling.current='';jobPlan.current=p;setJobs(old=>[...new Set([...old,j.id])]);setJob(j);
 }
 function preview(){if(!valid||!plan||locked||lost||ambiguous)return;void perform('Submitting preview',async s=>{invalidate();setRevision(0);await submit(plan,'preview',s);});}
 // Poll only an active studio, and abort stale account/tab reads.
 useEffect(()=>{
  if(!active||!job||!pending(job)||lost||busy==='Cancelling render'||busy==='Deleting private edit')return;
  const c=new AbortController();let timer:ReturnType<typeof setTimeout>;let stopped=false;
  const tick=async()=>{try{const data=await json<{job:Job}>(await worker('/v1/jobs/'+job.id,{},c.signal));if(stopped)return;const next=checkJob(data.job,job.mode,pin.current!.limits,jobPlan.current!.aspect,job.id);setJob(next);setError('');if(pending(next))timer=setTimeout(tick,1500);}catch(e){if(!stopped&&!c.signal.aborted){setError(message(e));timer=setTimeout(tick,5000);}}};
  timer=setTimeout(tick,500);return()=>{stopped=true;c.abort();clearTimeout(timer);};
  // Only job identity/status controls this poll; a job update restarts it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[active,job?.id,job?.status,accountId,lost,busy==='Cancelling render'||busy==='Deleting private edit']);
 async function loadAndReview(j:Job,signal:AbortSignal){
  const p=jobPlan.current;if(!p||!j.output)throw Error('No verified preview timeline.');
  setBusy('Loading verified '+j.mode+' MP4');
  const blob=await readMedia(await worker('/v1/jobs/'+j.id+'/media',{},signal),'video/mp4',maxSize);
  aborted(signal);clearMedia();mediaUrl.current=URL.createObjectURL(blob);setMedia(mediaUrl.current);
  if(j.mode==='final')return;
  setPreviewed(p);setBusy('Requesting independent preview review');
  const d=await decide('review',uploaded,signal,p,j.output);
  setReview(d.review);setReviewModel(d.model);
  setReviewHistory(old=>[...old,'Review '+(revision+1)+': '+d.review!.verdict+' · '+d.model]);
  if(d.review?.verdict==='revise'&&autoRevision&&revision===0&&!samePlan(d.plan,p)&&activeRef.current){
   setRevision(1);setBusy('Submitting one revised preview');
   await submit(d.plan,'preview',signal);setPlan(d.plan);setPreviewed(null);setReview(undefined);setAcceptIssues(false);
  }
 }
 useEffect(()=>{
  if(!active||lost||ambiguous||busy||job?.status!=='completed'||completedHandling.current===job.id)return;
  completedHandling.current=job.id;
  void perform('Loading output',signal=>loadAndReview(job,signal));
  // Completion is processed once per job, after the submission request finishes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[active,job?.id,job?.status,busy,lost,ambiguous]);
 function retryReview(){if(lost||ambiguous||!job||job.status!=='completed'||job.mode==='preview'&&!samePlan(plan,jobPlan.current))return;void perform('Retrying completed output',s=>loadAndReview(job,s));}
 function resetLocal(){
  invalidate();setPlan(null);setSource(null);setRefs([]);setLocalAssets([]);setRights(false);setUnknownAck(false);setAmbiguous(false);setLost(false);setUploaded([]);setError('');session.current=null;pin.current=null;setPinInfo(null);setJob(null);setJobs([]);setFilesKey(v=>v+1);setQuality('standard');setPlanVersion(1);setCapabilityRefresh(v=>v+1);
 }
 function forget(){if(!window.confirm('Clear this local edit receipt? This does not delete any footage or output still on the worker. Its retention limit applies. You must select and authorize any new upload yourself.'))return;resetLocal();}
 function discard(){if(!window.confirm('Delete all known footage, previews and renders from the pinned worker? An unconfirmed upload or render may still remain until worker retention expires.'))return;
 void perform('Deleting private edit',async signal=>{
  for(const id of jobs){const r=await worker('/v1/jobs/'+id,{method:'DELETE'},signal);if(!r.ok&&r.status!==404)throw Error('Could not delete render '+id.slice(0,8)+'. Retry discard.');setJobs(old=>old.filter(x=>x!==id));if(job?.id===id)setJob(null);}
  for(const x of uploaded){const r=await worker('/v1/assets/'+x.asset.id,{method:'DELETE'},signal);if(!r.ok&&r.status!==404)throw Error('Could not delete '+x.file.name+'. Retry discard.');setUploaded(old=>old.filter(y=>y.asset.id!==x.asset.id));}
  resetLocal();
 });}
 function cancel(){if(!job||!pending(job))return;void perform('Cancelling render',async s=>{const r=await worker('/v1/jobs/'+job.id,{method:'DELETE'},s);if(!r.ok&&r.status!==404)throw Error('Cancellation failed.');setJobs(old=>old.filter(x=>x!==job.id));setJob(null);invalidate();});}
 return <div className={styles.editor}>
 <section className={styles.intro}><div><span className={styles.eyebrow}><Scissors size={14}/> REFERENCE-LED EDITING</span><h1>Make the cut.</h1><p>Study the rhythm of reference footage, then recut your own footage. References inform the edit; their frames and audio never become part of your output.</p></div><div className={styles.badge}><ShieldCheck size={18}/> Free-model planning<br/><small>Private CPU renderer · no paid fallback</small></div></section>
 {!accountId?<p className={styles.notice}>Sign in to an account to use the private reference editor.</p>:<div className={styles.grid}>
 <section className={styles.panel}>
 <h3><span>01</span> Footage & direction</h3>
 <div className={styles.info}><strong>Editing quality &amp; worker</strong><fieldset disabled={locked||Boolean(pinInfo)}><label><input type="radio" name="edit-quality" checked={quality==='standard'} onChange={()=>{setQuality('standard');setUnknownAck(false);setRights(false)}}/> Standard · 720p export (Railway primary)</label><label><input type="radio" name="edit-quality" checked={quality==='quick'} disabled={!workerForQuality(capabilities,'quick')} onChange={()=>{setQuality('quick');setUnknownAck(false);setRights(false)}}/> Quick · 360p export (Render experimental)</label></fieldset>
 {(capabilities||pinInfo)?<><small>{workerForQuality(capabilities,'standard')?'Standard configured':'Standard unavailable'} · {workerForQuality(capabilities,'quick')?'Quick configured':'Quick unavailable'}. Configuration is not a live health check.</small>{selectedWorker&&<><strong>{workerName(selectedWorker.workerId)}{pinInfo?' · pinned to this edit':''}</strong><small>{workerLimits(selectedWorker.limits)}</small><small>Storage retention up to {ttlLabel(selectedWorker.limits)}. {selectedWorker.workerId==='render'?'Ephemeral: sleeping or restarting may lose all assets. Download immediately. Reupload only by explicitly starting a new edit.':'Download before retention expires.'} No automatic quality downgrade or transfer to another worker.</small></>}</>:<small>{capabilityError||'Checking configured editing workers…'}</small>}
 {!pinInfo&&<button type="button" className={styles.subtle} disabled={Boolean(busy)||capabilityLoading} onClick={()=>setCapabilityRefresh(n=>n+1)}>Refresh worker availability</button>}</div>
 <fieldset key={filesKey} disabled={locked||hasUpload||Boolean(pinInfo)}>
 <label htmlFor="edit-source">Source footage</label><input id="edit-source" type="file" accept="video/mp4,video/quicktime,video/webm" onChange={e=>{const f=e.target.files?.[0]||null;if(f&&(!chosen(f)||limits&&f.size>limits.maxAssetBytes)){setError('Choose MP4, MOV or WebM within the selected worker’s file-size limit.');e.target.value='';setSource(null);setRights(false);return;}setSource(f);setRights(false);setError('');}}/>
 {source&&<p className={styles.micro}>{source.name}</p>}
 <label htmlFor="edit-refs">Reference footage (1–{limits?.maxReferences??3})</label><input id="edit-refs" type="file" multiple accept="video/mp4,video/quicktime,video/webm" onChange={e=>{const f=Array.from(e.target.files||[]);if(f.length>(limits?.maxReferences??3)||f.some(x=>!chosen(x)||limits&&x.size>limits.maxAssetBytes)){setError('Choose references within the selected worker’s count and file-size limits.');e.target.value='';setRefs([]);setRights(false);return;}setRefs(f);setRights(false);setError('');}}/>
 {!!refs.length&&<p className={styles.micro}>{refs.map(f=>f.name).join(' · ')}</p>}
 <p className={styles.micro}>Local file metadata is checked without uploading. Frame rate and true container are verified on the worker.</p>
 {inspecting&&<p role="status" className={styles.micro}>Inspecting local video metadata…</p>}
 {localAssets.map((a,i)=><p className={styles.micro} key={i}>{a.role}: {a.file.name} · {Math.ceil(a.file.size/1024)} KiB · {a.metadata?seconds(a.metadata.durationMs)+' · '+a.metadata.width+' × '+a.metadata.height:'Browser metadata unavailable'}</p>)}
 {localIssue&&<p role="alert" className={styles.notice}>{localIssue}</p>}
 {unknownMetadata&&(quality==='quick'?<p className={styles.notice}>Quick mode needs verified local duration and dimensions. Choose compatible files or select Standard explicitly.</p>:<label><input type="checkbox" checked={unknownAck} disabled={locked||Boolean(pinInfo)} onChange={e=>setUnknownAck(e.target.checked)}/> Browser could not read some metadata. I understand Standard may reject the file after upload.</label>)}
 </fieldset>
 <fieldset disabled={locked||Boolean(plan)}><label htmlFor="edit-brief">Creative brief</label><textarea id="edit-brief" value={brief} maxLength={2000} rows={4} onChange={e=>setBrief(e.target.value)} placeholder="A strong opening, purposeful rapid cuts, warm grade, preserve the best source action…"/>
 <label htmlFor="edit-aspect">Output format</label><select id="edit-aspect" value={aspect} onChange={e=>setAspect(e.target.value as Aspect)}><option>9:16</option><option>16:9</option><option>1:1</option></select></fieldset>
 <div className={styles.consent}><p><ShieldCheck size={15}/> <strong>Private processing & consent</strong></p>
 <label><input type="checkbox" checked={rights} disabled={locked||hasUpload||Boolean(pinInfo)} onChange={e=>setRights(e.target.checked)}/> I have permission to edit the source and study the references. Upload these files to the selected private editing worker for analysis and rendering.</label>
 <label><input type="checkbox" checked={providerConsent} disabled={locked||Boolean(plan)} onChange={e=>{setProviderConsent(e.target.checked);if(!e.target.checked)setVisualConsent(false);}}/> Send my brief and timing/format metadata to compatible verified free OpenRouter models for planning and review. If one is unavailable, the next verified free model may be tried.</label>
 <label><input type="checkbox" checked={visualConsent} disabled={locked||!providerConsent||Boolean(plan)} onChange={e=>setVisualConsent(e.target.checked)}/> Optional: also share bounded sampled JPEG contact sheets with compatible verified free vision models; never full video. Without this, review is metadata-only.</label>
 <label><input type="checkbox" checked={autoRevision} disabled={locked||Boolean(plan)} onChange={e=>setAutoRevision(e.target.checked)}/> Allow one automatic revision and a second review if the first preview needs improvement.</label>
 <p className={styles.micro}>No automatic music, posting or paid generation. Provider quotas and private worker storage limits apply. Download before leaving; edit jobs are tab-scoped.</p>
 </div>
 <p className={styles.micro}>OpenRouter: {keyAvailable?'Saved key available':'Saved key required'}. <WorkspaceToolLink href="/workspace?connections=1">Connections ↗</WorkspaceToolLink></p>
 {error&&<p className={styles.notice} role="alert">{error}</p>}
 {!plan&&<div className={styles.info}><strong>Creative timeline</strong>{!pinInfo?<><small>Basic v1 is available by default. Check the selected worker before choosing captions or discrete speed ramps. Checking creates a private editing session but uploads no footage.</small><button type="button" className={styles.subtle} disabled={!canPlan} onClick={checkCreative}>Check professional features</button></>:<><fieldset disabled={locked||lost||ambiguous}><label><input type="radio" name="edit-version" checked={planVersion===1} onChange={()=>{setPlanVersion(1);setError('')}}/> Basic cut · v1</label><label><input type="radio" name="edit-version" checked={planVersion===2} disabled={!canUseV2} onChange={()=>{setPlanVersion(2);setError('')}}/> Professional timeline · v2</label></fieldset><small>{canUseV2?(hasRamp?'Captions and one 3–4 step speed ramp available.':'Captions available; this worker has not advertised speed ramps.'):'Professional creative features are unavailable on this worker. You can explicitly continue with Basic v1; no automatic downgrade.'}</small></>}</div>}
 {!plan&&(allAnalysed?<><p className={styles.micro}>Analysis is ready on the pinned worker. Retry planning without uploading footage again. Keep this tab open; files are available only until worker retention expires.</p><button className={styles.primary} disabled={!canRetryPlan} onClick={retryPlan}><Scissors size={16}/> Retry free edit plan (no upload)</button></>:<button className={styles.primary} disabled={!canPlan||Boolean(pinInfo&&!features?.editPlanVersions.includes(planVersion))} onClick={start}><Upload size={16}/> Analyse & plan edit</button>)}
 {uploaded.length>0&&<><h4>Actual worker observations</h4>{uploaded.map(item=><Analysis key={item.asset.id} item={item}/>)}</>}
 {(source||pinInfo)&&<button className={styles.subtle} disabled={Boolean(busy)} onClick={discard}><Trash2 size={14}/> Discard private edit</button>}
 {(pinInfo||lost||ambiguous)&&<button className={styles.subtle} disabled={Boolean(busy)} onClick={forget}>Clear local receipt (does not delete remote files)</button>}
 </section>
 <section className={styles.panel}><h3><span>02</span> Timeline & preview</h3>
 {plan?<><div className={styles.info}><strong>{seconds(duration(plan))} proposed timeline</strong><small>{model} · source only · {plan.version===2?'Professional v2':'Basic v1'}</small><p>{plan.rationale}</p></div>
 <p className={styles.micro}>Trim values in seconds; fade means fade to/from black. Source audio follows the selected clips and speed.</p>
 {plan.version===2&&<section className={styles.cueTimeline} aria-label="Source audio cues"><div><strong>Source audio cues</strong><small>Approximate energy onsets, not a verified beat grid.</small></div>{sourceObservation?.hasAudio&&sourceObservation.beatsMs.length?<><div className={styles.strip+' '+styles.energy} aria-hidden>{sourceObservation.beatsMs.map(t=><i key={t} style={{left:Math.min(100,t/sourceObservation.durationMs*100)+'%'}}/>)}</div><small>{sourceObservation.beatsMs.map(seconds).join(' · ')} · source clock</small></>:<small>{sourceObservation?.hasAudio?'No reliable onset candidates detected.':'Source has no audio.'} Manual trims remain available.</small>}</section>}
 {plan.segments.map((seg,i)=><fieldset className={styles.segment} key={i} disabled={locked||job?.mode==='final'&&job.status==='completed'}><legend>Clip {i+1}</legend><div className={styles.segmentInputs}>
 <label>Start (s)<input type="number" min="0" step=".001" value={seg.startMs/1000} onChange={e=>updateSegment(i,{startMs:Math.round(Number(e.target.value)*1000)})}/></label>
 <label>End (s)<input type="number" min=".3" step=".001" value={seg.endMs/1000} onChange={e=>updateSegment(i,{endMs:Math.round(Number(e.target.value)*1000)})}/></label>
 <label>{seg.speedRamp?'Base speed (replaced by ramp)':'Speed'}<select disabled={Boolean(seg.speedRamp)} value={seg.speed} onChange={e=>updateSegment(i,{speed:Number(e.target.value) as Speed})}>{speeds.map(v=><option key={v} value={v}>{v}×</option>)}</select></label>
 <label>Grade<select value={seg.grade} onChange={e=>updateSegment(i,{grade:e.target.value as Grade})}>{grades.map(v=><option key={v}>{v}</option>)}</select></label>
 <label>Transition<select value={seg.transition} onChange={e=>updateSegment(i,{transition:e.target.value as Segment['transition']})}><option value="cut">Cut</option><option value="fade">Fade to black</option></select></label></div>
 {plan.version===2&&sourceObservation?.hasAudio&&sourceObservation.beatsMs.length>0&&<div className={styles.snapRow}>{(['startMs','endMs'] as const).map(boundary=>{const cue=nearestCue(seg[boundary],sourceObservation.beatsMs);return <button key={boundary} type="button" className={styles.subtle} disabled={cue===undefined||cue===seg[boundary]} onClick={()=>snap(i,boundary)} title="Snap within ±0.15 seconds to the nearest source onset">Snap {boundary==='startMs'?'start':'end'}{cue!==undefined?' · '+seconds(cue):' · no nearby cue'}</button>})}</div>}
 {plan.version===2&&hasRamp&&<div className={styles.rampEditor}><label>Speed motion<select aria-label={'Speed motion clip '+(i+1)} value={seg.speedRamp?'custom':'constant'} disabled={!seg.speedRamp&&plan.segments.some((s,n)=>n!==i&&s.speedRamp)} onChange={e=>changeRamp(i,e.target.value)}><option value="constant">Constant speed</option>{seg.speedRamp&&<option value="custom">Custom {seg.speedRamp.length}-step ramp</option>}<option value="rise3">Rise · 3 steps</option><option value="fall3">Fall · 3 steps</option><option value="rise4">Rise · 4 steps</option><option value="fall4">Fall · 4 steps</option></select></label>{seg.speedRamp&&<><small>Discrete source subdivisions, not a continuous curve. Each source step ≥0.3s; speed must rise or fall monotonically.</small><div className={styles.rampSteps}>{rampSteps(seg).map((step,n)=><label key={n}>Step {n+1} · {seconds(step.endMs-step.startMs)}<select aria-label={'Clip '+(i+1)+' ramp step '+(n+1)} value={step.speed} onChange={e=>updateSegment(i,{speedRamp:seg.speedRamp!.map((speed,k)=>k===n?Number(e.target.value) as Speed:speed)})}>{speeds.map(v=><option key={v} value={v}>{v}×</option>)}</select></label>)}</div></>}</div>}
 <button className={styles.subtle} disabled={plan.segments.length<=1} onClick={()=>{invalidate();setPlan({...plan,segments:plan.segments.filter((_,n)=>n!==i)});}}>Remove clip {i+1}</button></fieldset>)}
 {plan.version===2&&<section className={styles.captions} aria-label="Output captions"><div className={styles.captionHeading}><div><strong>Output captions</strong><small>Suggested original copy, not a transcript. Timing follows the output clock · max {seconds(captionEndBound(plan))}.</small></div><button type="button" className={styles.subtle} disabled={locked||plan.captions.length>=maxCaptionCount(quality)||job?.mode==='final'&&job.status==='completed'} onClick={addCaption}>＋ Add</button></div>{plan.captions.map((caption,i)=><fieldset disabled={locked||job?.mode==='final'&&job.status==='completed'} key={i} className={styles.caption}><legend>Caption {i+1}</legend><label>Caption text<input aria-label={'Caption '+(i+1)+' text'} value={caption.text} maxLength={72} placeholder="Write short original copy" onChange={e=>updateCaption(i,{text:Array.from(e.target.value).slice(0,36).join('')})}/></label><small>{Array.from(caption.text).length}/36 characters · letters, numbers and basic punctuation</small><div className={styles.segmentInputs}><label>Start (s)<input aria-label={'Caption '+(i+1)+' start'} type="number" min="0" step=".001" value={caption.startMs/1000} onChange={e=>updateCaption(i,{startMs:Math.round(Number(e.target.value)*1000)})}/></label><label>End (s)<input aria-label={'Caption '+(i+1)+' end'} type="number" min=".4" step=".001" value={caption.endMs/1000} onChange={e=>updateCaption(i,{endMs:Math.round(Number(e.target.value)*1000)})}/></label></div><label>Style<select aria-label={'Caption '+(i+1)+' style'} value={caption.style} onChange={e=>updateCaption(i,{style:e.target.value as Caption['style']})}><option value="clean">Clean · restrained fade</option><option value="kinetic">Kinetic · short motion entrance</option></select></label><button type="button" className={styles.subtle} onClick={()=>replaceDraft({...plan,captions:plan.captions.filter((_,n)=>n!==i)})}>Remove caption {i+1}</button></fieldset>)}{!plan.captions.length&&<small>No captions proposed. Add original text only if it improves the edit.</small>}</section>}
 {!valid&&<p role="alert" className={styles.notice}>Use 1–{limits?.maxSegments??12} clips within the source, at least 0.3s each, and no more than {(limits?.maxOutputMs??30000)/1000}s total. {plan.version===2?'Captions must be ordered, non-overlapping, at least 0.4s, and within the output duration. Ramps require monotonic speeds and each source step at least 0.3s.':''}</p>}
 <button className={styles.primary} disabled={!valid||locked||lost||ambiguous||job?.mode==='final'&&job.status==='completed'} onClick={preview}><Clapperboard size={16}/> Render 360p preview</button></>:<div className={styles.placeholder}><Scissors size={30}/><strong>Your timeline will appear here.</strong><p>Actual video analysis first, then a bounded source-only cut list. Adjust it before rendering.</p></div>}
 <div className={styles.monitor}>{media?<video ref={videoRef} src={media} controls playsInline preload="metadata" aria-label={job?.mode==='final'?'Final edited video':'Edited video preview'}/>:<div className={styles.placeholder}><Film size={30}/><strong>No rendered output yet</strong><p>Preview at 360p-equivalent before exporting at {limits?.maxResolution??720}p-equivalent on the same worker.</p></div>}</div>
 {busy&&<p role="status" className={styles.notice}>{busy}…</p>}
 {job&&<div className={styles.info} aria-live="polite"><strong>{job.mode==='preview'?'Preview':'Final'} · {job.status}</strong><small>Worker: {pinInfo?workerName(pinInfo.workerId):'Not reported'} · Engine: {job.engine||'Not reported yet'}</small>{typeof job.progress==='number'&&Number.isFinite(job.progress)&&job.progress>=0&&job.progress<=100&&<progress aria-label="Worker-reported progress" value={job.progress} max={100}/>}
 {job.error&&<p>{job.error.slice(0,400)}</p>}{pending(job)&&<button className={styles.subtle} disabled={Boolean(busy)} onClick={cancel}>Cancel render</button>}</div>}
 {reviewHistory.length>0&&<div className={styles.info}><strong>Review history</strong>{reviewHistory.map((s,i)=><small key={i}>{s}</small>)}</div>}
 {review&&<div className={styles.info}><strong>Reviewer: {review.verdict==='pass'?'Pass':'Needs revision'}</strong><small>{reviewModel} · {visualConsent?'sampled-frame/metadata review':'metadata-only review'} · not a creative-quality guarantee</small><ul>{review.issues.map((s,i)=><li key={i}>{s}</li>)}</ul>{review.verdict==='revise'&&<label><input type="checkbox" checked={acceptIssues} onChange={e=>setAcceptIssues(e.target.checked)}/> I reviewed the preview and accept these issues.</label>}</div>}
 {job?.status==='completed'&&(!media||job.mode==='preview'&&!review)&&!busy&&!lost&&!ambiguous&&(job.mode==='final'||samePlan(plan,jobPlan.current))&&<button className={styles.subtle} onClick={retryReview}>Retry output / review</button>}
 {canFinal&&<button className={styles.primary} onClick={()=>void perform('Submitting final export',s=>submit(plan!,'final',s))}><Film size={16}/> Render {limits?.maxResolution??720}p final export</button>}
 {media&&job?.mode==='final'&&job.status==='completed'&&<a className={styles.primary} href={media} download="megan-reference-edit.mp4"><Download size={16}/> Download final MP4</a>}
 {media&&job?.mode==='final'&&job.status==='completed'&&<small>Download this result and add it in Manual edit for additional local cuts, captions or speed changes without AI credits.</small>}
 </section></div>}
 </div>;
}
