/** Browser-only overlay and audio preparation. All media originates from the
 * selected local Blob; stored object URLs and remote URLs are never trusted.
 * Time is measured on the edited output clock, not source video milliseconds. */
import {audioTrackAudible,audioVolumeAt,audioFadeAt,AUDIO_VOLUME_TICKS} from './audio-volume-keyframes';
import {audioTrackDuration,audioTrackRate,assetKind,DEFAULT_CLIP_VISUAL,projectDuration,MAX_USED_IMAGE_PIXELS,MAX_USED_AUDIO_SOURCE_MS,MAX_AUDIO_SOURCE_DURATION_MS,MAX_TRACK_ASSET_BYTES,type AudioTrack,type ImageOverlay,type Project} from './timeline';
import {inspectStillRaster,type LocalAsset} from './media';
import {motionVisualAt} from './motion-keyframes';
import {imageOverlayGeometry} from './image-overlay-geometry';

export type OverlayImages=ReadonlyMap<string,ImageBitmap>;
type TrackBuffers=ReadonlyMap<string,AudioBuffer>;
const MAX_PCM_BYTES=80*1024*1024;
const TIMEOUT_MS=15_000;
function aborted(signal?:AbortSignal):never{
 throw signal?.reason instanceof Error?signal.reason:new DOMException('Local track preparation cancelled.','AbortError');
}
function check(signal?:AbortSignal){if(signal?.aborted)aborted(signal);}
function bounded<T>(promise:Promise<T>,signal:AbortSignal|undefined,label:string,disposeLate?:(value:T)=>void):Promise<T>{
 return new Promise((resolve,reject)=>{
  let done=false;
  const clean=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel)};
  const rejectOnce=(error:unknown)=>{if(done)return;done=true;clean();reject(error)};
  const cancel=()=>{try{aborted(signal)}catch(e){rejectOnce(e)}};
  const timer=setTimeout(()=>rejectOnce(Error(label+' timed out.')),TIMEOUT_MS);
  signal?.addEventListener('abort',cancel,{once:true});
  promise.then(value=>{if(done){disposeLate?.(value);return}done=true;clean();resolve(value)},rejectOnce);
  if(signal?.aborted)cancel();
 });
}
function localAsset(assets:ReadonlyMap<string,LocalAsset>,id:string,kind:'audio'|'image'):LocalAsset{
 const asset=assets.get(id);
 if(!asset||asset.meta.id!==id||assetKind(asset.meta)!==kind||!(asset.blob instanceof Blob)||
   asset.blob.type!==asset.meta.mime||asset.blob.size!==asset.meta.size||asset.blob.size<=0||asset.blob.size>MAX_TRACK_ASSET_BYTES)
  throw Error('A selected local '+kind+' file is missing or changed. Reattach its original bytes.');
 return asset;
}
export function disposeOverlayImages(images:OverlayImages){for(const image of images.values())image.close();}
/** Freeze each still image at its decoded first frame. ImageBitmap is shared
 * by scrub and export, and is disposed on scope change or abort. */
export async function loadOverlayImages(project:Project,assets:ReadonlyMap<string,LocalAsset>,signal?:AbortSignal):Promise<Map<string,ImageBitmap>>{
 check(signal);
 const ids=[...new Set((project.overlays??[]).filter(t=>!t.hidden).map(t=>t.assetId))],images=new Map<string,ImageBitmap>();
 if(!ids.length)return images;
 if(typeof createImageBitmap!=='function')throw Error('This browser cannot decode still-image overlays. Use a compatible browser.');
 const sources=ids.map(id=>localAsset(assets,id,'image'));
 if(sources.reduce((sum,a)=>sum+a.meta.width*a.meta.height,0)>MAX_USED_IMAGE_PIXELS)throw Error('Selected image overlays exceed the decoded image memory budget.');
 try{
  for(const a of sources){
   check(signal);
   const inspected=inspectStillRaster(new Uint8Array(await bounded(a.blob.arrayBuffer(),signal,'Local image bytes')),a.meta.mime);
   const native=a.meta.width===inspected.width&&a.meta.height===inspected.height,rotated=a.meta.mime==='image/jpeg'&&a.meta.width===inspected.height&&a.meta.height===inspected.width;
   if(!native&&!rotated)throw Error('Image header dimensions differ from the selected local image.');
   check(signal);
   const image=await bounded(createImageBitmap(a.blob),signal,'Local image decoding',bitmap=>bitmap.close());
   if(signal?.aborted){image.close();aborted(signal)}
   if(image.width!==a.meta.width||image.height!==a.meta.height||image.width*image.height>MAX_USED_IMAGE_PIXELS){image.close();throw Error('Decoded image dimensions differ from the selected local image.')}
   images.set(a.meta.id,image);
  }
  return images;
 }catch(error){disposeOverlayImages(images);throw error}
}
/** Same coordinate transform semantics as the existing source video, with
 * deterministic z-order (array order), half-open time spans, below captions. */
