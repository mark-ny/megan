/** Advanced-timing local-only WebCodecs export: no real-time fallback. */
import {offlineTimingSupport} from './support';
import {planFrames,planAudioSamples,sampleSourceFrameCenter,type VideoFramePlan} from './plan';
import {inspectAudioPresence} from './audio-presence';
import {muxOfflineWebM,OFFLINE_MAX_OUTPUT_BYTES,type EncodedVideoPacket,type EncodedOpusPacket} from './webm';
import {check,bounded,waitMedia,warmVideo,seekPresentedFrame,attachedVideo} from './native';
import {validateProject,type Project} from '../timeline';
import {audioTrackAudible} from '../audio-volume-keyframes';
import {validateStoredAssets,inspectMedia,disposeMedia,type LocalAsset} from '../media';
import {drawManualFrame,manualDimensions,type ManualExportResult} from '../export';
import {loadOverlayImages,disposeOverlayImages,loadTrackAudio,scheduleTrackAudio,type OverlayImages} from '../track-render';
import {loadVideoOverlayFrames,disposeVideoOverlayFrames,type VideoOverlayFrames} from '../video-overlay-render';
const MAX_PCM=80*1024*1024;
type Options={signal?:AbortSignal;onProgress?:(fraction:number)=>void;acceptPitchChange:boolean};
/** Shared deterministic packet encoder. Callers supply only the trusted
 * renderer callback, never project-supplied code. Same native config,
 * authored clock/packet checks and keyframe cadence for both edit modes. */
