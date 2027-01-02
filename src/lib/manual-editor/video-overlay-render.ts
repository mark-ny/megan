/** A fixed native local frame cache avoids competing with the base decoder
 * during real-time export. Same sampled frames are used in preview and export.
 * Output source audio is deliberately silent; no remote inputs or uploads. */
import {videoCropGeometry} from './video-crop-geometry';
import {DEFAULT_CLIP_VISUAL,MAX_VIDEO_OVERLAY_MS,assetKind,videoOverlayDuration,type Project,type VideoOverlay} from './timeline';
import type {LocalAsset} from './media';
import {createChromaProcessor,chromaSettingsKey,type ChromaProcessor} from './chroma-key';
import {loadCreativeBloodKernel} from './creative-blood';
export const VIDEO_OVERLAY_FPS=24,VIDEO_OVERLAY_CACHE_BYTES=48*1024*1024,VIDEO_OVERLAY_LONG_EDGE=480;
export type VideoOverlayFrames={key:string;frames:ImageBitmap[];width:number;height:number;chromaEngine?:ChromaProcessor['engine']};
export function videoOverlayKey(layer:VideoOverlay){return [layer.assetId,layer.inMs,layer.outMs,...(layer.chromaKey?['chroma',chromaSettingsKey(layer.chromaKey)]:[])].join(':')}
export function videoOverlayFrameIndex(layer:VideoOverlay,outputMs:number,count:number):number{
 if(!Number.isFinite(outputMs)||count<1||outputMs<layer.startMs||outputMs>=layer.startMs+videoOverlayDuration(layer))return -1;
 return Math.min(count-1,Math.floor((outputMs-layer.startMs)*VIDEO_OVERLAY_FPS/1000));
}
export function videoOverlayCachePlan(width:number,height:number,durationMs:number){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>4096||height>4096||!Number.isSafeInteger(durationMs)||durationMs<100||durationMs>MAX_VIDEO_OVERLAY_MS)throw Error('Video overlay exceeds its native frame cache limits.');
 const count=Math.ceil(durationMs*VIDEO_OVERLAY_FPS/1000),scale=Math.min(1,VIDEO_OVERLAY_LONG_EDGE/Math.max(width,height),Math.sqrt(VIDEO_OVERLAY_CACHE_BYTES/(width*height*4*count)));
 return {count,width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale))};
}
export function disposeVideoOverlayFrames(cache?:VideoOverlayFrames|null){for(const frame of cache?.frames??[])frame.close()}
function check(signal:AbortSignal){if(signal.aborted)throw signal.reason??new DOMException('Video overlay preparation cancelled.','AbortError')}
function wait(video:HTMLVideoElement,event:string,signal:AbortSignal,trigger?:()=>void){
 return new Promise<void>((resolve,reject)=>{
  let timer:ReturnType<typeof setTimeout>,done=false;
  const finish=(error?:unknown)=>{if(done)return;done=true;clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener('error',bad);signal.removeEventListener('abort',aborted);if(error)reject(error);else resolve()};
  const ok=()=>finish(),bad=()=>finish(Error('Unable to decode a local video overlay.')),aborted=()=>finish(signal.reason??new DOMException('Cancelled','AbortError'));
  timer=setTimeout(()=>finish(Error('Local video overlay decoding timed out.')),8000);
  video.addEventListener(event,ok,{once:true});video.addEventListener('error',bad,{once:true});signal.addEventListener('abort',aborted,{once:true});
  try{check(signal);trigger?.()}catch(e){finish(e)}
 });
}
function snapshot(canvas:HTMLCanvasElement,signal:AbortSignal):Promise<ImageBitmap>{
 return new Promise((resolve,reject)=>{
  let done=false;const cancel=()=>{if(done)return;done=true;signal.removeEventListener('abort',cancel);reject(signal.reason??new DOMException('Cancelled','AbortError'))};
  signal.addEventListener('abort',cancel,{once:true});
  createImageBitmap(canvas).then(bitmap=>{if(done){bitmap.close();return}done=true;signal.removeEventListener('abort',cancel);resolve(bitmap)},error=>{if(done)return;done=true;signal.removeEventListener('abort',cancel);reject(error)});
  if(signal.aborted)cancel();
 });
}
/** Decode only the selected 0.1–6s trim. Max 144 bitmaps, nominal RGBA
 * aggregate <=48MiB; one native decoder at preparation, not while recording. */