function drawOverlay(ctx:CanvasRenderingContext2D,image:ImageBitmap,overlay:ImageOverlay){
 const {width:w,height:h}=ctx.canvas,visual=overlay.visual??DEFAULT_CLIP_VISUAL;
 const g=imageOverlayGeometry(overlay,image.width,image.height,w,h);
 ctx.save();
 try{
  ctx.translate(g.cx,g.cy);
  if(g.rotation)ctx.rotate(g.rotation*Math.PI/180);
  ctx.globalAlpha=visual.opacity;
  if(visual.brightness!==1||visual.contrast!==1||visual.saturation!==1){
   if(!('filter' in ctx))throw Error('This browser does not support image color adjustments.');
   ctx.filter='brightness('+visual.brightness+') contrast('+visual.contrast+') saturate('+visual.saturation+')';
  }
  // The uncropped form preserves the legacy exact draw path.
  if(g.sx===0&&g.sy===0&&g.sw===image.width&&g.sh===image.height)ctx.drawImage(image,-g.width/2,-g.height/2,g.width,g.height);
  else ctx.drawImage(image,g.sx,g.sy,g.sw,g.sh,-g.width/2,-g.height/2,g.width,g.height);
 }finally{ctx.restore()}
}
export function drawImageOverlays(ctx:CanvasRenderingContext2D,project:Project,outputMs:number,images?:OverlayImages){
 for(const overlay of project.overlays??[]){
  if(overlay.hidden||outputMs<overlay.startMs||outputMs>=overlay.endMs)continue;
  const image=images?.get(overlay.assetId);
  if(!image||image.width<=0||image.height<=0)throw Error('A selected image overlay is not decoded.');
  drawOverlay(ctx,image,{...overlay,visual:motionVisualAt(overlay.visual??DEFAULT_CLIP_VISUAL,overlay.motionKeys,outputMs-overlay.startMs,overlay.endMs-overlay.startMs)});
 }
}

/** Probe actual local metadata before decoding PCM, not just a stored duration. */
async function observeAudioDuration(asset:LocalAsset,signal?:AbortSignal):Promise<number>{
 check(signal);
 if(typeof document==='undefined')throw Error('Local audio playback is unavailable.');
 const element=document.createElement('audio'),url=URL.createObjectURL(asset.blob);
 element.preload='metadata';
 try{
  const media=new Promise<number>((resolve,reject)=>{
   element.onloadedmetadata=()=>resolve(element.duration*1000);
   element.onerror=()=>reject(Error('The browser could not decode the selected audio file.'));
   element.src=url;element.load();
  });
  const actual=await bounded(media,signal,'Local audio metadata');
  if(!Number.isFinite(actual)||actual<100||actual>MAX_AUDIO_SOURCE_DURATION_MS+1||Math.abs(actual-asset.meta.durationMs)>100)
   throw Error('Decoded audio duration differs from the selected source or exceeds 120 seconds.');
  return actual;
 }finally{element.onloadedmetadata=null;element.onerror=null;element.pause();element.removeAttribute('src');element.load();URL.revokeObjectURL(url)}
}
/** Decode only audio assets referenced by independent tracks, sequentially,
 * with preflight aggregate metadata limits and actual decoded PCM byte limit. */
