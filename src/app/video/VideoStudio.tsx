'use client';
import {WorkspaceToolLink,useWorkspaceToolShell} from '@/components/WorkspaceToolShell';

import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowUpRight,Clapperboard,Download,Film,ImagePlus,KeyRound,RefreshCw,ShieldCheck,Sparkles,Upload,Video,X} from 'lucide-react';
import BrandIcon from '@/components/BrandIcon';
import MediaLibrary from '@/components/MediaLibrary';
import type {VideoInput,VideoModel} from '@/lib/video/catalog';
import type {PublicStatus} from '@/lib/video/service';
import type {SavedAssetUse} from '@/components/SavedAssetLibrary';
import type {PendingEditorAsset} from '@/lib/manual-editor/asset-attribution';
import {validProviderKey} from '@/lib/accounts/key-format';
import styles from './studio.module.css';
import dynamic from 'next/dynamic';
const OpenverseAssetFinder=dynamic(()=>import('@/components/OpenverseAssetFinder'),{loading:()=> <p role="status">Loading asset finder…</p>});
const ManualEditor=dynamic(()=>import('./ManualEditor'),{loading:()=> <p role="status">Loading manual editor…</p>});
const ReferenceEditor=dynamic(()=>import('./ReferenceEditor'),{loading:()=> <p role="status">Loading reference editor…</p>});

