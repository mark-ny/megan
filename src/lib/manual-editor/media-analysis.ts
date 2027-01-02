/**
 * Optional, bounded device-local media analysis. Only validated imported Blob
 * bytes are read; no fetch, worker upload, provider, or stored credentials.
 *
 * Thumbnails are small JPEG data URLs owned by the caller (no object URLs to
 * revoke). Audio is a peak envelope, not a transcript or inferred music tempo.
 * Native decodeAudioData cannot be interrupted; an aborted decode suppresses
 * its output and keeps the single-flight gate until native decoding settles.
 */
import {validateAssetMetadata} from './timeline';
import type {LocalAsset} from './media';

export type Thumbnail={timeMs:number;dataUrl:string;width:number;height:number};
export type ThumbnailOptions={count?:number;startMs?:number;endMs?:number;signal?:AbortSignal};
export type AudioAnalysis=
 |{status:'ready';durationMs:number;peaks:number[];transientCandidatesMs:number[]}
 |{status:'unavailable';reason:string};
export type AudioAnalysisOptions={bins?:number;signal?:AbortSignal};
export const MAX_THUMBNAILS=12,THUMBNAIL_LONG_EDGE=160,MAX_WAVEFORM_BINS=512;
export const MAX_ANALYSIS_AUDIO_MS=60_000,MAX_ANALYSIS_AUDIO_BYTES=24*1024*1024;
const MAX_PENDING=8,MEDIA_TIMEOUT_MS=15_000,DECODE_RATE=8000;

const abortError=()=>new DOMException('Media analysis was cancelled.','AbortError');
function checkAbort(signal?:AbortSignal){if(signal?.aborted)throw abortError()}
function countIn(value:number|undefined,fallback:number,min:number,max:number,label:string){
 const n=value??fallback;if(!Number.isSafeInteger(n)||n<min||n>max)throw Error(label+' must be between '+min+' and '+max+'.');return n;
}
function validAsset(asset:LocalAsset){
 const meta=validateAssetMetadata(asset?.meta);
 if(!(asset.blob instanceof Blob)||asset.blob.size!==meta.size||asset.blob.type.toLowerCase()!==meta.mime)
  throw Error('Analysis requires matching local media bytes.');
 return meta;
}
type Job={run:()=>Promise<void>;abort?:()=>void;signal?:AbortSignal};
const pending:Job[]=[];
let busy=false;
function startNext(){
 if(busy)return;const job=pending.shift();if(!job)return;
 job.signal?.removeEventListener('abort',job.abort!);
 busy=true;void job.run().finally(()=>{busy=false;startNext()});
}
/** At most one decoder and eight waiting requests per tab/module instance. */
function serial<T>(signal:AbortSignal|undefined,task:()=>Promise<T>):Promise<T>{
 checkAbort(signal);
 if(pending.length>=MAX_PENDING)return Promise.reject(Error('Media analysis is busy. Try again after the current local requests finish.'));
 return new Promise<T>((resolve,reject)=>{
  const job:Job={signal,run:async()=>{try{checkAbort(signal);const result=await task();checkAbort(signal);resolve(result)}catch(e){reject(e)}}};
  job.abort=()=>{const i=pending.indexOf(job);if(i>=0){pending.splice(i,1);reject(abortError())}};
  pending.push(job);signal?.addEventListener('abort',job.abort,{once:true});
  if(signal?.aborted){job.abort();return}startNext();
 });
}
async function withVideo<T>(asset:LocalAsset,signal:AbortSignal|undefined,
 task:(video:HTMLVideoElement,deadline:number)=>Promise<T>):Promise<T>{
 checkAbort(signal);
 if(typeof document==='undefined'||typeof URL.createObjectURL!=='function')throw Error('Local browser video analysis is unavailable.');
 // Never use asset.url as input; even malformed metadata cannot cause a remote
 // URL to be requested. The URL belongs only to this analysis operation.
 const url=URL.createObjectURL(asset.blob),video=document.createElement('video');
 video.preload='auto';video.muted=true;video.playsInline=true;
 try{
  const deadline=Date.now()+MEDIA_TIMEOUT_MS;
  await waitForFrame(video,deadline,signal,()=>{video.src=url;video.load()});
  // Recording-produced WebM can initially omit container duration. The
  // imported asset already has a finite inspected length; probe just beyond
  // that end once and require the browser to resolve a finite duration.
  if(video.duration===Infinity)await waitForFrame(video,deadline,signal,()=>{video.currentTime=asset.meta.durationMs/1000+1},undefined,true);
  checkAbort(signal);
  if(!Number.isFinite(video.duration)||video.duration<=0||!video.videoWidth||!video.videoHeight)
   throw Error('The source duration or picture could not be verified.');
  return await task(video,deadline);
 }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}
