/** Source-only reverse derives actual local native frames and a verified silent
 * audio track. It never reads original audio samples or bakes project effects. */
import {reverseFramePlan,reverseDimensions,type ReversePlan} from './reverse-clip';
import {offlineTimingSupport} from './offline/support';
import {encodeOfflineFrames,encodeOpus,verifyFrames} from './offline/offline-export';
import {muxOfflineWebM} from './offline/webm';
import {attachedVideo,waitMedia,warmVideo,seekPresentedFrame,bounded,check} from './offline/native';
import {inspectAudioPresence} from './offline/audio-presence';
import {inspectMedia,validateStoredAssets,disposeMedia,type LocalAsset} from './media';
import {validateAssets,assetKind,MAX_ASSETS,MAX_TOTAL_BYTES,type AssetMetadata} from './timeline';
type Options={signal?:AbortSignal;onProgress?:(f:number)=>void};
export async function deriveReverseClip(source:LocalAsset,plan:ReversePlan,existing:readonly AssetMetadata[],options:Options={}):Promise<LocalAsset>{
 const support=offlineTimingSupport();if(!support.supported)throw Error(support.reason);
 if(document.hidden)throw Error('Keep the editor visible while reversing a clip.');
 const all=validateAssets(existing),[verified]=validateStoredAssets([source]),original=all.find(a=>a.id===plan.assetId);
 if(!original||assetKind(original)!=='video'||verified.meta.id!==original.id||JSON.stringify(verified.meta)!==JSON.stringify(original)||plan.outMs>original.durationMs||plan.inMs<0)throw Error('Original reverse source no longer matches the selected trim.');
 if(all.length>=MAX_ASSETS)throw Error('Free one media slot to keep the original and reversed clip.');
 const budget=MAX_TOTAL_BYTES-all.reduce((n,a)=>n+a.size,0);if(budget<65536)throw Error('Not enough device project storage for a reversed clip.');
 const frames=reverseFramePlan(plan),{width,height}=reverseDimensions(original.width,original.height),length=plan.spanMs*48;
 const control=new AbortController(),signal=control.signal,abort=()=>control.abort(options.signal?.reason??new DOMException('Reverse cancelled.','AbortError')),hidden=()=>{if(document.hidden)control.abort(Error('Reverse stopped when the tab was hidden.'))};
 options.signal?.addEventListener('abort',abort,{once:true});if(options.signal?.aborted)abort();document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',abort,{once:true});const timeout=setTimeout(()=>control.abort(Error('Local reverse preparation exceeded its time limit. Use a shorter source trim.')),120000);
 let video:HTMLVideoElement|undefined,url='',result:LocalAsset|undefined;const report=(f:number)=>options.onProgress?.(f);
 try{
  check(signal);
  const encoded=await encodeOfflineFrames(frames,width,height,signal,f=>report(.1+.65*f),async(ctx,frame)=>{
   if(!video)throw Error('Native reverse source unavailable.');
   await seekPresentedFrame(video,frame.sourceMs,signal);
   const actual=new VideoFrame(video,{timestamp:frame.timestampUs});actual.close();
   // Preserve native source content and aspect; no template, crop, generated
   // text, overlay or logo is baked into the derivative. All continue to be
   // authored on the timeline via the original clip's editable properties.
   ctx.drawImage(video,0,0,width,height);
  },async()=>{
   const v=video=attachedVideo();url=URL.createObjectURL(source.blob);
   await waitMedia(v,'loadedmetadata',signal,()=>{v.src=url;v.load()});
   if(v.videoWidth!==original.width||v.videoHeight!==original.height||!Number.isFinite(v.duration)||Math.abs(v.duration*1000-original.durationMs)>120||v.duration*1000+1<plan.outMs)throw Error('Native source metadata changed since import.');
   await warmVideo(v,signal);report(.1);
  });
  // Native silent PCM only; no original audio decode/mutation. The model
  // rejects a nonmuted original clip before this routine is called.
  const audioContext=new OfflineAudioContext(2,length,48000),silent=audioContext.createBuffer(2,length,48000),opus=await encodeOpus(silent,signal);
  check(signal);const mux=muxOfflineWebM(width,height,frames,encoded,opus);
  if(mux.blob.size>budget)throw Error('Reversed derivative exceeds available device project storage.');
  await verifyFrames(encoded,width,height,signal);report(.85);
  result=await inspectMedia(mux.blob,all,{name:'Reverse silent '+original.name.replace(/\.[^.]+$/,'')+'.webm',signal});
  if(result.meta.width!==width||result.meta.height!==height||result.meta.durationMs<plan.spanMs||result.meta.durationMs>plan.spanMs+2)throw Error('Native reversed derivative duration or dimensions differ from the selected source trim.');
  const actualBytes=await bounded(mux.blob.arrayBuffer(),signal,'Read native reverse output');if(inspectAudioPresence(new Uint8Array(actualBytes),'video/webm')!=='present')throw Error('Verified silent output audio track missing.');
  const decoded=await bounded(new OfflineAudioContext(2,1,48000).decodeAudioData(actualBytes),signal,'Verify silent reversed output',30000);
  if(decoded.numberOfChannels!==2||decoded.sampleRate!==48000||Math.abs(decoded.length-length)>48)throw Error('Reversed derivative sample clock mismatch.');
  for(let ch=0;ch<2;ch++){const data=decoded.getChannelData(ch);for(let i=0;i<data.length;i++)if(!Number.isFinite(data[i])||Math.abs(data[i])>1e-4)throw Error('Reversed derivative was not silent.')}
  check(signal);report(1);const complete=result;result=undefined;return complete;
 }finally{
  if(result)disposeMedia(result);if(video){video.pause();video.removeAttribute('src');video.load();video.remove()}if(url)URL.revokeObjectURL(url);
  clearTimeout(timeout);options.signal?.removeEventListener('abort',abort);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',abort);if(!signal.aborted)control.abort();
 }
}
