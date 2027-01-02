/** Candidate dual native decoder. It is intentionally not mounted in the
 * production editor. Bound native output to 360p; both source surfaces are
 * verified opaque frames composed using the existing visual path. */
import {drawManualFrame,manualDimensions} from './export';
import {validateBoundaryEditDocument,verifyBoundarySourceDigests,type BoundaryEditDocument} from './boundary-edit-document';
import type {BoundaryFrameProvider,BoundarySourceFrameRequest,CompleteBoundarySurface} from './boundary-offline-adapter';
import type {LocalAsset} from './media';
type Slot={video:HTMLVideoElement;canvas:HTMLCanvasElement;ctx:CanvasRenderingContext2D;assetId:string;url:string};
export type NativeBoundaryFrameProvider=BoundaryFrameProvider&{dispose:()=>void;width:number;height:number};
function bounded<T>(p:Promise<T>,signal:AbortSignal,label:string,ms=8000):Promise<T>{
 return new Promise((resolve,reject)=>{
  let done=false;
  const finish=(error?:unknown,value?:T)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);error?reject(error):resolve(value as T)};
  const cancel=()=>finish(signal.reason??new DOMException('Cancelled','AbortError')),timer=setTimeout(()=>finish(Error(label+' timed out.')),ms);
  signal.addEventListener('abort',cancel,{once:true});p.then(v=>finish(undefined,v),finish);if(signal.aborted)cancel();
 });
}
function event(video:HTMLVideoElement,name:string,signal:AbortSignal,trigger?:()=>void){
 return new Promise<void>((resolve,reject)=>{
  let done=false;
  const finish=(error?:unknown)=>{if(done)return;done=true;clearTimeout(timer);video.removeEventListener(name,ok);video.removeEventListener('error',bad);signal.removeEventListener('abort',cancel);error?reject(error):resolve()};
  const ok=()=>finish(),bad=()=>finish(Error('Native transition source decode failed.')),cancel=()=>finish(signal.reason??new DOMException('Cancelled','AbortError')),timer=setTimeout(()=>finish(Error('Native transition '+name+' timed out.')),8000);
  video.addEventListener(name,ok,{once:true});video.addEventListener('error',bad,{once:true});signal.addEventListener('abort',cancel,{once:true});
  if(signal.aborted){cancel();return}try{trigger?.()}catch(e){finish(e)}
 });
}
async function warm(video:HTMLVideoElement,signal:AbortSignal){
 let callback=0;try{const first=new Promise<void>(resolve=>{callback=video.requestVideoFrameCallback(()=>resolve())});await Promise.all([bounded(video.play(),signal,'Native decoder warmup'),bounded(first,signal,'Presented source frame',5000)])}
 finally{if(callback)video.cancelVideoFrameCallback(callback);video.pause()}
}
function makeSlot(width:number,height:number):Slot{
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Native opaque canvas unavailable.');
 const video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='auto';video.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none;z-index:-1';
 document.body.append(video);return {video,canvas,ctx,assetId:'',url:''};
}
function disposeSlot(s:Slot){s.video.pause();s.video.removeAttribute('src');s.video.load();s.video.remove();if(s.url)URL.revokeObjectURL(s.url);s.url='';s.canvas.width=0;s.canvas.height=0}
/** Source metadata/digest verification is mandatory. Decoder/seek failures
 * close the provider, never reuse incomplete source surfaces. The native
 * owner serializes preview/export work, cancels and disposes on unmount. */