type AccountState={user:{id:string;email:string}|null;keys:{openrouter:boolean};configured:boolean};
type Quote={quote:string;expiresAt:number;model:string;estimatedCostUsd:number;duration:number;resolution:string;aspectRatio:string;referenceImage:boolean};
type Job={job:string;status:'pending';model:string;estimatedCostUsd:number};
const currency=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:4}).format(n);
const terminal=(status:string)=>['completed','failed','cancelled','expired'].includes(status);
class RequestFailure extends Error{constructor(message:string,readonly ambiguous=false){super(message)}}
async function request<T>(action:string,body:object):Promise<T>{
  let r:Response;
  try{r=await fetch('/api/video/'+action,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
  catch{throw new RequestFailure(action==='submit'?'Connection interrupted. Recover only the original confirmed quote.':'Connection interrupted. Try again.',action==='submit');}
  let data:Record<string,unknown>;
  try{data=await r.json();}catch{throw new RequestFailure('Invalid server response. Try again.',action==='submit');}
  if(!r.ok)throw new RequestFailure(typeof data.error==='string'?data.error:'Request failed.',data.ambiguous===true||action==='submit'&&r.status>=500);
  return data as T;
}
const stages:Record<string,string>={pending:'Queued',submitting:'Sending to provider',queued_at_provider:'Queued at provider',generating:'Rendering frames',in_progress:'Processing video',finalizing:'Finalizing video',completed:'Ready',failed:'Failed',cancelled:'Cancelled',expired:'Expired'};
export default function VideoStudio(){
  const shell=useWorkspaceToolShell();
  const [studioMode,setStudioMode]=useState<'generate'|'edit'|'assets'|'manual'>('generate');
  const [editOpened,setEditOpened]=useState(false);
  const [manualOpened,setManualOpened]=useState(false),[manualGuest,setManualGuest]=useState(false),[referenceStatus,setReferenceStatus]=useState<string|null>(null);
  const [assetsOpened,setAssetsOpened]=useState(false),[pendingAsset,setPendingAsset]=useState<PendingEditorAsset|null>(null);
  const [localAccount,setAccount]=useState<AccountState|null>(null),[models,setModels]=useState<VideoModel[]>([]),[modelId,setModelId]=useState(''),[prompt,setPrompt]=useState(''),[duration,setDuration]=useState(4),[resolution,setResolution]=useState('720p'),[ratio,setRatio]=useState('9:16'),[frame,setFrame]=useState(''),[frameName,setFrameName]=useState('');
  const [key,setKey]=useState(''),[useVault,setUseVault]=useState(true);
  const [quote,setQuote]=useState<Quote|null>(null),[ack,setAck]=useState(false),[job,setJob]=useState<Job|null>(null),[status,setStatus]=useState<PublicStatus|null>(null),[url,setUrl]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[catalogError,setCatalogError]=useState(''),[unresolved,setUnresolved]=useState(false),[restoredUnknown,setRestoredUnknown]=useState(false);
  const upload=useRef<HTMLInputElement>(null),objectUrl=useRef<string>(''),submitting=useRef(false),latestCall=useRef(0);
  const previewAbort=useRef<AbortController|null>(null);
  const mounted=useRef(false),paidVideo=useRef<HTMLVideoElement>(null);
  useEffect(()=>{if(studioMode!=='generate'||shell?.active===false)paidVideo.current?.pause();},[studioMode,shell?.active]);
  const account=shell?shell.account:localAccount;
  const editorScope=account?.user?.id??null,assetContext=useRef({scope:editorScope,ready:!!account,mode:studioMode,manualGuest,active:shell?.active!==false});
  assetContext.current={scope:editorScope,ready:!!account,mode:studioMode,manualGuest,active:shell?.active!==false};
  useEffect(()=>{setPendingAsset(p=>p&&p.scope!==editorScope?null:p)},[editorScope]);
  const clearPending=(requestId:string)=>setPendingAsset(p=>p?.requestId===requestId?null:p);
  const queueEditorAsset:SavedAssetUse=(file,asset,signal)=>{
    const current=assetContext.current;
    if(signal?.aborted||!current.ready||!current.active||current.mode!=='assets'||current.scope!==editorScope)throw Error('Sign-in or workspace changed. Start the asset transfer again.');
    if(current.manualGuest&&editorScope)throw Error('Your guest editor is separate. Save guest work, then switch to the account-scoped editor before using this asset.');
    if(pendingAsset&&!window.confirm('Replace the pending asset? Your current project remains unchanged.'))throw Error('Existing pending asset kept.');
    setPendingAsset({requestId:crypto.randomUUID(),scope:editorScope,file,asset});
    setManualOpened(true);setStudioMode('manual');
    return 'Asset ready in Manual edit. Choose a project or add it at the playhead.';
  };
  const model=models.find(m=>m.id===modelId);
  const canUseVault=Boolean(account?.user&&account.keys.openrouter);
  useEffect(()=>{if(shell&&account)setUseVault(Boolean(account.user&&account.keys.openrouter));},[shell?.account?.keys.openrouter]);
  const credentialReady=account!==null&&(canUseVault&&useVault||validProviderKey('openrouter',key.trim()));
  const scopedStorage=account?'megan-video-v1:'+ (account.user?.id||'guest'):null;
  const locked=Boolean(busy||job||unresolved||restoredUnknown);
  const input:VideoInput={model:modelId,prompt:prompt.trim(),duration,resolution,aspectRatio:ratio,...(frame?{frame}:{})};
  const valid=Boolean(model&&prompt.trim()&&model.durations.includes(duration)&&model.resolutions.includes(resolution)&&model.ratios.includes(ratio)&&(!model.requiresFrame||frame)&&(!frame||model.firstFrame));
  const identity=useCallback(()=>({accountId:account?.user?.id??null,...(canUseVault&&useVault?{}:{apiKey:key.trim()})}),[account,canUseVault,useVault,key]);
  const storageWrite=useCallback((value:object|null)=>{if(!scopedStorage)return;try{if(value===null)sessionStorage.removeItem(scopedStorage);else sessionStorage.setItem(scopedStorage,JSON.stringify(value));}catch{}},[scopedStorage]);
  function selectModel(list:VideoModel[],id:string){
    const m=list.find(x=>x.id===id);if(!m)return;
    setModelId(id);setDuration(m.durations.includes(4)?4:m.durations[0]);
    setResolution(m.resolutions.includes('720p')?'720p':m.resolutions[0]);setRatio(m.ratios.includes('9:16')?'9:16':m.ratios[0]);
    if(!m.firstFrame){++latestCall.current;setFrame('');setFrameName('');}
  }
  const loadCatalog=useCallback(async()=>{
    setCatalogError('');
    try{
      const r=await fetch('/api/video/models',{cache:'no-store'}),data=await r.json();
      if(!r.ok||!Array.isArray(data.models)||!data.models.length)throw Error(data.error||'No models with verified prices are available.');
      const list=data.models as VideoModel[];setModels(list);
      const defaultId=list.find(m=>m.id==='google/veo-3.1-lite')?.id||list[0].id;selectModel(list,defaultId);
    }catch(e){setModels([]);setCatalogError(e instanceof Error?e.message:'Live pricing unavailable.');}
  },[]);
  useEffect(()=>{mounted.current=true;if(!shell)fetch('/api/account',{cache:'no-store'}).then(r=>r.json()).then(a=>{setAccount(a);setUseVault(Boolean(a.user&&a.keys?.openrouter));}).catch(()=>{setError('Account status unavailable. Refresh before submitting.');});return()=>{mounted.current=false;++latestCall.current;previewAbort.current?.abort();if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);};},[loadCatalog]);
  useEffect(()=>{if(studioMode==='generate'&&!models.length&&!catalogError&&shell?.active!==false)void loadCatalog();},[studioMode,shell?.active,models.length,catalogError,loadCatalog]);
  useEffect(()=>{
    if(!scopedStorage)return;
    try{
      const raw=sessionStorage.getItem(scopedStorage);if(!raw)return;
      const value=JSON.parse(raw);
      if(value.pending===true){setRestoredUnknown(true);return;}
      if(typeof value.job?.job==='string'&&value.job.job.length<4096&&typeof value.job.model==='string'&&typeof value.job.estimatedCostUsd==='number')setJob(value.job);
    }catch{/* restricted storage */}
  },[scopedStorage]);
  useEffect(()=>{if(!unresolved){setQuote(null);setAck(false);}},[prompt,modelId,duration,resolution,ratio,frame,key,useVault,unresolved]);
  // Each poll is a new short request. Rendering stays on OpenRouter even when the tab closes.
  useEffect(()=>{
    if(!job||!credentialReady||shell?.active===false||studioMode!=='generate')return;
    let stopped=false,timer:ReturnType<typeof setTimeout>;
    const tick=async()=>{
      let nextWait=15_000;
      try{
        const next=await request<PublicStatus>('status',{...identity(),job:job.job});
        if(stopped)return;
        setStatus(next);setError('');
        if(terminal(next.status))return;
      }catch(e){if(stopped)return;setError(e instanceof Error?e.message:'Cannot poll status.');nextWait=30_000;}
      if(!stopped)timer=setTimeout(tick,nextWait);
    };
    void tick();return()=>{stopped=true;clearTimeout(timer)};
  },[job,credentialReady,identity,shell?.active,studioMode]);
  const readUpload=async(file:File|undefined)=>{
    if(!file)return;setError('');
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1_500_000){setError('Upload PNG, JPEG or WebP under 1.5 MB.');return;}
    const sequence=++latestCall.current;
    try{
      const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file)});
      if(mounted.current&&sequence===latestCall.current){setFrame(data);setFrameName(file.name)}
    }catch{if(mounted.current&&sequence===latestCall.current)setError('The image could not be read.');}
  };
  const review=async()=>{
    if(locked||!valid||!credentialReady)return;
    setBusy('quote');setError('');setAck(false);
    try{setQuote(await request<Quote>('quote',{...identity(),input}));}catch(e){setError(e instanceof Error?e.message:'Quote unavailable.');}finally{setBusy('');}
  };
  const submit=async()=>{
    if(!quote||(!ack&&!unresolved)||!credentialReady||submitting.current||job||restoredUnknown||busy)return;
    if(Date.now()>=quote.expiresAt){setError(unresolved?'Recovery quote expired. Check OpenRouter Activity before submitting again.':'Quote expired. Review a fresh estimate.');if(!unresolved)setQuote(null);return;}
    submitting.current=true;setBusy('submit');setError('');
    // Mark outcome uncertain before sending; a tab refresh cannot accidentally erase that warning.
    storageWrite({pending:true});
    try{
      const receipt=await request<Job>('submit',{...identity(),input,quote:quote.quote,confirmed:true});
      if(typeof receipt.job!=='string')throw new RequestFailure('Job receipt unavailable. Recover the original quote.',true);
      storageWrite({job:receipt});setJob(receipt);setStatus(null);setUnresolved(false);setQuote(null);setAck(false);
    }catch(e){
      const unknown=e instanceof RequestFailure&&e.ambiguous;
      if(unknown||unresolved){setUnresolved(true);storageWrite({pending:true});}
      else {storageWrite(null);setUnresolved(false);setQuote(null);setAck(false);}
      setError(e instanceof Error?e.message:'Cannot submit. Review OpenRouter Activity.');
    }finally{submitting.current=false;setBusy('');}
  };
  const preview=async()=>{
    if(!status?.downloadable||!job||busy||!credentialReady)return;
    setBusy('preview');setError('');
    const controller=new AbortController();previewAbort.current=controller;
    try{
      const r=await fetch('/api/video/download',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...identity(),job:job.job}),signal:controller.signal});
      if(!r.ok){const e=await r.json().catch(()=>({}));throw Error(e.error||'Download unavailable. Retry this job.');}
      if(r.headers.get('content-type')?.split(';')[0]!=='video/mp4')throw Error('The provider did not deliver an MP4.');
      const media=await r.blob();if(!media.size||media.size>64*1024*1024)throw Error('Video is unavailable within the studio limit.');
      if(!mounted.current||controller.signal.aborted)return;
      if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
      objectUrl.current=URL.createObjectURL(media);setUrl(objectUrl.current);
    }catch(e){if(mounted.current&&!controller.signal.aborted)setError(e instanceof Error?e.message:'Unable to load video.');}finally{if(previewAbort.current===controller)previewAbort.current=null;if(mounted.current)setBusy('');}
  };
  const reset=()=>{
    if((unresolved||restoredUnknown||job&&(!status||!terminal(status.status)))&&!window.confirm('Only clears the local receipt. It does not cancel the provider job or reverse charges. Check OpenRouter Activity first. Clear this receipt?'))return;
    if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
    objectUrl.current='';setUrl('');setJob(null);setQuote(null);setAck(false);setStatus(null);setError('');setUnresolved(false);setRestoredUnknown(false);storageWrite(null);
  };
  return <div className={'megan-document '+styles.studio}>
    <header className="document-nav"><WorkspaceToolLink className="document-brand" href="/"><BrandIcon/> Megan.</WorkspaceToolLink><WorkspaceToolLink className="document-cta" href="/workspace"><ArrowLeft size={14}/> Workspace</WorkspaceToolLink></header>
    <main className={styles.wrapper}>
      <div className={styles.modeSelector} role="group" aria-label="Video Studio mode"><button type="button" aria-pressed={studioMode==='generate'} onClick={()=>setStudioMode('generate')}>Generate video</button><button type="button" aria-pressed={studioMode==='edit'} onClick={()=>{setEditOpened(true);setStudioMode('edit');}}>Edit with references</button><button type="button" aria-pressed={studioMode==='manual'} onClick={()=>{setManualOpened(true);setStudioMode('manual')}}>Manual edit</button><button type="button" aria-pressed={studioMode==='assets'} onClick={()=>{setAssetsOpened(true);setStudioMode('assets')}}>Find assets / SFX</button></div>
      {studioMode!=='generate'&&job&&<p className={styles.micro} role="status">Generation · last checked {stages[status?.stage||status?.status||'pending']||'Pending'}. Open Generate video to refresh; switching tabs does not cancel the provider job.</p>}
      {studioMode!=='edit'&&referenceStatus&&<p className={styles.micro} role="status">Reference edit · last checked {referenceStatus}. Open Edit with references to refresh; switching tabs does not cancel the render.</p>}
      {studioMode==='manual'&&manualGuest&&account?.user&&<button className={styles.textButton} onClick={()=>{if(window.confirm('Switch to your account editor? Save the guest project on this device before switching if needed.'))setManualGuest(false)}}>Switch to account-scoped editor</button>}
      <div hidden={studioMode!=='manual'}>{manualOpened&&(account||manualGuest?<ManualEditor key={manualGuest?'isolated-guest':account?.user?.id??'guest'} accountId={manualGuest?null:account?.user?.id??null} active={studioMode==='manual'&&shell?.active!==false} pendingAsset={pendingAsset} onClearPending={clearPending}/>:<div role="status"><p>Checking the device storage scope…</p><button className={styles.textButton} onClick={()=>setManualGuest(true)}>Open isolated guest editor instead</button></div>)}</div>
      <div hidden={studioMode!=='edit'}>{editOpened&&<ReferenceEditor key={account?.user?.id||'guest'} accountId={account?.user?.id||null} keyAvailable={canUseVault} active={studioMode==='edit'&&shell?.active!==false} onJobStatus={setReferenceStatus}/>}</div>
      <div hidden={studioMode!=='assets'}>{assetsOpened&&<OpenverseAssetFinder key={account?.user?.id||'guest'} accountId={account?.user?.id||null} initialKind="audio" active={studioMode==='assets'&&shell?.active!==false} onUseAsset={queueEditorAsset}/>}</div>
      <div hidden={studioMode!=='generate'}><div className={styles.hero}>
        <div><div className={styles.kicker}><span/> CREATIVE WORKSPACE / MOTION</div><h1>Video<br className={styles.break}/> Studio<span>.</span></h1><p>Turn an idea or still image into a moving scene. Real model output, real-time provider status, and your own credits.</p></div>
        <div className={styles.heroBadge}><Clapperboard size={25}/><div><strong>OpenRouter Video</strong><small>LIVE MODEL PRICING · SILENT CLIPS</small></div></div>
      </div>
      <div className={styles.grid} data-workspace-columns>
        <section className={styles.panel}>
          <div className={styles.heading}><span className={styles.index}>01 / SCENE</span><span className={styles.tag}><ShieldCheck size={13}/> Paid generation</span></div>
          <fieldset disabled={locked} className={styles.form}>
            <label htmlFor="vs-model">Model</label><select id="vs-model" value={modelId} onChange={e=>selectModel(models,e.target.value)}><option value="" disabled>Select a live-priced model</option>{models.map(m=><option key={m.id} value={m.id}>{m.name}{m.requiresFrame?' — image required':''}</option>)}</select>
            {catalogError?<p role="alert" className={styles.error}>{catalogError}</p>:<p className={styles.micro}>Only models with supported silent output and verified live pricing are shown.</p>}
            <button type="button" className={styles.textButton} onClick={()=>void loadCatalog()}><RefreshCw size={13}/> Refresh model pricing</button>
            <label htmlFor="vs-prompt">Describe the shot <span>{prompt.length}/2000</span></label>
            <textarea id="vs-prompt" rows={5} value={prompt} maxLength={2000} onChange={e=>setPrompt(e.target.value)} placeholder="A slow cinematic camera move through a futuristic glass gallery, midnight lighting, soft volumetric haze..."/>
            <div className={styles.controls}>
              <div><label htmlFor="vs-duration">Duration</label><select id="vs-duration" value={duration} onChange={e=>setDuration(Number(e.target.value))}>{model?.durations.map(d=><option key={d} value={d}>{d} sec</option>)}</select></div>
              <div><label htmlFor="vs-res">Resolution</label><select id="vs-res" value={resolution} onChange={e=>setResolution(e.target.value)}>{model?.resolutions.map(r=><option key={r}>{r}</option>)}</select></div>
              <div><label htmlFor="vs-ratio">Format</label><select id="vs-ratio" value={ratio} onChange={e=>setRatio(e.target.value)}>{model?.ratios.map(r=><option key={r}>{r}</option>)}</select></div>
            </div>
            <div className={styles.upload}>
              <input ref={upload} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e=>void readUpload(e.target.files?.[0])}/>
              {frame?<div className={styles.frame}><img alt="Reference first frame" src={frame}/><div><strong>{frameName}</strong><p>Starting frame</p></div><button type="button" aria-label="Remove reference image" onClick={()=>{latestCall.current++;setFrame('');setFrameName('');if(upload.current)upload.current.value='';}}><X size={16}/></button></div>:<button type="button" className={styles.uploadButton} disabled={!model?.firstFrame} onClick={()=>upload.current?.click()}><ImagePlus size={21}/><div><strong>{model?.requiresFrame?'Upload required first frame':'Add a first frame'}</strong><small>{model?.firstFrame?'PNG / JPEG / WebP · 1.5 MB max':'Unavailable on this model'}</small></div><Upload size={15}/></button>}
            </div>
          </fieldset>
          <div className={styles.credentials}>
            <div className={styles.heading}><span><KeyRound size={14}/> Your connection</span>{canUseVault&&<span className={styles.tag}>Vault available</span>}</div>
            {canUseVault&&<label className={styles.check}><input type="checkbox" checked={useVault} disabled={Boolean(busy)||unresolved} onChange={e=>setUseVault(e.target.checked)}/> Use my encrypted saved OpenRouter key</label>}
            {(!canUseVault||!useVault)&&<><label htmlFor="vs-key">OpenRouter key (this tab only)</label><input id="vs-key" value={key} onChange={e=>setKey(e.target.value)} type="password" disabled={Boolean(busy)||unresolved} placeholder="sk-or-v1-…" autoComplete="off" maxLength={220}/><p className={styles.micro}>Never saved by Video Studio. <WorkspaceToolLink href="/workspace?connections=1">Connections</WorkspaceToolLink> can save one encrypted OpenRouter key across both media studios.</p></>}
            <p className={styles.micro}><WorkspaceToolLink href="/workspace?connections=1">Manage saved API keys in Connections ↗</WorkspaceToolLink></p>
            <p className={styles.micro}>Your prompt and optional image are sent to OpenRouter/model provider only after confirmation. Generated clips request no sound.</p>
          </div>
          <button className={styles.primary} type="button" disabled={locked||!valid||!credentialReady} onClick={()=>void review()}><Sparkles size={17}/>{busy==='quote'?'Checking live price…':'Review generation cost'}<ArrowUpRight size={17}/></button>
          {quote&&<div className={styles.quote} role="region" aria-label="Paid generation confirmation"><div className={styles.quotePrice}><span>Estimated total (USD)</span><strong>{currency(quote.estimatedCostUsd)}</strong></div><p>{quote.model} · {quote.duration}s · {quote.resolution} · {quote.aspectRatio} · {quote.referenceImage?'first-frame image':'text prompt'} · silent</p><p>One paid OpenRouter job. Actual provider charge or credit hold can differ from the estimate; even failed moderation can incur charges. If a provider key is linked in OpenRouter, its billing may be separate. Quote valid for 10 minutes.</p>
          {!unresolved&&<label className={styles.check}><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)} disabled={busy==='submit'}/> I authorize this one generation with my own credits and accept the estimated charge.</label>}
          {unresolved&&<p className={styles.warning}>Provider outcome is unknown. Recover only this identical quote to avoid starting a second billable job. If expired, check Activity.</p>}
          <button className={styles.primary} disabled={busy!==''||(!ack&&!unresolved)||!credentialReady} onClick={()=>void submit()}>{busy==='submit'?'Sending confirmed job…':unresolved?'Recover original submission':'Confirm paid generation'}</button></div>}
          {error&&<p role="alert" className={styles.error}>{error}</p>}
        </section>
        <section className={styles.panel+' '+styles.output}>
          <div className={styles.heading}><span className={styles.index}>02 / OUTPUT</span><span className={styles.tag}><Film size={13}/> MP4</span></div>
          <div className={styles.monitor}>
            {url?<video ref={paidVideo} src={url} controls playsInline preload="metadata" aria-label="Generated video preview"/>:<div className={styles.empty}><div className={styles.frameMark}><Video size={34}/></div><h2>{status?.status==='completed'?'Your scene is ready':job?'Awaiting provider output':'The next scene starts here.'}</h2><p>{job?'Video generation can take several minutes. You can leave this tab open while it renders.':'Compose a shot, verify its price, and confirm generation. Real video appears here.'}</p></div>}
          </div>
          {job&&<div className={styles.job} aria-live="polite"><div className={styles.jobTop}><span>{stages[status?.stage||status?.status||'pending']||'Working'}</span><span>{status?.progress!=null?Math.round(status.progress)+'%':status?.status==='completed'?'COMPLETE':'PROVIDER STATUS'}</span></div>
            {status?.progress!=null&&<progress value={status.progress} max={100} aria-label="Provider-reported progress"/>}
            <div className={styles.bill}><span>Estimate</span><strong>{currency(job.estimatedCostUsd)}</strong></div>
            <div className={styles.bill}><span>Reported cost</span><strong>{status?.finalCostUsd!=null?currency(status.finalCostUsd):'Pending / unknown'}{status?.byok?' + provider billing':''}</strong></div>
            {status?.expiresAt&&<p className={styles.micro}>Provider storage expires {new Date(status.expiresAt).toLocaleString()}. Download soon.</p>}
            {status&&terminal(status.status)&&status.status!=='completed'&&<p className={styles.warning}>Provider ended this job. Check OpenRouter Activity before any retry; we cannot assume no charge.</p>}
            {!credentialReady&&<p className={styles.warning}>Reconnect the same key to resume polling this receipt.</p>}
            {status?.downloadable&&!url&&<button className={styles.primary} disabled={Boolean(busy)||!credentialReady} onClick={()=>void preview()}>{busy==='preview'?'Loading MP4…':'Load generated video'}<Download size={16}/></button>}
            {url&&<a className={styles.primary} href={url} download="megan-video.mp4"><Download size={16}/> Download MP4</a>}
            {url&&<p className={styles.micro}>Want to refine this yourself? Download the MP4, then add it in Manual edit. No further AI credits required.</p>}
            <button type="button" className={styles.textButton} disabled={Boolean(busy)} onClick={reset}>{status&&terminal(status.status)?'Start another scene':'Clear local receipt (does not cancel provider)'}</button></div>}
          {restoredUnknown&&<div className={styles.job}><p className={styles.warning}>A previous paid submission may still be running. Its input was not retained after reload. Check OpenRouter Activity before you make another.</p><button className={styles.textButton} onClick={reset}>Clear warning after checking Activity</button></div>}
          {unresolved&&!job&&<button className={styles.textButton} disabled={Boolean(busy)} onClick={reset}>Clear unresolved receipt after checking Activity</button>}
          {account?.user&&<MediaLibrary key={account.user.id} accountId={account.user.id} kind="video" videoJob={canUseVault&&useVault?job?.job:undefined} disabled={Boolean(busy)} restoreDisabled={Boolean(job||unresolved||restoredUnknown||!canUseVault)} onRestore={receipt=>{
            if(job||unresolved||restoredUnknown||busy||!canUseVault)return;
            const restored:Job={job:receipt.job,status:'pending',model:receipt.model,estimatedCostUsd:receipt.estimatedCostUsd};
            setUseVault(true);setStatus(null);setError('');setQuote(null);setAck(false);storageWrite({job:restored});setJob(restored);
          }}/>}
          <div className={styles.footer}><a href="https://openrouter.ai/activity" target="_blank" rel="noreferrer">OpenRouter Activity <ArrowUpRight size={12}/></a><a href="https://openrouter.ai/docs/api_reference/videos" target="_blank" rel="noreferrer">Provider billing &amp; retention <ArrowUpRight size={12}/></a></div>
          <p className={styles.micro}>No free video models are available through this provider. Your credits, your generation. No automatic paid retries. Account receipts are metadata only, not stored media.</p>
        </section>
      </div></div>
    </main>
  </div>
}