export async function loadTrackAudio(project:Project,assets:ReadonlyMap<string,LocalAsset>,context:AudioContext,signal?:AbortSignal):Promise<Map<string,AudioBuffer>>{
 check(signal);
 const ids=[...new Set((project.audioTracks??[]).filter(audioTrackAudible).map(t=>t.assetId))],buffers=new Map<string,AudioBuffer>();
 if(!ids.length)return buffers;
 const sources=ids.map(id=>localAsset(assets,id,'audio'));
 if(sources.reduce((sum,a)=>sum+a.meta.durationMs,0)>MAX_USED_AUDIO_SOURCE_MS)throw Error('Selected audio tracks exceed the decoded audio memory budget.');
 if(context.sampleRate>96000||context.sampleRate<8000)throw Error('Unsupported local audio sample rate.');
 let bytes=0,observedMs=0;
 try{
  for(const asset of sources){
   const actual=await observeAudioDuration(asset,signal);observedMs+=actual;
   if(observedMs>MAX_USED_AUDIO_SOURCE_MS+8||bytes+Math.ceil(actual/1000*context.sampleRate)*2*4>MAX_PCM_BYTES)
    throw Error('Selected audio tracks exceed the decoded PCM memory budget.');
   const data=await bounded(asset.blob.arrayBuffer(),signal,'Local audio bytes');
   check(signal);
   const buffer=await bounded(context.decodeAudioData(data),signal,'Local audio decoding');
   const duration=buffer.duration*1000;
   if(!Number.isFinite(duration)||duration<100||duration>MAX_AUDIO_SOURCE_DURATION_MS+100||
      Math.abs(duration-asset.meta.durationMs)>120||buffer.numberOfChannels<1||buffer.numberOfChannels>2)
    throw Error('Use a browser-decodable mono or stereo audio file with a verified duration.');
   bytes+=buffer.length*buffer.numberOfChannels*4;
   if(bytes>MAX_PCM_BYTES)throw Error('Selected audio tracks exceed the decoded PCM memory budget.');
   // Some compressed containers include encoder padding in HTMLMedia duration
   // which native gapless PCM decoding removes. The verified <=120 ms
   // discrepancy is nominal silence, not a reason to lose an otherwise valid
   // full-duration trim. The scheduler bounds playback to available samples.
   check(signal);buffers.set(asset.meta.id,buffer);
  }
  return buffers;
 }catch(error){buffers.clear();throw error}
}

export type AudioSchedule={assetId:string;whenMs:number;sourceMs:number;durationMs:number;rate:number;gainPoints:ReadonlyArray<{atMs:number;gain:number}>;fadePoints?:ReadonlyArray<{atMs:number;gain:number}>};
/** Compute a half-open intersected interval and an envelope, including the
 * correct gain when playback resumes inside a fade. All times are ms relative
 * to outputStart except sourceMs, which indexes the decoded audio file. */
export function planTrackAudio(track:AudioTrack,outputStart:number,outputEnd:number):AudioSchedule|null{
 const trackEnd=track.startMs+audioTrackDuration(track),rate=audioTrackRate(track);
 const start=Math.max(track.startMs,outputStart),end=Math.min(trackEnd,outputEnd);
 if(end<=start||!audioTrackAudible(track))return null;
 const fadeAt=(t:number)=>audioFadeAt(track,t-track.startMs);
 const times=[start,track.startMs+track.fadeInMs,trackEnd-track.fadeOutMs,end]
  .filter(t=>t>=start&&t<=end).sort((a,b)=>a-b);
 const unique=times.filter((t,i)=>i===0||t!==times[i-1]);
 const base={assetId:track.assetId,whenMs:start-outputStart,sourceMs:track.inMs+(start-track.startMs)*rate,durationMs:end-start,rate};
 if(!track.volumeKeys?.length)return {...base,gainPoints:unique.map(t=>({atMs:t-outputStart,gain:track.volume*fadeAt(t)}))};
 const keyTimes=[start,...track.volumeKeys.map(k=>track.startMs+k.at/AUDIO_VOLUME_TICKS*audioTrackDuration(track)),end]
  .filter(t=>t>=start&&t<=end).sort((a,b)=>a-b).filter((t,i,a)=>i===0||t!==a[i-1]);
 return {...base,gainPoints:keyTimes.map(t=>({atMs:t-outputStart,gain:audioVolumeAt(track,t-track.startMs)})),fadePoints:unique.map(t=>({atMs:t-outputStart,gain:fadeAt(t)}))};

}
export type TrackMix={dispose:()=>void};
/** Schedule every intersecting independent track against one WebAudio clock.
 * Buffer sources free themselves once ended; dispose also stops pending nodes
 * on pause, seeks, export cancel and account change. */