export async function loadVideoOverlayFrames(project:Project,assets:ReadonlyMap<string,LocalAsset>,parent?:AbortSignal):Promise<VideoOverlayFrames|null>{
 const layer=project.videoOverlays?.[0];if(!layer||layer.hidden)return null;
 if(typeof createImageBitmap!=='function')throw Error('This browser cannot prepare native video overlays.');
 const asset=assets.get(layer.assetId);
 if(!asset||asset.meta.id!==layer.assetId||assetKind(asset.meta)!=='video'||!(asset.blob instanceof Blob)||asset.blob.type!==asset.meta.mime||asset.blob.size!==asset.meta.size)throw Error('Video overlay source is unavailable or changed.');
 const controller=new AbortController(),signal=controller.signal,abort=()=>controller.abort(parent?.reason??new DOMException('Cancelled','AbortError'));
 parent?.addEventListener('abort',abort,{once:true});if(parent?.aborted)abort();
 const deadline=setTimeout(()=>controller.abort(Error('Video overlay preparation exceeded 35 seconds. Shorten its trim.')),35000);
 const video=document.createElement('video'),canvas=document.createElement('canvas'),frames:ImageBitmap[]=[];let url='';
 video.muted=true;video.playsInline=true;video.preload='auto';
 try{
  check(signal);url=URL.createObjectURL(asset.blob);
  await wait(video,'loadeddata',signal,()=>{video.src=url;video.load()});
  const actual=video.duration*1000;
  if(!Number.isFinite(actual)||Math.abs(actual-asset.meta.durationMs)>100||video.videoWidth!==asset.meta.width||video.videoHeight!==asset.meta.height||layer.outMs>actual+1)throw Error('Video overlay native metadata does not match the selected trim.');
  const plan=videoOverlayCachePlan(video.videoWidth,video.videoHeight,videoOverlayDuration(layer));
  canvas.width=plan.width;canvas.height=plan.height;
  // Keyed frames cache their alpha once before preview/recording. The
  // ordinary opaque path retains its exact context and native draw.
  const ctx=canvas.getContext('2d',layer.chromaKey?{alpha:true,willReadFrequently:true}:{alpha:false});if(!ctx)throw Error('Video overlay canvas is unavailable.');
  let chroma:ChromaProcessor|undefined;
  if(layer.chromaKey){
   const kernel=await loadCreativeBloodKernel(signal).catch(()=>undefined);
   check(signal);
   chroma=createChromaProcessor(layer.chromaKey,kernel);
  }
  for(let i=0;i<plan.count;i++){
   check(signal);
   // Sample at the center of each output frame interval, never beyond trim.
   const at=(Math.min(layer.outMs-1,layer.inMs+(i+.5)*1000/VIDEO_OVERLAY_FPS))/1000;
   if(Math.abs(video.currentTime-at)>.001||video.seeking)await wait(video,'seeked',signal,()=>{video.currentTime=at});
   if(video.readyState<2||video.seeking||Math.abs(video.currentTime-at)>.08)throw Error('Video overlay trim could not be decoded accurately.');
   // A decoded video frame may already contain transparent pixels. Never
   // composite those against the prior keyed cache frame.
   if(chroma)ctx.clearRect(0,0,plan.width,plan.height);
   ctx.drawImage(video,0,0,plan.width,plan.height);
   if(chroma){const data=ctx.getImageData(0,0,plan.width,plan.height);chroma.apply(data.data);ctx.putImageData(data,0,0);}
   const bitmap=await snapshot(canvas,signal);
   if(signal.aborted){bitmap.close();check(signal)}
   frames.push(bitmap);
   if(i%8===7)await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
  check(signal);return {key:videoOverlayKey(layer),frames,width:plan.width,height:plan.height,...(chroma?{chromaEngine:chroma.engine}:{})};
 }catch(error){for(const frame of frames)frame.close();throw error}
 finally{clearTimeout(deadline);parent?.removeEventListener('abort',abort);video.pause();video.removeAttribute('src');video.load();if(url)URL.revokeObjectURL(url);canvas.width=0;canvas.height=0}
}
export function drawVideoOverlay(ctx:CanvasRenderingContext2D,project:Project,outputMs:number,cache?:VideoOverlayFrames|null){
 const layer=project.videoOverlays?.[0];if(!layer||layer.hidden||outputMs<layer.startMs||outputMs>=layer.startMs+videoOverlayDuration(layer))return;
 if(!cache||cache.key!==videoOverlayKey(layer))throw Error('Video overlay frames are not prepared.');
 const frame=cache.frames[videoOverlayFrameIndex(layer,outputMs,cache.frames.length)];if(!frame)throw Error('Video overlay frame is unavailable.');
 const v=layer.visual??DEFAULT_CLIP_VISUAL,{width:w,height:h}=ctx.canvas;
 const geometry=videoCropGeometry(layer.crop,v,frame.width,frame.height,w,h),fw=geometry.width,fh=geometry.height;
 ctx.save();
 try{ctx.translate(w*(.5+v.x),h*(.5+v.y));if(v.rotation)ctx.rotate(v.rotation*Math.PI/180);ctx.globalAlpha=v.opacity;
 if(v.brightness!==1||v.contrast!==1||v.saturation!==1){if(!('filter'in ctx))throw Error('Video overlay color adjustments unavailable.');ctx.filter='brightness('+v.brightness+') contrast('+v.contrast+') saturate('+v.saturation+')'}
 if(geometry.cropped)ctx.drawImage(frame,geometry.sx,geometry.sy,geometry.sw,geometry.sh,-fw/2,-fh/2,fw,fh);else ctx.drawImage(frame,-fw/2,-fh/2,fw,fh)}finally{ctx.restore()}
}
