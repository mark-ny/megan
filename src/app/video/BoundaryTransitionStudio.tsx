'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import BoundaryTransitionDraftControls from './BoundaryTransitionDraftControls';
import {createBoundaryEditDocument,createBoundaryState,parseBoundaryEditDocument,verifyBoundarySourceDigests,type BoundaryState} from '@/lib/manual-editor/boundary-edit-document';
import {planBoundaryOfflineFrames,renderBoundaryOfflineFrame} from '@/lib/manual-editor/boundary-offline-adapter';
import {manualDimensions} from '@/lib/manual-editor/export';
import {offlineTimingSupport} from '@/lib/manual-editor/offline/support';
import {type BoundaryTransitionRecipe} from '@/lib/manual-editor/creative-transition';
import {type Project} from '@/lib/manual-editor/timeline';
import type {LocalAsset} from '@/lib/manual-editor/media';
import styles from './manual-editor.module.css';

type Props={active:boolean;project:Project;assets:readonly LocalAsset[];initialRecipe?:BoundaryTransitionRecipe;onClose:()=>void};
type Output={url:string;durationMs:number;frames:number;overlapFrames:number};
const message=(e:unknown)=>e instanceof Error?e.message:'Boundary operation failed.';
const delay=(ms:number,signal:AbortSignal)=>new Promise<void>((resolve,reject)=>{
 const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},ms);
 const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(signal.reason??new DOMException('Cancelled.','AbortError'))};
 signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
});
function downloadJson(text:string){
 const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),anchor=document.createElement('a');
 try{anchor.href=url;anchor.download='megan-boundary-draft.json';anchor.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
}
/** Explicit isolated draft. Ordinary editor is suspended by parent while
 * mounted. No base edit, existing project library record, or source changes. */
