/** Native decode of an already-attached local video container. */
import {inspectTrackMedia,disposeMedia,type LocalAsset} from './media';
import {assetKind,validateAssetMetadata,type AssetMetadata} from './timeline';
import {encodeExtractedWav,EXTRACT_SAMPLE_RATE,MAX_EXTRACT_SOURCE_BYTES,MAX_EXTRACT_SOURCE_MS,type ExtractAudioPlan} from './audio-extract';
import {inspectAudioPresence} from './offline/audio-presence';
import {check,bounded,waitMedia} from './offline/native';

export function audioExtractionSupported(){return typeof OfflineAudioContext!=='undefined'&&typeof document!=='undefined'&&typeof URL.createObjectURL==='function'}
let decoding=false;
export async function deriveExtractedAudio(source:LocalAsset,plan:ExtractAudioPlan,existing:readonly AssetMetadata[],signal:AbortSignal):Promise<LocalAsset>{
 check(signal);if(!audioExtractionSupported())throw Error('Local audio extraction is unavailable in this browser.');
 const meta=validateAssetMetadata(source.meta);
 if(meta.id!==plan.assetId||assetKind(meta)!=='video'||meta.durationMs>MAX_EXTRACT_SOURCE_MS||meta.size>MAX_EXTRACT_SOURCE_BYTES||!(source.blob instanceof Blob)||source.blob.size!==meta.size||source.blob.type.toLowerCase()!==meta.mime||plan.outMs>meta.durationMs||plan.outMs-plan.inMs!==plan.sourceSpanMs)throw Error('Extraction requires the matching bounded local source bytes.');
 if(decoding)throw Error('A previous native audio decode is still finishing. Please wait before trying again.');
 decoding=true;
 let asset:LocalAsset|undefined;
 try{
  // Re-check observed duration before allocating any decoded PCM. Source.url
  // is never read as input (only validated Blob bytes are allowed).
  const video=document.createElement('video'),url=URL.createObjectURL(source.blob);
  video.preload='metadata';video.muted=true;video.playsInline=true;
  try{
   await waitMedia(video,'loadedmetadata',signal,()=>{video.src=url;video.load()});
   if(video.duration===Infinity)await waitMedia(video,'durationchange',signal,()=>{video.currentTime=meta.durationMs/1000+1});
   if(!Number.isFinite(video.duration)||Math.abs(video.duration*1000-meta.durationMs)>120||video.duration*1000>MAX_EXTRACT_SOURCE_MS+1||video.videoWidth!==meta.width||video.videoHeight!==meta.height)throw Error('The original source duration or dimensions could not be verified.');
  }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
  const data=await bounded(source.blob.arrayBuffer(),signal,'Read local video bytes');
  check(signal);const presence=inspectAudioPresence(new Uint8Array(data),meta.mime);
  if(presence==='absent')throw Error('This video has no audio track. Nothing was changed.');
  if(presence!=='present')throw Error('Cannot verify audio track metadata for this container. Try a supported local MP4 or WebM.');
  const ctx=new OfflineAudioContext(1,1,EXTRACT_SAMPLE_RATE);
  let decoded:AudioBuffer;
  // The browser cannot interrupt decodeAudioData. Keep the operation gate
  // until it settles; abort discards the result, never starts a second decode.
  try{decoded=await ctx.decodeAudioData(data)}catch{check(signal);throw Error('This browser could not decode the video audio. Try a compatible mono or stereo local source.')}
  check(signal);
  if(decoded.sampleRate!==EXTRACT_SAMPLE_RATE||decoded.numberOfChannels<1||decoded.numberOfChannels>2||!Number.isFinite(decoded.duration)||Math.abs(decoded.duration*1000-meta.durationMs)>120||decoded.length>EXTRACT_SAMPLE_RATE*61)throw Error('Decoded audio timing or channel count differs from the bounded source. Only aligned mono or stereo audio is supported.');
  const wav=encodeExtractedWav(Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i)),plan.inMs,plan.outMs);
  check(signal);
  const stem=Array.from(meta.name.replace(/\.[^.]+$/,'')).slice(0,98).join('');
  asset=await inspectTrackMedia(new Blob([wav.bytes],{type:'audio/wav'}),existing,{name:stem+' – extracted.wav',signal});
  check(signal);
  // Generated RIFF duration is an exact integer sample count. HTML media
  // duration may round down by one ms; never accept larger disagreement.
  if(Math.abs(asset.meta.durationMs-plan.sourceSpanMs)>1)throw Error('The new WAV duration could not be verified.');
  return {...asset,meta:validateAssetMetadata({...asset.meta,durationMs:plan.sourceSpanMs})};
 }catch(e){if(asset)disposeMedia(asset);throw e}
 finally{decoding=false}
}