export async function createNativeBoundaryFrameProvider(input:BoundaryEditDocument,sourceAssets:ReadonlyMap<string,LocalAsset>,lifetime?:AbortSignal):Promise<NativeBoundaryFrameProvider>{
 if(typeof document==='undefined'||typeof VideoFrame==='undefined'||typeof HTMLVideoElement==='undefined'||typeof HTMLVideoElement.prototype.requestVideoFrameCallback!=='function'||typeof AbortSignal.any!=='function')throw Error('Browser cannot verify two native decoded frames.');
 lifetime?.throwIfAborted();
 const local=new Map([...sourceAssets].map(([id,a])=>[id,{...a,meta:{...a.meta}}]));
 const hashes=await verifyBoundarySourceDigests(input.base,local,lifetime);
 const doc=validateBoundaryEditDocument(input,[...local.values()].map(a=>a.meta),hashes);
 if(!doc.recipe.transitions.length)throw Error('Apply a transition first.');
 if(doc.sources.some(s=>s.width>1920||s.height>1920||s.width*s.height>2073600))throw Error('Initial transition decoding supports up to 1080p native source rasters.');
 const {width,height}=manualDimensions(doc.base.aspect,360),sources=new Map(doc.sources.map(s=>[s.assetId,s]));
 const controller=new AbortController(),slots:Partial<Record<'primary'|'secondary',Slot>>={};let disposed=false,busy=false;
 const dispose=()=>{if(disposed)return;disposed=true;controller.abort();lifetime?.removeEventListener('abort',dispose);for(const s of Object.values(slots))if(s)disposeSlot(s)};
 try{slots.primary=makeSlot(width,height);slots.secondary=makeSlot(width,height);lifetime?.addEventListener('abort',dispose,{once:true});if(lifetime?.aborted){dispose();lifetime.throwIfAborted()}}catch(e){dispose();throw e}
 async function decode(r:BoundarySourceFrameRequest,slotName:'primary'|'secondary',requestSignal:AbortSignal):Promise<CompleteBoundarySurface>{
  if(disposed)throw Error('Native transition decoder is closed.');requestSignal.throwIfAborted();if(busy)throw Error('Previous transition seek still active.');
  const slot=slots[slotName],clip=doc.base.clips[r.clipIndex],source=sources.get(r.assetId),asset=local.get(r.assetId);
  if(!slot||!clip||!source||!asset||JSON.stringify(clip)!==JSON.stringify(r.clip)||JSON.stringify(source)!==JSON.stringify(r.source)||clip.assetId!==r.assetId||!Number.isFinite(r.localMs)||r.localMs<0||r.sourceMs!==clip.inMs+r.localMs*clip.speed||r.sourceMs<clip.inMs||r.sourceMs>=clip.outMs||!Number.isSafeInteger(r.timestampUs)||r.timestampUs<0)throw Error('Native transition request differs from verified source.');
  const signal=AbortSignal.any([controller.signal,requestSignal]);busy=true;
  try{
   signal.throwIfAborted();
   if(slot.assetId!==r.assetId){
    slot.video.pause();slot.video.removeAttribute('src');slot.video.load();if(slot.url)URL.revokeObjectURL(slot.url);slot.url=URL.createObjectURL(asset.blob);slot.assetId='';
    await event(slot.video,'loadedmetadata',signal,()=>{slot.video.src=slot.url;slot.video.load()});
    if(slot.video.videoWidth!==source.width||slot.video.videoHeight!==source.height||!Number.isFinite(slot.video.duration)||Math.abs(slot.video.duration*1000-source.durationMs)>120)throw Error('Native source metadata differs from verified bytes.');
    await warm(slot.video,signal);slot.assetId=r.assetId;
   }
   const at=r.sourceMs/1000;
   if(Math.abs(slot.video.currentTime-at)>.0001||slot.video.seeking)await event(slot.video,'seeked',signal,()=>{slot.video.currentTime=at});
   if(slot.video.readyState<2)await event(slot.video,'loadeddata',signal);
   signal.throwIfAborted();const seekTimeMs=slot.video.currentTime*1000;
   if(slot.video.seeking||slot.video.readyState<2||!Number.isFinite(seekTimeMs)||Math.abs(seekTimeMs-r.sourceMs)>80||seekTimeMs<clip.inMs||seekTimeMs>=clip.outMs)throw Error('Native decoder did not reach scheduled trim.');
   // Construction verifies a decodable current source frame. This timestamp
   // is the authored output clock, not a measured native source PTS.
   const frame=new VideoFrame(slot.video,{timestamp:r.timestampUs});frame.close();signal.throwIfAborted();
   drawManualFrame(slot.ctx,slot.video,{version:1,name:doc.base.name,aspect:doc.base.aspect,clips:[clip],captions:[]},r.localMs);
   signal.throwIfAborted();return {surface:slot.canvas,assetId:source.assetId,clipId:clip.id,sha256:source.sha256,seekTimeMs,complete:true};
  }catch(e){dispose();throw e}finally{busy=false}
 }
 return {decode,dispose,width,height};
}
