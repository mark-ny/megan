import {inferReferenceBoundaries,type ReferencePixels,type InferredBoundary} from './boundary-inference';
import {loadTransitionBloodKernel} from '../manual-editor/transition-blood';
import {inspectMedia,disposeMedia} from '../manual-editor/media';
import {TEMPLATE_MAX_DURATION,TEMPLATE_MAX_SAMPLES,buildReferenceTemplate,type EffectStatistics,type ReferenceTemplate} from './model';
import {inferBloodTemplate,loadBloodCore} from './blood';
const PIXEL_WIDTH=48,PIXEL_HEIGHT=27,N=PIXEL_WIDTH*PIXEL_HEIGHT;
type Visual={pixels:Uint8ClampedArray;hist:Uint32Array;luma:number;dark:number;bright:number;centroidX:number;spread:number;energy:number};
function visual(data:Uint8ClampedArray):Visual{
 const hist=new Uint32Array(64);
 for(let i=0;i<data.length;i+=4){const bin=((data[i]>>6)*16)+((data[i+1]>>6)*4)+(data[i+2]>>6);hist[bin]++}
 // Edge-weighted moments avoid mistaking a uniform brightness change for
 // camera movement. These are approximate screen-space measurements only.
 const y=new Float32Array(N);let luma=0,dark=0,bright=0;
 for(let i=0;i<N;i++){const v=(.2126*data[i*4]+.7152*data[i*4+1]+.0722*data[i*4+2])/255;y[i]=v;luma+=v;if(v<.08)dark++;if(v>.92)bright++}
 let w=0,xSum=0,ySum=0,xx=0,yy=0;
 for(let row=1;row<PIXEL_HEIGHT-1;row++)for(let col=1;col<PIXEL_WIDTH-1;col++){
  const i=row*PIXEL_WIDTH+col;
  const weight=Math.abs(y[i+1]-y[i-1])+Math.abs(y[i+PIXEL_WIDTH]-y[i-PIXEL_WIDTH]);
  const x=col/(PIXEL_WIDTH-1),v=row/(PIXEL_HEIGHT-1);
  w+=weight;xSum+=x*weight;ySum+=v*weight;xx+=x*x*weight;yy+=v*v*weight;
 }
 const mx=w?xSum/w:.5,my=w?ySum/w:.5;
 const scale=(v:number)=>Math.max(0,Math.min(1000,Math.round(v*1000)));
 return {pixels:data,hist,luma:scale(luma/N),dark:scale(dark/N),bright:scale(bright/N),centroidX:scale(mx),
  spread:scale(w?Math.sqrt(Math.max(0,xx/w-mx*mx+yy/w-my*my)):0),energy:scale(w/N)};
}
/** Coarse measured visual difference, not optical flow, camera pose or original effect parameters. */
function distance(a:Visual,b:Visual){
 let diff=0;for(let i=0;i<a.pixels.length;i+=4)for(let c=0;c<3;c++)diff+=Math.abs(a.pixels[i+c]-b.pixels[i+c]);
 let hist=0;for(let i=0;i<64;i++)hist+=Math.abs(a.hist[i]-b.hist[i]);
 return Math.min(1000,Math.round((.55*diff/(N*3*255)+.45*hist/(2*N))*1000));
}
function horizontalChange(a:Visual,b:Visual):number{
 let left=0,right=0;
 for(let i=0;i<N;i++){
  const diff=Math.abs(a.pixels[i*4]-b.pixels[i*4])+Math.abs(a.pixels[i*4+1]-b.pixels[i*4+1])+Math.abs(a.pixels[i*4+2]-b.pixels[i*4+2]);
  if(i%PIXEL_WIDTH<PIXEL_WIDTH/2)left+=diff;else right+=diff;
 }
 return left+right?Math.round(1000*right/(left+right)):500;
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
  const frames:EffectStatistics[]=[],pixels:ReferencePixels[]=[];let previous:Visual|undefined,earlier:Visual|undefined;
  for(let i=0;i<times.length;i++){
   if(signal.aborted)throw abortError();
   await decoded(video,signal,times[i]/1000);
   ctx.drawImage(video,0,0,PIXEL_WIDTH,PIXEL_HEIGHT);
   const current=visual(ctx.getImageData(0,0,PIXEL_WIDTH,PIXEL_HEIGHT).data);
   pixels.push({timeMs:times[i],pixels:current.pixels});
   frames.push({timeMs:times[i],change:previous?distance(previous,current):0,returnChange:1000,luma:current.luma,dark:current.dark,bright:current.bright,centroidX:current.centroidX,spread:current.spread,energy:current.energy,horizontalChange:previous?horizontalChange(previous,current):500});
   if(earlier)frames[i-1].returnChange=distance(earlier,current);
   earlier=previous;previous=current;
   options.onProgress?.((i+1)/times.length*.96);
  }
  if(signal.aborted)throw abortError();
  const {cuts,styles}=await inferBloodTemplate(core,frames,durationMs);
  if(signal.aborted)throw abortError();
  const transitionKernel=await loadTransitionBloodKernel(signal);
  const matches=inferReferenceBoundaries(pixels,transitionKernel);signal.throwIfAborted();
  // Merge conservative windows into the cut plan. Existing hard cuts outside
  // the window are untouched. A new inferred boundary is placed near its
  // midpoint; only the candidate overlap is opt-in.
  const inferred=new Map<number,InferredBoundary>(),original=[0,...cuts.map((v,i)=>v?i:0).filter(Boolean)],oldStyle=new Map(original.map((i,j)=>[i,styles[j]]));
  for(const match of matches){
   const centre=(match.startMs+match.endMs)/2;
   const within=frames.map((f,i)=>({i,at:i?Math.round((frames[i-1].timeMs+f.timeMs)/2):0})).filter(f=>f.i>0&&f.at>=match.startMs&&f.at<=match.endMs);
   if(!within.length)continue;
   const nearest=within.sort((a,b)=>Math.abs(a.at-centre)-Math.abs(b.at-centre))[0].i;
   const replaced=within.filter(f=>cuts[f.i]>0);
   if(!replaced.length&&cuts.filter(Boolean).length>=23)continue;
   const score=Math.max(1,...within.map(f=>frames[f.i].change));
   for(const f of within)cuts[f.i]=0;
   cuts[nearest]=score;inferred.set(nearest,match);
  }
  const result=buildReferenceTemplate(frames,cuts,{durationMs,width:asset.meta.width,height:asset.meta.height,samplePeriodMs,sampleCount:times.length},undefined,[0,...cuts.map((v,i)=>v?i:0).filter(Boolean)].map(i=>oldStyle.get(i)),inferred);
  options.onProgress?.(1);return result;
 }catch(error){if(timeout.aborted&&!options.signal?.aborted)throw Error('Reference analysis exceeded its 90-second limit. Try a shorter local reference.');throw error}
 finally{if(video){video.pause();video.removeAttribute('src');video.load()}if(canvas){canvas.width=0;canvas.height=0}disposeMedia(asset)}
}
