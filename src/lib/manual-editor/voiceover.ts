/** Bounded, device-local microphone capture and PCM conversion. Never plays a live microphone. */
import {MAX_ASSETS,MAX_AUDIO_TRACKS,MAX_DURATION_MS,MAX_TOTAL_BYTES,MIN_CLIP_MS,projectDuration,type Project,type AssetMetadata} from './timeline';
export const VOICEOVER_SAMPLE_RATE=48000;
export const MAX_VOICEOVER_BYTES=6*1024*1024;
const MAX_CAPTURE_BYTES=8*1024*1024;
const WAV_HEADER=44;
export type VoiceoverTicket={id:string;startMs:number;maxDurationMs:number};

export function planVoiceover(project:Project,assets:readonly AssetMetadata[],at:number):Omit<VoiceoverTicket,'id'>{
 if(!project.clips.length)throw Error('Add base video footage before recording a voiceover.');
 if(assets.length>=MAX_ASSETS)throw Error('The media bin is full. Remove an unused source first.');
 if((project.audioTracks??[]).length>=MAX_AUDIO_TRACKS)throw Error('All audio layers are in use. Remove a layer first.');
 if(!Number.isFinite(at))throw Error('Choose a valid playhead position.');
 const startMs=Math.max(0,Math.floor(at));
 const available=MAX_TOTAL_BYTES-assets.reduce((sum,a)=>sum+a.size,0);
 const maxDurationMs=Math.min(MAX_DURATION_MS,Math.floor(projectDuration(project))-startMs,Math.floor((Math.min(available,MAX_VOICEOVER_BYTES)-WAV_HEADER)/(VOICEOVER_SAMPLE_RATE*2/1000)));
 if(maxDurationMs<MIN_CLIP_MS)throw Error('Need at least 0.1 seconds of remaining video and space for a recording.');
 return {startMs,maxDurationMs};
}

/** Encode only actual captured samples, never pad or silently extend the take. */
export function encodeVoiceoverWav(channels:readonly Float32Array[],maxDurationMs:number):Blob{
 if(!Number.isSafeInteger(maxDurationMs)||maxDurationMs<MIN_CLIP_MS||maxDurationMs>MAX_DURATION_MS)throw Error('Invalid voiceover time limit.');
 if(!channels.length||channels.length>32||channels.some(c=>c.length!==channels[0].length))throw Error('Could not decode the voiceover audio.');
 const count=Math.min(channels[0].length,Math.floor(maxDurationMs*VOICEOVER_SAMPLE_RATE/1000));
 if(count<MIN_CLIP_MS*VOICEOVER_SAMPLE_RATE/1000)throw Error('Recording is too short. Try at least 0.1 seconds.');
 const size=WAV_HEADER+count*2;
 if(size>MAX_VOICEOVER_BYTES)throw Error('Voiceover exceeded the local recording limit.');
 const out=new ArrayBuffer(size),v=new DataView(out);
 const ascii=(at:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i))};
 ascii(0,'RIFF');v.setUint32(4,size-8,true);ascii(8,'WAVE');ascii(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);
 v.setUint16(22,1,true);v.setUint32(24,VOICEOVER_SAMPLE_RATE,true);v.setUint32(28,VOICEOVER_SAMPLE_RATE*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);ascii(36,'data');v.setUint32(40,count*2,true);
 for(let i=0;i<count;i++){
  let sum=0;for(const channel of channels){const n=channel[i];if(!Number.isFinite(n))throw Error('Decoded recording contains invalid samples.');sum+=n}
  const sample=Math.max(-1,Math.min(1,sum/channels.length));
  v.setInt16(WAV_HEADER+i*2,Math.round(sample<0?sample*32768:sample*32767),true);
 }
 return new Blob([out],{type:'audio/wav'});
}

export function voiceoverSupported():boolean{
 return typeof window!=='undefined'&&window.isSecureContext&&typeof navigator.mediaDevices?.getUserMedia==='function'&&typeof MediaRecorder==='function'&&typeof OfflineAudioContext==='function';
}
const stopTracks=(stream?:MediaStream)=>{for(const track of stream?.getTracks()??[])try{track.stop()}catch{/* still stop remaining tracks */}};
const abortError=()=>new DOMException('Voiceover cancelled.','AbortError');
function captureError(e:unknown):Error{
 if(e instanceof DOMException&&['NotAllowedError','PermissionDeniedError','SecurityError'].includes(e.name))return Error('Microphone permission was denied. Allow the microphone in your browser and try again.');
 if(e instanceof DOMException&&['NotFoundError','NotReadableError','OverconstrainedError','AbortError'].includes(e.name))return Error('Microphone unavailable. Check your browser and device microphone settings.');
 return Error('Could not record microphone audio on this browser.');
}
type CaptureOptions={maxDurationMs:number;signal:AbortSignal;onRecording:()=>void;onProcessing?:()=>void};
type VoiceoverCapture={result:Promise<Blob>;stop:()=>void};