function waitForFrame(video:HTMLVideoElement,deadline:number,signal:AbortSignal|undefined,begin:()=>void,target?:number,requireFinite=false):Promise<void>{
 return new Promise((resolve,reject)=>{
  let done=false,started=false,observedSeek=false;
  const events=['loadedmetadata','loadeddata','canplay','seeked','durationchange'] as const;
  const end=(error?:Error)=>{if(done)return;done=true;clearTimeout(timer);for(const e of events)video.removeEventListener(e,check);video.removeEventListener('error',onError);signal?.removeEventListener('abort',onAbort);error?reject(error):resolve()};
  const onAbort=()=>end(abortError()),onError=()=>end(Error('The browser could not decode the local source media.'));
  const check=(event?:Event)=>{
   if(event?.type==='seeked')observedSeek=true;
   if(!started||video.seeking||video.readyState<2||!video.videoWidth||!video.videoHeight)return;
   if(requireFinite&&(!Number.isFinite(video.duration)||!observedSeek))return;
   if(target!==undefined&&(!observedSeek||Math.abs(video.currentTime-target)>.05))return;
   end();
  };
  const timer=setTimeout(()=>end(Error('Local media analysis timed out. Try a smaller source.')),Math.max(1,deadline-Date.now()));
  for(const e of events)video.addEventListener(e,check);video.addEventListener('error',onError);signal?.addEventListener('abort',onAbort,{once:true});
  if(signal?.aborted){onAbort();return}
  try{started=true;begin();check()}catch(e){end(e instanceof Error?e:Error('Could not seek the local media.'))}
 });
}
async function seekFrame(video:HTMLVideoElement,timeMs:number,deadline:number,signal?:AbortSignal){
 checkAbort(signal);
 const target=Math.max(0,Math.min(timeMs/1000,Math.max(0,video.duration-.002)));
 if(!video.seeking&&video.readyState>=2&&Math.abs(video.currentTime-target)<.001)return;
 await waitForFrame(video,deadline,signal,()=>{video.currentTime=target},target);
}
export async function extractThumbnails(asset:LocalAsset,options:ThumbnailOptions={}):Promise<Thumbnail[]>{
 const meta=validAsset(asset),count=countIn(options.count,6,1,MAX_THUMBNAILS,'Thumbnail count');
 const start=options.startMs??0,end=options.endMs??meta.durationMs;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>meta.durationMs)
  throw Error('Thumbnail range is outside the source.');
 return serial(options.signal,()=>withVideo(asset,options.signal,async(video,deadline)=>{
  const canvas=document.createElement('canvas'),scale=Math.min(1,THUMBNAIL_LONG_EDGE/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
  const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Thumbnail canvas is unavailable.');
  const thumbnails:Thumbnail[]=[];
  try{
   const actualEnd=Math.min(end,Math.floor(video.duration*1000));if(actualEnd<=start)throw Error('Thumbnail range exceeds decoded duration.');
   for(let i=0;i<count;i++){
    const timeMs=Math.min(actualEnd-1,Math.round(start+(actualEnd-start)*(i+.5)/count));
    await seekFrame(video,timeMs,deadline,options.signal);checkAbort(options.signal);
    ctx.drawImage(video,0,0,canvas.width,canvas.height);
    const dataUrl=canvas.toDataURL('image/jpeg',.72);
    if(!dataUrl.startsWith('data:image/jpeg;base64,'))throw Error('Browser could not encode a preview thumbnail.');
    thumbnails.push({timeMs,width:canvas.width,height:canvas.height,dataUrl});
   }
   return thumbnails;
  }finally{canvas.width=1;canvas.height=1}
 }));
}
/** Pure peak envelope, max across channels. Values are real amplitudes [0,1],
 * not normalized to artificially exaggerate quiet media. */
export function peakEnvelope(channels:readonly Float32Array[],bins:number):number[]{
 countIn(bins,128,1,MAX_WAVEFORM_BINS,'Waveform bin count');
 if(!channels.length||!channels[0].length||channels.some(c=>c.length!==channels[0].length))throw Error('No complete decoded audio samples.');
 const n=channels[0].length,actual=Math.min(bins,n),peaks=new Array<number>(actual).fill(0);
 for(let i=0;i<actual;i++){
  const from=Math.floor(i*n/actual),to=Math.floor((i+1)*n/actual);let peak=0;
  for(const ch of channels)for(let j=from;j<to;j++){const a=Math.abs(ch[j]);if(Number.isFinite(a)&&a>peak)peak=a}
  peaks[i]=Math.min(1,peak);
 }
 return peaks;
}
/** Conservative peak sampling in exact source-time bins. Correctly retains
 * silence where a video clip extends past its audio track. */