export default function BoundaryTransitionStudio({active,project,assets,initialRecipe,onClose}:Props){
 const local=useMemo(()=>new Map(assets.map(a=>[a.meta.id,a])),[assets]),metadata=useMemo(()=>assets.map(a=>a.meta),[assets]);
 const [state,setState]=useState<BoundaryState|null>(null),[hashes,setHashes]=useState<ReadonlyMap<string,string>|null>(null);
 const [busy,setBusy]=useState('Preparing verified sources'),[error,setError]=useState(''),[status,setStatus]=useState('Preparing the independent draft.'),[index,setIndex]=useState(0),[progress,setProgress]=useState(0),[output,setOutput]=useState<Output|null>(null);
 const [supported,setSupported]=useState<ReturnType<typeof offlineTimingSupport>|null>(null);
 const canvas=useRef<HTMLCanvasElement>(null),operation=useRef<AbortController|null>(null),mounted=useRef(false),outputUrl=useRef(''),savedRecipe=useRef('[]');
 function releaseOutput(){if(outputUrl.current)URL.revokeObjectURL(outputUrl.current);outputUrl.current=''}
 useEffect(()=>{
  mounted.current=true;const ctrl=new AbortController();operation.current=ctrl;setBusy('Preparing verified sources');
  setSupported(offlineTimingSupport());
  (async()=>{try{
   const verified=await verifyBoundarySourceDigests(project,local,ctrl.signal),base=createBoundaryEditDocument(project,metadata,verified),doc=initialRecipe?{...base,recipe:initialRecipe}:base;
   if(!ctrl.signal.aborted&&mounted.current){setHashes(verified);setState(createBoundaryState(doc,metadata,verified));setStatus(initialRecipe?'Previewed template overlap draft ready. Save its JSON to retain it.':'Independent draft ready. Choose an adjacent cut.')}
  }catch(e){if(mounted.current&&!ctrl.signal.aborted){setError(message(e));setStatus('The original edit is unchanged.')}}
  finally{if(operation.current===ctrl){operation.current=null;if(mounted.current)setBusy('')}}})();
  const hide=()=>{if(document.hidden)operation.current?.abort(Error('Boundary work stopped when tab was hidden.'))};
  const leave=()=>operation.current?.abort();document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',leave);
  return()=>{mounted.current=false;ctrl.abort();operation.current?.abort();operation.current=null;releaseOutput();document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',leave)};
 },[project,local,metadata,initialRecipe]);
 useEffect(()=>{if(!active&&state)operation.current?.abort()},[active,state]);
 const plan=useMemo(()=>{if(!state?.document.recipe.transitions.length||!hashes)return null;return planBoundaryOfflineFrames(state.document,metadata,hashes)},[state,hashes,metadata]);
 const {width,height}=manualDimensions(project.aspect,360);
 function change(next:BoundaryState){
  if(operation.current)return;setState(next);setIndex(0);setError('');setStatus('Draft changed. Preview or export the new overlap clock.');releaseOutput();setOutput(null);const ctx=canvas.current?.getContext('2d');if(ctx){ctx.fillStyle='#000';ctx.fillRect(0,0,width,height)}
 }
 async function runPreview(play:boolean){
  if(operation.current||!active||!plan||!supported?.supported||document.hidden)return;
  const ctrl=new AbortController();operation.current=ctrl;setBusy(play?'Playing authored preview':'Decoding selected frame');setError('');setProgress(0);
  let provider:Awaited<ReturnType<typeof import('@/lib/manual-editor/boundary-native-provider').createNativeBoundaryFrameProvider>>|undefined;
  try{
   const [{createNativeBoundaryFrameProvider},{loadTransitionBloodKernel}]=await Promise.all([import('@/lib/manual-editor/boundary-native-provider'),import('@/lib/manual-editor/transition-blood')]);
   const kernel=await loadTransitionBloodKernel(ctrl.signal);provider=await createNativeBoundaryFrameProvider(plan.document,local,ctrl.signal);
   const ctx=canvas.current?.getContext('2d',{alpha:false});if(!ctx)throw Error('Boundary preview canvas unavailable.');
   const start=index,end=play?plan.frames.length:index+1;
   for(let i=start;i<end;i++){
    ctrl.signal.throwIfAborted();const begin=performance.now(),frame=plan.frames[i],engine=await renderBoundaryOfflineFrame(ctx,frame,provider,ctrl.signal,kernel);
    if(mounted.current&&!ctrl.signal.aborted){setIndex(i);setProgress((i-start+1)/(end-start));setStatus(engine==='blood'?'Actual Blood transition rendered.':'Verified local source frame rendered.')}
    if(play&&i+1<end)await delay(Math.max(0,frame.durationUs/1000-(performance.now()-begin)),ctrl.signal);
   }
  }catch(e){if(mounted.current){if(ctrl.signal.aborted)setStatus('Preview stopped. Draft and original unchanged.');else setError(message(e))}}
  finally{provider?.dispose();if(operation.current===ctrl){operation.current=null;if(mounted.current)setBusy('')}}
 }
 async function runExport(){
  if(operation.current||!active||!plan||!supported?.supported||document.hidden)return;
  const ctrl=new AbortController();operation.current=ctrl;setBusy('Encoding and verifying transition draft');setError('');setProgress(0);
  try{
   const {exportBoundaryDraft}=await import('@/lib/manual-editor/boundary-export');
   const result=await exportBoundaryDraft(plan.document,local,{signal:ctrl.signal,onProgress:f=>{if(mounted.current&&!ctrl.signal.aborted)setProgress(f)}});
   if(!mounted.current||ctrl.signal.aborted)return;
   releaseOutput();const url=URL.createObjectURL(result.blob);outputUrl.current=url;setOutput({url,durationMs:result.durationMs,frames:result.videoFrames,overlapFrames:result.bloodFrames});setStatus('Verified local WebM ready. Review playback before sharing.');
  }catch(e){if(mounted.current){if(ctrl.signal.aborted)setStatus('Export cancelled. Draft and original unchanged.');else setError(message(e))}}
  finally{if(operation.current===ctrl){operation.current=null;if(mounted.current)setBusy('')}}
 }
 async function openDraft(file?:File){
  if(!file||operation.current||!active||!hashes||!state)return;
  const ctrl=new AbortController();operation.current=ctrl;setBusy('Reading draft');setError('');
  try{
   if(file.size>96000)throw Error('Draft JSON exceeds 96 KB.');
   const text=await file.text();ctrl.signal.throwIfAborted();
   const doc=parseBoundaryEditDocument(text,metadata,hashes);
   if(JSON.stringify(doc.base)!==JSON.stringify(state.document.base))throw Error('This draft belongs to a different base edit. Open its unchanged original project first.');
   if(mounted.current){setState(createBoundaryState(doc,metadata,hashes));savedRecipe.current=JSON.stringify(doc.recipe.transitions);setIndex(0);releaseOutput();setOutput(null);const ctx=canvas.current?.getContext('2d');if(ctx){ctx.fillStyle='#000';ctx.fillRect(0,0,width,height)}setStatus('Saved independent transition draft reopened.')}
  }catch(e){if(mounted.current&&!ctrl.signal.aborted)setError(message(e))}
  finally{if(operation.current===ctrl){operation.current=null;if(mounted.current)setBusy('')}}
 }
 const activeFrame=plan?.frames[index];
 return <section className={styles.editor} aria-label="Boundary transition studio">
  <div className={styles.panel}><button type="button" onClick={()=>{if(state&&JSON.stringify(state.document.recipe.transitions)!==savedRecipe.current&&!window.confirm('Close this separate draft? Save its JSON first to keep the unsaved transition changes.'))return;operation.current?.abort();onClose()}}>← Return to original edit</button><h2>Boundary transitions</h2>
   <p>Separate local draft. Original timeline and media are unchanged. This initial mode requires every base clip muted, no captions or independent layers, and native sources up to 1080p. Export is 360p WebM with verified digital silence.</p>
   <p className={styles.micro}>Two-source preview may play at available decoder speed. The authored frame clock is the same for preview and export. No AI credit, worker or media upload.</p>
   {error&&<p role="alert">{error}</p>}{status&&<p role="status">{status}</p>}
   {busy&&<><progress max={1} value={progress}/><button type="button" onClick={()=>operation.current?.abort()}>Cancel boundary work</button><small>{busy}</small></>}
  </div>
  {state&&hashes&&<div className={styles.panel}>
   <BoundaryTransitionDraftControls state={state} assets={metadata} hashes={hashes} disabled={!!busy||!active} onState={change} onSave={text=>{downloadJson(text);savedRecipe.current=JSON.stringify(state.document.recipe.transitions)}} onError={e=>setError(message(e))} renderer={supported?.supported?{preview:()=>void runPreview(false),export:()=>void runExport()}:undefined}/>
   <label>Open saved transition draft<input type="file" accept=".json,application/json" aria-label="Open saved transition draft" disabled={!!busy||!active} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void openDraft(file)}}/></label>
   {!supported?.supported&&<p>{supported&&!supported.supported?supported.reason:'Checking native renderer support.'}</p>}
  </div>}
  <section className={styles.panel} aria-label="Transition preview"><canvas ref={canvas} width={width} height={height} aria-label="Composited boundary frame" style={{width:'100%',maxWidth:640,background:'#000',display:'block'}}/>
   <label>Transition frame {activeFrame?index+1:0}/{plan?.frames.length??0} · {activeFrame?(activeFrame.timestampUs/1e6).toFixed(3):'0.000'}s
    <input type="range" aria-label="Transition preview frame" min={0} max={Math.max(0,(plan?.frames.length??1)-1)} step={1} value={Math.min(index,Math.max(0,(plan?.frames.length??1)-1))} disabled={!!busy||!active||!plan} onChange={e=>setIndex(Number(e.target.value))}/>
   </label><button type="button" disabled={!!busy||!active||!plan||!supported?.supported} onClick={()=>void runPreview(false)}>Render selected frame</button><button type="button" disabled={!!busy||!active||!plan||!supported?.supported} onClick={()=>void runPreview(true)}>Play authored preview</button>
  </section>
  {output&&<section className={styles.panel} aria-label="Transition output"><video src={output.url} controls playsInline style={{width:'100%',maxWidth:640}}/><p>{(output.durationMs/1000).toFixed(3)}s · {output.frames} verified frames · {output.overlapFrames} Blood overlap frames</p><a href={output.url} download="megan-boundary-transition.webm">Download transition WebM</a></section>}
 </section>;
}
