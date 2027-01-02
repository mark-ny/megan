/** Independent output-time absolute gain keys. Fade and key curves multiply
 * through separate native GainNodes, rather than interpolated products. */
import type {AudioTrack} from './timeline';
export const AUDIO_VOLUME_TICKS=1_000_000,MAX_AUDIO_VOLUME_KEYS=12;
export type AudioVolumeKey={at:number;volume:number};
const durationOf=(t:AudioTrack)=>t.outputDurationMs??t.outMs-t.inMs;
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
export function validateAudioVolumeKey(value:unknown):AudioVolumeKey{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid audio volume keyframe.');
 const v=value as Record<string,unknown>;
 if(Object.keys(v).length!==2||!Object.hasOwn(v,'at')||!Object.hasOwn(v,'volume')||typeof v.at!=='number'||!Number.isSafeInteger(v.at)||v.at<0||v.at>AUDIO_VOLUME_TICKS||typeof v.volume!=='number'||!Number.isFinite(v.volume)||v.volume<0||v.volume>2)throw Error('Audio volume keyframes need a valid time and 0–200% gain.');
 return {at:v.at,volume:v.volume};
}
export function validateAudioVolumeKeys(value:unknown):AudioVolumeKey[]{
 if(!Array.isArray(value)||value.length>MAX_AUDIO_VOLUME_KEYS)throw Error('Use at most 12 audio volume keyframes per layer.');
 const keys=value.map(validateAudioVolumeKey).sort((a,b)=>a.at-b.at);
 if(new Set(keys.map(k=>k.at)).size!==keys.length)throw Error('Audio volume keys cannot share a time.');
 return keys;
}
export function audioVolumeTick(elapsedMs:number,durationMs:number):number{
 if(!Number.isFinite(elapsedMs)||!Number.isFinite(durationMs)||durationMs<=0||elapsedMs<-.001||elapsedMs>durationMs+.001)throw Error('Move the playhead inside the audio layer.');
 return Math.round(clamp(elapsedMs/durationMs,0,1)*AUDIO_VOLUME_TICKS);
}
export function audioVolumeAt(track:AudioTrack,elapsedMs:number):number{
 const keys=track.volumeKeys??[];
 if(!keys.length)return track.volume;
 const at=clamp(elapsedMs/durationOf(track)*AUDIO_VOLUME_TICKS,0,AUDIO_VOLUME_TICKS);
 if(at<=keys[0].at)return keys[0].volume;
 for(let i=1;i<keys.length;i++)if(at<=keys[i].at){
  const left=keys[i-1],right=keys[i],p=(at-left.at)/(right.at-left.at);
  return left.volume+(right.volume-left.volume)*p;
 }
 return keys[keys.length-1].volume;
}
export function audioFadeAt(track:AudioTrack,elapsedMs:number):number{
 const duration=durationOf(track);
 return Math.min(1,track.fadeInMs?clamp(elapsedMs/track.fadeInMs,0,1):1,track.fadeOutMs?clamp((duration-elapsedMs)/track.fadeOutMs,0,1):1);
}
export function audioEffectiveGainAt(track:AudioTrack,elapsedMs:number):number{
 return track.muted||elapsedMs<0||elapsedMs>=durationOf(track)?0:audioVolumeAt(track,elapsedMs)*audioFadeAt(track,elapsedMs);
}
export function audioTrackAudible(track:AudioTrack):boolean{
 return !track.muted&&(track.volumeKeys?.length?track.volumeKeys.some(k=>k.volume>0):track.volume>0);
}