export function clipPeakEnvelope(audio:Extract<AudioAnalysis,{status:'ready'}>,inMs:number,outMs:number):number[]{
 if(!Number.isFinite(inMs)||!Number.isFinite(outMs)||outMs<=inMs||inMs<0||!Number.isFinite(audio.durationMs)||audio.durationMs<=0||!audio.peaks.length||audio.peaks.length>MAX_WAVEFORM_BINS)return [];
 const sourceBinMs=audio.durationMs/audio.peaks.length;
 const n=Math.max(1,Math.min(240,Math.ceil((outMs-inMs)/sourceBinMs))),step=(outMs-inMs)/n;
 return Array.from({length:n},(_,i)=>{
  const start=inMs+i*step,end=Math.min(audio.durationMs,inMs+(i+1)*step);
  if(start>=audio.durationMs||end<=start)return 0;
  const from=Math.min(audio.peaks.length-1,Math.floor(start/sourceBinMs)),to=Math.min(audio.peaks.length,Math.max(from+1,Math.ceil(end/sourceBinMs)));
  let peak=0;for(let j=from;j<to;j++)if(Number.isFinite(audio.peaks[j]))peak=Math.max(peak,Math.min(1,audio.peaks[j]));
  return peak;
 });
}
/** Sparse deterministic local rises, not guaranteed beats. Min 250 ms spacing. */
export function estimateTransientCandidates(peaks:readonly number[],durationMs:number):number[]{
 if(!peaks.length||peaks.length>MAX_WAVEFORM_BINS||!Number.isFinite(durationMs)||durationMs<=0||peaks.some(x=>!Number.isFinite(x)||x<0||x>1))return [];
 const step=durationMs/peaks.length,candidates:{time:number;strength:number}[]=[];
 for(let i=1;i<peaks.length;i++){
  const rise=peaks[i]-peaks[i-1];
  if(peaks[i]>=.08&&rise>=.055&&rise>=peaks[i]*.27)candidates.push({time:Math.round(i*step),strength:rise});
 }
 candidates.sort((a,b)=>b.strength-a.strength||a.time-b.time);
 const kept:number[]=[];
 for(const c of candidates)if(kept.length<64&&kept.every(t=>Math.abs(t-c.time)>=250))kept.push(c.time);
 return kept.sort((a,b)=>a-b);
}
const unavailable=(reason:string):AudioAnalysis=>({status:'unavailable',reason});
export async function analyzeAudioWaveform(asset:LocalAsset,options:AudioAnalysisOptions={}):Promise<AudioAnalysis>{
 checkAbort(options.signal);
 const meta=validAsset(asset),bins=countIn(options.bins,192,16,MAX_WAVEFORM_BINS,'Waveform bin count');
 if(meta.durationMs>MAX_ANALYSIS_AUDIO_MS||meta.size>MAX_ANALYSIS_AUDIO_BYTES)
  return unavailable('Waveform analysis supports sources up to 60 seconds and 24 MiB; the original clip remains editable.');
 if(typeof OfflineAudioContext==='undefined')return unavailable('This browser does not support offline audio decoding.');
 return serial(options.signal,async()=>{
  try{
   // Confirm actual video duration before reading the container into memory.
   // Native decoding may use temporary buffers; retain only compact peaks.
   const duration=await withVideo(asset,options.signal,async v=>v.duration*1000);
   if(duration>MAX_ANALYSIS_AUDIO_MS+50)return unavailable('Decoded source is too long for lightweight waveform analysis.');
   checkAbort(options.signal);
   const context=new OfflineAudioContext(1,1,DECODE_RATE);
   const bytes=await asset.blob.arrayBuffer();checkAbort(options.signal);
   const decoded=await context.decodeAudioData(bytes);
   checkAbort(options.signal);
   if(!Number.isFinite(decoded.duration)||decoded.duration<=0||decoded.duration*1000>MAX_ANALYSIS_AUDIO_MS+250||decoded.length>DECODE_RATE*61||decoded.numberOfChannels<1||decoded.numberOfChannels>8)
    return unavailable('Decoded audio exceeds the lightweight analysis limits.');
   const durationMs=Math.round(decoded.duration*1000);
   const peaks=peakEnvelope(Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i)),bins);
   return {status:'ready',durationMs,peaks,transientCandidatesMs:estimateTransientCandidates(peaks,durationMs)};
  }catch(e){
   checkAbort(options.signal);
   return unavailable('No supported decodable audio track was found in this local source.');
  }
 });
}