export async function encodeOfflineFrames<T extends VideoFramePlan>(plan:readonly T[],width:number,height:number,signal:AbortSignal,report:(f:number)=>void,draw:(ctx:CanvasRenderingContext2D,frame:T)=>Promise<void>,prepare?:()=>Promise<void>){
 const config:VideoEncoderConfig={codec:'vp8',width,height,framerate:24,bitrate:1300000,latencyMode:'realtime',hardwareAcceleration:'prefer-software'};
 if(!(await bounded(VideoEncoder.isConfigSupported(config),signal,'Native VP8 capability')).supported)throw Error('Native VP8 encoding unavailable.');
 const want=new Map(plan.map(f=>[f.timestampUs,f])),out=new Map<number,EncodedVideoPacket>();let fatal:unknown,total=0;
 const encoder=new VideoEncoder({output:chunk=>{if(fatal)return;try{const f=want.get(chunk.timestamp);if(!f||out.has(chunk.timestamp)||chunk.duration!==null&&Math.abs(chunk.duration-f.durationUs)>1||chunk.byteLength<1||total+chunk.byteLength>OFFLINE_MAX_OUTPUT_BYTES-1048576)throw Error('Native VP8 packet exceeds authored frame clock or byte cap.');const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);total+=data.length;out.set(f.timestampUs,{timestampUs:f.timestampUs,durationUs:f.durationUs,key:chunk.type==='key',data})}catch(e){fatal=e}},error:e=>{fatal=e}});
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d',{alpha:false});if(!ctx){encoder.close();throw Error('Canvas unavailable.')}
 try{
  if(prepare)await prepare();encoder.configure(config);
  for(let i=0;i<plan.length;i++){
   check(signal);if(fatal)throw fatal;const f=plan[i];
   await draw(ctx,f);check(signal);if(fatal)throw fatal;
   const frame=new VideoFrame(canvas,{timestamp:f.timestampUs,duration:f.durationUs});try{encoder.encode(frame,{keyFrame:i%24===0})}finally{frame.close()}
   if(i%12===11||i===plan.length-1){await bounded(encoder.flush(),signal,'Native VP8 batch');if(fatal)throw fatal;report((i+1)/plan.length)}
  }
  return plan.map(f=>{const p=out.get(f.timestampUs);if(!p)throw Error('Native VP8 lost an authored frame.');return p});
 }finally{if(encoder.state!=='closed')encoder.close();canvas.width=0;canvas.height=0}
}
async function encodeVideo(project:Project,assets:ReadonlyMap<string,LocalAsset>,plan:readonly VideoFramePlan[],width:number,height:number,signal:AbortSignal,report:(f:number)=>void){
 let source:HTMLVideoElement|undefined,url='',current='',images:OverlayImages|undefined,overlay:VideoOverlayFrames|null=null;
 try{
  return await encodeOfflineFrames(plan,width,height,signal,report,async(ctx,f)=>{
   if(!source)throw Error('Original native video is unavailable.');const video=source;
   if(current!==f.assetId){
    video.pause();video.removeAttribute('src');video.load();if(url)URL.revokeObjectURL(url);
    const a=assets.get(f.assetId);if(!a)throw Error('Original video missing.');url=URL.createObjectURL(a.blob);
    await waitMedia(video,'loadedmetadata',signal,()=>{video.src=url;video.load()});
    if(video.videoWidth!==a.meta.width||video.videoHeight!==a.meta.height||!Number.isFinite(video.duration)||Math.abs(video.duration*1000-a.meta.durationMs)>120)throw Error('Original source changed since import.');
    await warmVideo(video,signal);current=f.assetId;
   }
   await seekPresentedFrame(video,sampleSourceFrameCenter(f,project.clips),signal);const native=new VideoFrame(video,{timestamp:f.timestampUs});native.close();
   drawManualFrame(ctx,video,project,f.timestampUs/1000,images,overlay);
  },async()=>{source=attachedVideo();images=await loadOverlayImages(project,assets,signal);overlay=await loadVideoOverlayFrames(project,assets,signal)});
 }finally{if(images)disposeOverlayImages(images);disposeVideoOverlayFrames(overlay);if(source){source.pause();source.removeAttribute('src');source.load();source.remove()}if(url)URL.revokeObjectURL(url)}
}
async function renderPCM(project:Project,assets:ReadonlyMap<string,LocalAsset>,samples:ReturnType<typeof planAudioSamples>,signal:AbortSignal){
 const context=new OfflineAudioContext(2,samples.length,48000),decoded=new Map<string,AudioBuffer>();
 const ids=new Set(project.clips.filter(c=>c.volume>0).map(c=>c.assetId));let budget=0;
 for(const id of ids){
  check(signal);const a=assets.get(id);if(!a)throw Error('Original source missing.');
  const data=await bounded(a.blob.arrayBuffer(),signal,'Read source bytes'),presence=inspectAudioPresence(new Uint8Array(data),a.meta.mime);
  if(presence==='absent')continue;if(presence==='unknown')throw Error('Cannot verify audio track metadata. Convert this original video to supported local MP4/WebM first.');
  if(a.meta.durationMs>120000||budget+Math.ceil(a.meta.durationMs*48*2*4)>MAX_PCM)throw Error('Original source exceeds local PCM budget.');
  const buffer=await bounded(context.decodeAudioData(data),signal,'Decode actual source audio');
  if(buffer.sampleRate!==48000||buffer.numberOfChannels>2||buffer.numberOfChannels<1||Math.abs(buffer.duration*1000-a.meta.durationMs)>120)throw Error('Decoded source audio differs from inspected media.');
  budget+=buffer.length*buffer.numberOfChannels*4;if(budget>MAX_PCM)throw Error('Source PCM budget exceeded.');decoded.set(id,buffer);
 }
 const nodes:AudioBufferSourceNode[]=[];let mix:ReturnType<typeof scheduleTrackAudio>|undefined,extra:Map<string,AudioBuffer>|undefined;
 try{
  for(const r of samples.ranges){const b=decoded.get(r.assetId);if(!b||r.volume===0)continue;const offset=r.inSourceMs/1000,span=Math.min((r.outSourceMs-r.inSourceMs)/1000,(r.endSample-r.startSample)/48000*r.playbackRate,b.duration-offset);if(span<=0)continue;const source=context.createBufferSource(),gain=context.createGain();source.buffer=b;source.playbackRate.value=r.playbackRate;gain.gain.value=r.volume;source.connect(gain);gain.connect(context.destination);source.start(r.startSample/48000,offset,span);nodes.push(source);}
  if(project.audioTracks?.length){
   const audible=new Set(project.audioTracks.filter(audioTrackAudible).map(t=>t.assetId));if(budget+[...audible].reduce((n,id)=>n+Math.ceil((assets.get(id)?.meta.durationMs??Infinity)*48*8),0)>MAX_PCM)throw Error('Combined local audio exceeds PCM budget.');
   extra=await loadTrackAudio(project,assets,context as unknown as AudioContext,signal);if(budget+[...extra.values()].reduce((n,b)=>n+b.length*b.numberOfChannels*4,0)>MAX_PCM)throw Error('Combined decoded PCM budget exceeded.');
   mix=scheduleTrackAudio(context as unknown as AudioContext,context.destination,project.audioTracks,extra,0,samples.durationUs/1000,0);
  }
  const result=await bounded(context.startRendering(),signal,'Offline PCM render',45000);
  if(result.length!==samples.length||result.numberOfChannels!==2||result.sampleRate!==48000)throw Error('Native PCM sample clock mismatch.');return result;
 }finally{mix?.dispose();extra?.clear();decoded.clear();for(const n of nodes)n.disconnect()}
}
export async function encodeOpus(pcm:AudioBuffer,signal:AbortSignal){
 const config:AudioEncoderConfig={codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:128000,opus:{format:'opus',frameDuration:20000,usedtx:false}};
 if(!(await bounded(AudioEncoder.isConfigSupported(config),signal,'Native Opus capability')).supported)throw Error('Native Opus encoding unavailable.');
 let head:Uint8Array|undefined,fatal:unknown,total=0;const packets:EncodedOpusPacket[]=[];
 const encoder=new AudioEncoder({output:(chunk,metadata)=>{if(fatal)return;try{const d=metadata?.decoderConfig?.description;if(d){const h=ArrayBuffer.isView(d)?new Uint8Array(d.buffer,d.byteOffset,d.byteLength):new Uint8Array(d);if(head&&(head.length!==h.length||head.some((v,i)=>v!==h[i])))throw Error('Native Opus metadata changed.');head=new Uint8Array(h)}if(chunk.duration===null||!chunk.byteLength||total+chunk.byteLength>16*1024*1024)throw Error('Native Opus packet exceeds bounded audio output.');const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);total+=data.length;packets.push({timestampUs:chunk.timestamp,durationUs:chunk.duration,data})}catch(e){fatal=e}},error:e=>{fatal=e}});
 try{
  encoder.configure(config);const left=pcm.getChannelData(0),right=pcm.getChannelData(1);
  for(let at=0;at<pcm.length;at+=960){
   check(signal);if(fatal)throw fatal;const data=new Float32Array(1920),n=Math.min(960,pcm.length-at);data.set(left.subarray(at,at+n));data.set(right.subarray(at,at+n),960);
   const frame=new AudioData({format:'f32-planar',sampleRate:48000,numberOfFrames:960,numberOfChannels:2,timestamp:at*1e6/48000,data});try{encoder.encode(frame)}finally{frame.close()}
   if(encoder.encodeQueueSize>24)await bounded(new Promise<void>((resolve)=>{const advance=()=>{if(encoder.encodeQueueSize<=12){encoder.removeEventListener('dequeue',advance);resolve()}};encoder.addEventListener('dequeue',advance);advance()}),signal,'Native Opus queue');
  }
  await bounded(encoder.flush(),signal,'Native Opus flush');if(fatal)throw fatal;if(!head)throw Error('Native encoder did not report actual OpusHead metadata.');return {head,packets,targetSamples:pcm.length};
 }finally{if(encoder.state!=='closed')encoder.close()}
}
export async function verifyFrames(packets:readonly EncodedVideoPacket[],width:number,height:number,signal:AbortSignal){
 const config:VideoDecoderConfig={codec:'vp8',codedWidth:width,codedHeight:height,hardwareAcceleration:'prefer-software'};
 if(!(await bounded(VideoDecoder.isConfigSupported(config),signal,'Native VP8 decoder')).supported)throw Error('Cannot verify native VP8 output.');
 const remaining=new Set(packets.map(p=>p.timestampUs));let fatal:unknown;
 const decoder=new VideoDecoder({output:f=>{try{if(!remaining.delete(f.timestamp)||f.displayWidth!==width||f.displayHeight!==height)throw Error('Native decoded frame clock mismatch.')}catch(e){fatal=e}finally{f.close()}},error:e=>{fatal=e}});
 try{decoder.configure(config);for(const p of packets){check(signal);if(fatal)throw fatal;decoder.decode(new EncodedVideoChunk({type:p.key?'key':'delta',timestamp:p.timestampUs,duration:p.durationUs,data:p.data}));if(decoder.decodeQueueSize>24)await bounded(new Promise<void>(resolve=>{const advance=()=>{if(decoder.decodeQueueSize<=12){decoder.removeEventListener('dequeue',advance);resolve()}};decoder.addEventListener('dequeue',advance);advance()}),signal,'Native decoder queue');}
  await bounded(decoder.flush(),signal,'Native frame verification');if(fatal)throw fatal;if(remaining.size)throw Error('Native decoder did not return every authored frame.');
 }finally{if(decoder.state!=='closed')decoder.close()}
}
export async function exportOfflineTiming(input:Project,assets:ReadonlyMap<string,LocalAsset>,options:Options):Promise<ManualExportResult&{videoFrames:number;audioPackets:number;durationUs:number;discardPaddingNs:number}>{
 const support=offlineTimingSupport();if(!support.supported)throw Error(support.reason);if(document.hidden)throw Error('Keep this editor visible.');
 const p=validateProject(input,[...assets.values()].map(a=>a.meta));validateStoredAssets([...assets.values()]);
 if(p.localExportMode!=='offline-timing')throw Error('Use the normal export for legacy projects.');
 if(p.clips.some(c=>c.speed!==1)&&!options.acceptPitchChange)throw Error('Confirm source pitch changes for native speed steps.');
 const control=new AbortController(),signal=control.signal,abort=()=>control.abort(options.signal?.reason??new DOMException('Cancelled.','AbortError')),hidden=()=>{if(document.hidden)control.abort(Error('Offline work stopped on hidden tab.'))};
 options.signal?.addEventListener('abort',abort,{once:true});if(options.signal?.aborted)abort();document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',abort,{once:true});const timer=setTimeout(()=>control.abort(Error('Offline export reached its local time limit.')),180000);
 const {width,height}=manualDimensions(p.aspect,360);
 try{
  check(signal);const plan=planFrames(p.clips),samples=planAudioSamples(p.clips);let pcm:AudioBuffer|null=await renderPCM(p,assets,samples,signal);options.onProgress?.(.1);
  const audio=await encodeOpus(pcm,signal);pcm=null;options.onProgress?.(.2);
  const frames=await encodeVideo(p,assets,plan,width,height,signal,f=>options.onProgress?.(.2+.6*f));check(signal);
  const mux=muxOfflineWebM(width,height,plan,frames,audio);await verifyFrames(frames,width,height,signal);options.onProgress?.(.9);
  const observed=await inspectMedia(mux.blob,[],{name:'megan-offline-timing.webm',signal});try{
   if(observed.meta.width!==width||observed.meta.height!==height||Math.abs(observed.meta.durationMs-mux.durationUs/1000)>2)throw Error('Native muxed video duration/dimensions mismatch.');
   const bytes=await bounded(mux.blob.arrayBuffer(),signal,'Read verified WebM');if(inspectAudioPresence(new Uint8Array(bytes),'video/webm')!=='present')throw Error('Muxed audio track missing.');
   const checked=await bounded(new OfflineAudioContext(2,1,48000).decodeAudioData(bytes),signal,'Verify muxed PCM',30000);
   if(checked.numberOfChannels!==2||checked.sampleRate!==48000||Math.abs(checked.length-samples.length)>48)throw Error('Decoded audio sample count does not match the authored clock ('+checked.length+' vs '+samples.length+').');
   check(signal);options.onProgress?.(1);return {...mux,mime:'video/webm',extension:'webm',durationMs:observed.meta.durationMs,width,height,playback:{status:'review',message:'Every authored video frame and encoded audio sample count verified locally. Preview playback on this device before sharing.'}};
  }finally{disposeMedia(observed)}
 }finally{clearTimeout(timer);options.signal?.removeEventListener('abort',abort);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',abort);if(!signal.aborted)control.abort()}
}
