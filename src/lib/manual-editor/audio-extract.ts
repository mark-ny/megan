/** Local audio extraction: immutable plan and commit. Produces a real PCM WAV
 * with source trim retained; independent track playback carries the clip rate.
 * No network or provider and no change to the original video bytes. */
import {assetKind,audioTrackDuration,clipDuration,MAX_ASSETS,MAX_AUDIO_TRACKS,MAX_TOTAL_BYTES,MAX_USED_AUDIO_SOURCE_MS,MIN_CLIP_MS,newId,projectDuration,validateAssetMetadata,validateAssets,validateProject,type AssetMetadata,type Project,type Speed} from './timeline';

export const EXTRACT_SAMPLE_RATE=48000;
export const MAX_EXTRACT_SOURCE_MS=60000;
export const MAX_EXTRACT_SOURCE_BYTES=24*1024*1024;
export type ExtractAudioPlan={clipId:string;assetId:string;inMs:number;outMs:number;speed:Speed;volume:number;startMs:number;durationMs:number;sourceSpanMs:number};
export type ExtractAudioMode='copy'|'detach';

export function planExtractAudio(input:Project,clipId:string,assetInput:readonly AssetMetadata[]):ExtractAudioPlan{
 const assets=validateAssets(assetInput),p=validateProject(input,assets),index=p.clips.findIndex(c=>c.id===clipId),c=p.clips[index],source=assets.find(a=>a.id===c?.assetId);
 if(!c||!source||assetKind(source)!=='video')throw Error('Select a primary video clip to extract its audio.');
 if(source.durationMs>MAX_EXTRACT_SOURCE_MS||source.size>MAX_EXTRACT_SOURCE_BYTES)throw Error('Audio extraction is limited to original videos up to 60 seconds and 24 MiB. Use a shorter local source.');
 if(assets.length>=MAX_ASSETS)throw Error('Free a media slot before extracting audio.');
 if((p.audioTracks??[]).length>=MAX_AUDIO_TRACKS)throw Error('Remove an independent audio layer before extracting audio.');
 const sourceSpanMs=c.outMs-c.inMs;
 // Worst case stereo PCM16, exact integer source milliseconds at 48kHz.
 if(assets.reduce((sum,a)=>sum+a.size,0)+44+sourceSpanMs*48*4>MAX_TOTAL_BYTES)throw Error('Not enough local project storage for the extracted stereo WAV.');
 const used=new Set((p.audioTracks??[]).map(a=>a.assetId));
 if(assets.filter(a=>used.has(a.id)).reduce((sum,a)=>sum+a.durationMs,0)+sourceSpanMs>MAX_USED_AUDIO_SOURCE_MS)throw Error('Extracted audio would exceed the local decoded-audio budget.');
 const exactStart=p.clips.slice(0,index).reduce((n,clip)=>n+clipDuration(clip),0),startMs=Math.ceil(exactStart-1e-8);
 const endMs=Math.floor(Math.min(projectDuration(p),exactStart+clipDuration(c))+1e-8),durationMs=endMs-startMs;
 if(durationMs<MIN_CLIP_MS)throw Error('The selected clip needs at least 100 ms of output time for extraction.');
 return {clipId:c.id,assetId:c.assetId,inMs:c.inMs,outMs:c.outMs,speed:c.speed,volume:c.volume,startMs,durationMs,sourceSpanMs};
}

