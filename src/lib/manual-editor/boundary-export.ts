/** Dedicated deterministic transition export. Never invoke ordinary
 * sequential export for a boundary draft. Explicit muted-only digital silence
 * uses the exact shortened authored sample clock. */
import {offlineTimingSupport} from './offline/support';
import {encodeOfflineFrames,encodeOpus,verifyFrames} from './offline/offline-export';
import {muxOfflineWebM} from './offline/webm';
import {inspectAudioPresence} from './offline/audio-presence';
import {check,bounded} from './offline/native';
import {verifyBoundarySourceDigests,type BoundaryEditDocument} from './boundary-edit-document';
import {planBoundaryOfflineFrames,renderBoundaryOfflineFrame} from './boundary-offline-adapter';
import {createNativeBoundaryFrameProvider} from './boundary-native-provider';
import {loadTransitionBloodKernel} from './transition-blood';
import {validateStoredAssets,inspectMedia,disposeMedia,type LocalAsset} from './media';
import {type ManualExportResult} from './export';
export function boundarySilenceSampleCount(durationUs:number):number{
 if(!Number.isSafeInteger(durationUs)||durationUs<1||durationUs>60_000_000)throw Error('Invalid boundary audio clock.');
 const count=Math.round(durationUs*48000/1e6);
 if(count<1||count>2_880_000)throw Error('Boundary silent audio exceeds native sample bound.');return count;
}
export type BoundaryExportResult=ManualExportResult&{videoFrames:number;audioPackets:number;durationUs:number;discardPaddingNs:number;bloodFrames:number;audioSamples:number};
export async function exportBoundaryDraft(input:BoundaryEditDocument,assets:ReadonlyMap<string,LocalAsset>,opts:{signal?:AbortSignal;onProgress?:(fraction:number)=>void}={}):Promise<BoundaryExportResult>{
 const support=offlineTimingSupport();if(!support.supported)throw Error(support.reason);if(document.hidden)throw Error('Keep the boundary draft visible.');
 validateStoredAssets([...assets.values()]);
 const controller=new AbortController(),signal=controller.signal,abort=()=>controller.abort(opts.signal?.reason??new DOMException('Transition export cancelled.','AbortError')),hidden=()=>{if(document.hidden)controller.abort(Error('Boundary export stopped when tab was hidden.'))};
 opts.signal?.addEventListener('abort',abort,{once:true});if(opts.signal?.aborted)abort();document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',abort,{once:true});
 const timer=setTimeout(()=>controller.abort(Error('Boundary export reached its local time limit.')),180000);
 let provider:Awaited<ReturnType<typeof createNativeBoundaryFrameProvider>>|undefined;
 try{
  check(signal);const digests=await verifyBoundarySourceDigests(input.base,assets,signal),plan=planBoundaryOfflineFrames(input,[...assets.values()].map(a=>a.meta),digests),kernel=await loadTransitionBloodKernel(signal),samples=boundarySilenceSampleCount(plan.durationUs);
  // The document validator rejected nonzero source volume and all independent
  // layers. This intentionally generated digital silence contains no music.
  const audio=await encodeOpus(new AudioBuffer({numberOfChannels:2,length:samples,sampleRate:48000}),signal);opts.onProgress?.(.15);
  provider=await createNativeBoundaryFrameProvider(plan.document,assets,signal);
  const {width,height}=provider;let bloodFrames=0;
  const frames=await encodeOfflineFrames(plan.frames,width,height,signal,f=>opts.onProgress?.(.15+.65*f),async(ctx,f)=>{
   const engine=await renderBoundaryOfflineFrame(ctx,f,provider!,signal,kernel);
   if(f.secondary){if(engine!=='blood')throw Error('Boundary Blood transition engine was not used.');bloodFrames++}
  });
  provider.dispose();provider=undefined;
  if(bloodFrames!==plan.frames.filter(f=>!!f.secondary).length||bloodFrames===0)throw Error('Boundary encoder omitted its planned transition frames.');
  const mux=muxOfflineWebM(width,height,plan.frames,frames,audio);await verifyFrames(frames,width,height,signal);opts.onProgress?.(.9);
  const observed=await inspectMedia(mux.blob,[],{name:'megan-boundary-transition.webm',signal});
  try{
   if(observed.meta.width!==width||observed.meta.height!==height||Math.abs(observed.meta.durationMs-plan.durationUs/1000)>2||mux.durationUs!==plan.durationUs)throw Error('Boundary output duration or dimensions changed.');
   const bytes=await bounded(mux.blob.arrayBuffer(),signal,'Read verified boundary WebM');if(inspectAudioPresence(new Uint8Array(bytes),'video/webm')!=='present')throw Error('Boundary silence track missing.');
   const pcm=await bounded(new OfflineAudioContext(2,1,48000).decodeAudioData(bytes),signal,'Verify boundary silent PCM',30000);
   if(pcm.numberOfChannels!==2||pcm.sampleRate!==48000||Math.abs(pcm.length-samples)>48)throw Error('Boundary decoded silent audio duration changed.');
   for(let channel=0;channel<2;channel++){const data=pcm.getChannelData(channel);for(const value of data)if(!Number.isFinite(value)||Math.abs(value)>1e-5)throw Error('Unexpected audible data in muted-only boundary export.')}
   check(signal);opts.onProgress?.(1);return {...mux,mime:'video/webm',extension:'webm',width,height,durationMs:observed.meta.durationMs,playback:{status:'review',message:'Authored two-source frames and silent audio clock verified locally. Review playback before sharing.'},bloodFrames,audioSamples:samples};
  }finally{disposeMedia(observed)}
 }finally{provider?.dispose();clearTimeout(timer);opts.signal?.removeEventListener('abort',abort);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',abort);if(!signal.aborted)controller.abort()}
}