/** Invoke directly from an explicit user action. Cancellation also handles a
 * permission dialog that resolves after navigation: every late track is stopped. */
export function startVoiceoverCapture({maxDurationMs,signal,onRecording,onProcessing}:CaptureOptions):VoiceoverCapture{
 if(!voiceoverSupported())throw Error('Microphone voiceover needs a secure browser with audio recording support.');
 if(!Number.isSafeInteger(maxDurationMs)||maxDurationMs<MIN_CLIP_MS||maxDurationMs>MAX_DURATION_MS)throw Error('Invalid voiceover time limit.');
 let stream:MediaStream|undefined,recorder:MediaRecorder|undefined,recordTimer:ReturnType<typeof setTimeout>|undefined,finishTimer:ReturnType<typeof setTimeout>|undefined,permissionTimer:ReturnType<typeof setTimeout>|undefined;
 let settled=false,stopping=false,recordedBytes=0,chunks:Blob[]=[],resolve!:(blob:Blob)=>void,reject!:(error:Error)=>void;
 const result=new Promise<Blob>((ok,bad)=>{resolve=ok;reject=bad});
 function detach(){
  clearTimeout(recordTimer);clearTimeout(finishTimer);clearTimeout(permissionTimer);signal.removeEventListener('abort',abort);
  if(recorder){recorder.ondataavailable=null;recorder.onerror=null;recorder.onstop=null;try{if(recorder.state!=='inactive')recorder.stop()}catch{}}
  stopTracks(stream);chunks=[];
 }
 function fail(error:Error){if(settled)return;settled=true;detach();reject(error)}
 function succeed(blob:Blob){if(settled)return;settled=true;detach();resolve(blob)}
 function abort(){fail(abortError())}
 function stop(){
  if(settled||stopping||!recorder||recorder.state==='inactive')return;
  stopping=true;clearTimeout(recordTimer);onProcessing?.();
  try{recorder.stop();stopTracks(stream);finishTimer=setTimeout(()=>fail(Error('The browser did not finish the audio recording. Try again.')),10000)}catch{fail(Error('Could not finish the microphone recording.'))}
 }
 signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return {result,stop}}
 // The call to getUserMedia is synchronous with the user's Start gesture.
 try{
  permissionTimer=setTimeout(()=>fail(Error('Microphone permission timed out. Try again.')),45000);
  void navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false}).then(captured=>{
   clearTimeout(permissionTimer);
   if(settled||signal.aborted){stopTracks(captured);return}
   stream=captured;
   try{
    if(!stream.getAudioTracks().length){fail(Error('The selected device did not provide microphone audio.'));return}
    // Prefer Opus; native MP4 or the browser default can also be decoded into PCM.
    const type=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
    recorder=new MediaRecorder(stream,{...(type?{mimeType:type}:{}),audioBitsPerSecond:64000});
    recorder.ondataavailable=e=>{if(settled||!e.data.size)return;recordedBytes+=e.data.size;if(recordedBytes>MAX_CAPTURE_BYTES){fail(Error('Voiceover exceeded the local capture limit.'));return}chunks.push(e.data)};
    recorder.onerror=()=>fail(Error('The browser could not record microphone audio.'));
    recorder.onstop=()=>{
     clearTimeout(recordTimer);clearTimeout(finishTimer);stopTracks(stream);if(!settled)onProcessing?.();
     if(settled)return;
     const encoded=new Blob(chunks,{type:recorder?.mimeType||chunks[0]?.type});chunks=[];
     if(!encoded.size){fail(Error('No microphone audio was captured.'));return}
     finishTimer=setTimeout(()=>fail(Error('Could not decode this microphone recording in time.')),15000);
     void (async()=>{
      const decoder=new OfflineAudioContext(1,1,VOICEOVER_SAMPLE_RATE);
      const buffer=await decoder.decodeAudioData(await encoded.arrayBuffer());
      if(signal.aborted||settled)return;
      if(buffer.sampleRate!==VOICEOVER_SAMPLE_RATE)throw Error('Unexpected microphone sample rate.');
      return encodeVoiceoverWav(Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i)),maxDurationMs);
     })().then(blob=>{if(blob)succeed(blob)}).catch(e=>fail(e instanceof Error?e:Error('Could not decode microphone audio.')));
    };
    for(const track of stream.getAudioTracks())track.addEventListener('ended',()=>{if(!stopping&&!settled)fail(Error('The microphone disconnected during recording.'))},{once:true});
    recorder.start(200);recordTimer=setTimeout(stop,maxDurationMs);onRecording();
   }catch(e){fail(captureError(e))}
  }).catch(e=>fail(captureError(e)));
 }catch(e){fail(captureError(e))}
 return {result,stop}
}