export function scheduleTrackAudio(context:AudioContext,destination:AudioNode,tracks:readonly AudioTrack[],buffers:TrackBuffers,outputStart:number,outputEnd:number,clock=context.currentTime):TrackMix{
 const nodes: {source:AudioBufferSourceNode;gain:GainNode;fade?:GainNode}[]=[];
 let disposed=false;
 const dispose=()=>{
  if(disposed)return;disposed=true;
  for(const {source,gain,fade} of nodes){try{source.stop()}catch{/* already ended */}try{source.disconnect();gain.disconnect();fade?.disconnect()}catch{/* released */}}
  nodes.length=0;
 };
 try{
  for(const track of tracks){
   const plan=planTrackAudio(track,outputStart,outputEnd);if(!plan)continue;
   const buffer=buffers.get(plan.assetId);if(!buffer)throw Error('A selected audio track is not decoded.');
   const sourceOffset=plan.sourceMs/1000,available=Math.min(plan.durationMs/1000*plan.rate,(track.outMs-plan.sourceMs)/1000,buffer.duration-sourceOffset);
   if(available<=0)continue; // verified encoder-padding tail is silent
   const source=context.createBufferSource(),gain=context.createGain(),fade=plan.fadePoints?context.createGain():undefined;
   nodes.push({source,gain,fade});source.buffer=buffer;source.connect(gain);
   if(fade){gain.connect(fade);fade.connect(destination)}else gain.connect(destination);
   const begin=clock+plan.whenMs/1000;
   // The duration argument is measured in source-buffer seconds, not played seconds.
   source.playbackRate.setValueAtTime(plan.rate,begin);
   gain.gain.setValueAtTime(plan.gainPoints[0].gain,clock+plan.gainPoints[0].atMs/1000);
   for(const point of plan.gainPoints.slice(1))gain.gain.linearRampToValueAtTime(point.gain,clock+point.atMs/1000);
   if(fade&&plan.fadePoints){fade.gain.setValueAtTime(plan.fadePoints[0].gain,clock+plan.fadePoints[0].atMs/1000);for(const point of plan.fadePoints.slice(1))fade.gain.linearRampToValueAtTime(point.gain,clock+point.atMs/1000);}
   source.start(begin,sourceOffset,available);
  }
  return {dispose};
 }catch(error){dispose();throw error}
}
export type ManualTrackPreview={sync:(outputMs:number,segmentEndMs:number)=>void;pause:()=>void;dispose:()=>void};
/** Explicit play gesture must call this before any await. Preview starts only
 * when the base decoded video advances, and stops/resyncs between seeks and
 * clips. A scrub alone never creates an AudioContext or starts sound. */
export async function createManualTrackPreview(project:Project,assets:ReadonlyMap<string,LocalAsset>,signal?:AbortSignal):Promise<ManualTrackPreview|null>{
 check(signal);
 if(!(project.audioTracks??[]).some(audioTrackAudible))return null;
 if(typeof AudioContext==='undefined')throw Error('Independent local audio preview is unavailable in this browser.');
 const context=new AudioContext();
 let closed=false,mix:TrackMix|null=null,anchor:number|null=null,anchorClock=0,limit=0,decoded:Map<string,AudioBuffer>|undefined;
 const pause=()=>{mix?.dispose();mix=null;anchor=null};
 const dispose=()=>{if(closed)return;closed=true;pause();decoded?.clear();signal?.removeEventListener('abort',dispose);if(context.state!=='closed')void context.close().catch(()=>{})};
 signal?.addEventListener('abort',dispose,{once:true});
 try{
  // Call resume immediately, in the user's Play action.
  await bounded(context.resume(),signal,'Local audio preview start');
  if(context.state!=='running')throw Error('Independent audio preview requires a foreground Play action.');
  const buffers=await loadTrackAudio(project,assets,context,signal);decoded=buffers;
  if(closed||signal?.aborted){buffers.clear();aborted(signal)}
  const sync=(outputMs:number,segmentEndMs:number)=>{
   if(closed||!Number.isFinite(outputMs)||!Number.isFinite(segmentEndMs)||segmentEndMs<=outputMs){pause();return}
   if(context.state!=='running'){pause();return}
   const now=context.currentTime;
   // Keep one clock while the actual video advances. Reschedule rather than
   // allowing a stalled/seeking base decoder to leave independent sound playing.
   if(anchor!==null&&limit===segmentEndMs&&Math.abs(outputMs-(anchor+(now-anchorClock)*1000))<=70)return;
   pause();anchor=outputMs;anchorClock=now;limit=segmentEndMs;
   mix=scheduleTrackAudio(context,context.destination,project.audioTracks??[],buffers,outputMs,Math.min(segmentEndMs,projectDuration(project)),now);
  };
  return {sync,pause,dispose};
 }catch(error){dispose();throw error}
}