export function applyExtractAudio(input:Project,plan:ExtractAudioPlan,mode:ExtractAudioMode,derived:AssetMetadata,assetInput:readonly AssetMetadata[],trackId=newId()):{project:Project;trackId:string}{
 if(mode!=='copy'&&mode!=='detach')throw Error('Choose copy or detach audio.');
 const assets=validateAssets(assetInput),p=validateProject(input,assets),known=assets.find(a=>a.id===derived.id);
 if(!known||JSON.stringify(known)!==JSON.stringify(validateAssetMetadata(derived))||known.id===plan.assetId||known.mime!=='audio/wav'||known.durationMs!==plan.sourceSpanMs||![44+plan.sourceSpanMs*48*2,44+plan.sourceSpanMs*48*4].includes(known.size))throw Error('The verified WAV does not match the selected source trim.');
 // Recalculate every planned value with the original assets to catch edits
 // or reorders before committing the derivative.
 const previous=planExtractAudio(p,plan.clipId,assets.filter(a=>a.id!==known.id));
 for(const key of Object.keys(previous) as (keyof ExtractAudioPlan)[])if(previous[key]!==plan[key])throw Error('The selected video changed during audio extraction. Try again.');
 const c=p.clips.find(c=>c.id===plan.clipId)!;
 const track={id:trackId,assetId:known.id,startMs:plan.startMs,inMs:0,outMs:plan.sourceSpanMs,volume:c.volume||1,fadeInMs:0,fadeOutMs:0,...(plan.durationMs===plan.sourceSpanMs?{}:{outputDurationMs:plan.durationMs}),...(mode==='copy'||c.volume===0?{muted:true}:{})};
 const project=validateProject({...p,clips:mode==='detach'?p.clips.map(x=>x.id===plan.clipId?{...x,volume:0}:x):p.clips,audioTracks:[...(p.audioTracks??[]),track]},assets);
 if(audioTrackDuration(track)!==plan.durationMs||projectDuration(project)!==projectDuration(p))throw Error('Audio extraction must preserve the selected video timeline.');
 return {project,trackId};
}

/** PCM16 interleaved stereo/mono WAV; no gain normalisation. The only
 * synthesised values are zero samples that pad a bounded codec tail.
 * Exact integral 48 samples per ms. Silence is detected after quantization. */
export function encodeExtractedWav(channels:readonly Float32Array[],inMs:number,outMs:number):{bytes:ArrayBuffer;peak:number}{
 if(!Number.isSafeInteger(inMs)||!Number.isSafeInteger(outMs)||inMs<0||outMs-inMs<MIN_CLIP_MS||outMs>MAX_EXTRACT_SOURCE_MS||channels.length<1||channels.length>2||channels.some(a=>!(a instanceof Float32Array)||a.length!==channels[0].length||a.length>EXTRACT_SAMPLE_RATE*61))throw Error('Invalid bounded decoded audio trim.');
 const start=inMs*48,end=outMs*48,count=end-start;
 if(!channels[0].length||end-channels[0].length>EXTRACT_SAMPLE_RATE*.12)throw Error('Decoded audio timing differs from the selected trim.');
 const alignment=channels.length*2,size=count*alignment,bytes=new ArrayBuffer(44+size),d=new DataView(bytes);
 const tag=(at:number,value:string)=>{for(let i=0;i<value.length;i++)d.setUint8(at+i,value.charCodeAt(i))};
 tag(0,'RIFF');d.setUint32(4,36+size,true);tag(8,'WAVE');tag(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,channels.length,true);d.setUint32(24,EXTRACT_SAMPLE_RATE,true);d.setUint32(28,EXTRACT_SAMPLE_RATE*alignment,true);d.setUint16(32,alignment,true);d.setUint16(34,16,true);tag(36,'data');d.setUint32(40,size,true);
 let peak=0,offset=44;
 for(let i=start;i<end;i++)for(const ch of channels){
  const v=i<ch.length?ch[i]:0;if(!Number.isFinite(v))throw Error('Decoded audio contains invalid samples.');
  const s=Math.max(-1,Math.min(1,v)),q=Math.round(s<0?s*32768:s*32767);
  d.setInt16(offset,q,true);offset+=2;peak=Math.max(peak,Math.abs(q));
 }
 if(!peak)throw Error('The selected trim contains no audible audio at PCM16 resolution. No layer was added.');
 return {bytes,peak};
}
