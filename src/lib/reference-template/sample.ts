import {inspectMedia,disposeMedia} from '../manual-editor/media';
import {TEMPLATE_MAX_DURATION,TEMPLATE_MAX_SAMPLES,buildReferenceTemplate,type FrameStatistics,type ReferenceTemplate} from './model';
import {inferBloodCuts,loadBloodCore} from './blood';
const PIXEL_WIDTH=48,PIXEL_HEIGHT=27,N=PIXEL_WIDTH*PIXEL_HEIGHT;
type Visual={pixels:Uint8ClampedArray;hist:Uint32Array};
function visual(data:Uint8ClampedArray):Visual{
 const hist=new Uint32Array(64);
 for(let i=0;i<data.length;i+=4){const bin=((data[i]>>6)*16)+((data[i+1]>>6)*4)+(data[i+2]>>6);hist[bin]++}
 return {pixels:data,hist};
}
/** Coarse measured visual difference, not optical flow, camera pose or original effect parameters. */
function distance(a:Visual,b:Visual){
 let diff=0;for(let i=0;i<a.pixels.length;i+=4)for(let c=0;c<3;c++)diff+=Math.abs(a.pixels[i+c]-b.pixels[i+c]);
 let hist=0;for(let i=0;i<64;i++)hist+=Math.abs(a.hist[i]-b.hist[i]);
 return Math.min(1000,Math.round((.55*diff/(N*3*255)+.45*hist/(2*N))*1000));
}
function abortError(){return new DOMException('Reference analysis cancelled.','AbortError')}
function decoded(video:HTMLVideoElement,signal:AbortSignal,target?:number):Promise<void>{
 return new Promise((resolve,reject)=>{
  let done=false,requested=target===undefined,awaitedSeek=false;
  const timer=setTimeout(()=>finish(Error('A reference frame could not be decoded in time. Try a shorter local video.')),6000);
  const cleanup=()=>{clearTimeout(timer);for(const event of events)video.removeEventListener(event,check);video.removeEventListener('error',onError);signal.removeEventListener('abort',onAbort)};
  function finish(error?:Error){if(done)return;done=true;cleanup();error?reject(error):resolve()}
  const onAbort=()=>finish(abortError()),onError=()=>finish(Error('This browser cannot decode the reference file.'));
  function check(){
   if(done)return;
   if(signal.aborted){onAbort();return}
   if(video.error){onError();return}
   if(!requested&&video.readyState>=1){
    requested=true;
    if(Math.abs(video.currentTime-target!)>.0008){try{awaitedSeek=true;video.currentTime=target!}catch{finish(Error('Unable to seek the local reference.'));}return}
   }
   if(requested&&video.readyState>=2&&!video.seeking&&(!awaitedSeek||Math.abs(video.currentTime-target!)<.05))finish();
  }
  const events=['loadedmetadata','loadeddata','canplay','seeked','timeupdate'] as const;
  for(const event of events)video.addEventListener(event,check);
  video.addEventListener('error',onError,{once:true});signal.addEventListener('abort',onAbort,{once:true});check();
 });
}
/** Analyze only a user-selected local file. Source bytes, frames and audio never leave the browser. */
export async function extractReferenceTemplate(file:File,options:{signal?:AbortSignal;onProgress?:(ratio:number)=>void}={}):Promise<ReferenceTemplate>{
 if(typeof document==='undefined')throw Error('Reference extraction requires a browser.');
 const timeout=AbortSignal.timeout(90000),signal=options.signal?AbortSignal.any([options.signal,timeout]):timeout;
 if(signal.aborted)throw abortError();
 // Fetch only the bundled analysis module, not user media. No fallback to JS cut detection.
 const core=await loadBloodCore(signal);
 const asset=await inspectMedia(file,[],{signal,name:'Local reference'});
 let video:HTMLVideoElement|undefined,canvas:HTMLCanvasElement|undefined;
 try{
  const durationMs=asset.meta.durationMs;
  if(durationMs<250||durationMs>TEMPLATE_MAX_DURATION)throw Error('The reference must be between 0.25 and 60 seconds.');
  const samplePeriodMs=Math.max(125,Math.ceil(durationMs/TEMPLATE_MAX_SAMPLES));
  const times:number[]=[];for(let t=0;t<durationMs;t+=samplePeriodMs)times.push(t);
  if(times.length<2||times.length>TEMPLATE_MAX_SAMPLES)throw Error('Reference sample count is outside the analysis limit.');
  video=document.createElement('video');video.preload='auto';video.muted=true;video.playsInline=true;video.src=asset.url;
  await decoded(video,signal);
  canvas=document.createElement('canvas');canvas.width=PIXEL_WIDTH;canvas.height=PIXEL_HEIGHT;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Reference analysis canvas is unavailable.');
  const frames:FrameStatistics[]=[];let previous:Visual|undefined,earlier:Visual|undefined;
  for(let i=0;i<times.length;i++){
   if(signal.aborted)throw abortError();
   await decoded(video,signal,times[i]/1000);
   ctx.drawImage(video,0,0,PIXEL_WIDTH,PIXEL_HEIGHT);
   const current=visual(ctx.getImageData(0,0,PIXEL_WIDTH,PIXEL_HEIGHT).data);
   frames.push({timeMs:times[i],change:previous?distance(previous,current):0,returnChange:1000});
   if(earlier)frames[i-1].returnChange=distance(earlier,current);
   earlier=previous;previous=current;
   options.onProgress?.((i+1)/times.length*.96);
  }
  if(signal.aborted)throw abortError();
  const cuts=await inferBloodCuts(core,frames,durationMs);
  if(signal.aborted)throw abortError();
  const result=buildReferenceTemplate(frames,cuts,{durationMs,width:asset.meta.width,height:asset.meta.height,samplePeriodMs,sampleCount:times.length});
  options.onProgress?.(1);return result;
 }catch(error){if(timeout.aborted&&!options.signal?.aborted)throw Error('Reference analysis exceeded its 90-second limit. Try a shorter local reference.');throw error}
 finally{if(video){video.pause();video.removeAttribute('src');video.load()}if(canvas){canvas.width=0;canvas.height=0}disposeMedia(asset)}
}
