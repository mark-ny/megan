import test from 'node:test';
import assert from 'node:assert/strict';
import {appendClip,createProject,upsertAudioTrack,MAX_ASSETS,MAX_AUDIO_TRACKS,MAX_TOTAL_BYTES,type AssetMetadata} from '../src/lib/manual-editor/timeline';
import {planVoiceover,encodeVoiceoverWav,startVoiceoverCapture,voiceoverSupported,VOICEOVER_SAMPLE_RATE} from '../src/lib/manual-editor/voiceover';
const video:AssetMetadata={id:'video',name:'base.webm',width:320,height:180,durationMs:6000,size:1000,mime:'video/webm'};
const sound:AssetMetadata={id:'sound',name:'other.wav',width:1,height:1,durationMs:3000,size:10000,mime:'audio/wav'};
const project=appendClip(createProject(),'video',[video]);

test('capture time is floor-bounded to playhead, remaining project time and local file capacity',()=>{
 assert.deepEqual(planVoiceover(project,[video],3210.9),{startMs:3210,maxDurationMs:2790});
 assert.deepEqual(planVoiceover(project,[video],-5),{startMs:0,maxDurationMs:6000});
 assert.throws(()=>planVoiceover(project,[video],5901),/0.1 seconds/);
 assert.throws(()=>planVoiceover(createProject(),[],0),/base video/);
 assert.throws(()=>planVoiceover(project,[video],NaN),/valid playhead/);
 assert.throws(()=>planVoiceover(project,Array.from({length:MAX_ASSETS},(_,i)=>({...video,id:'a'+i})),0),/bin is full/);
 const limited=[{...video,size:MAX_TOTAL_BYTES-44-9600}];assert.equal(planVoiceover(project,limited,0).maxDurationMs,100);
 const noSpace=[{...video,size:MAX_TOTAL_BYTES-1}];assert.throws(()=>planVoiceover(project,noSpace,0),/space/);
 let layers=project;for(let i=0;i<MAX_AUDIO_TRACKS;i++)layers=upsertAudioTrack(layers,{id:'a'+i,assetId:sound.id,startMs:0,inMs:0,outMs:1000,volume:1,fadeInMs:0,fadeOutMs:0},[video,sound]);
 assert.throws(()=>planVoiceover(layers,[video,sound],0),/All audio layers/);
});
test('WAV has canonical 48k mono PCM header, actual sample values, strict time limit, no padding',async()=>{
 const a=new Float32Array(9600).fill(.5),b=new Float32Array(9600).fill(-.25);a[1]=1;b[1]=1;a[2]=-1;b[2]=-1;
 const wav=encodeVoiceoverWav([a,b],100),bytes=await wav.arrayBuffer(),view=new DataView(bytes);
 assert.equal(wav.type,'audio/wav');assert.equal(wav.size,44+4800*2);assert.equal(Buffer.from(bytes).toString('ascii',0,4),'RIFF');
 assert.equal(view.getUint32(4,true),wav.size-8);assert.equal(Buffer.from(bytes).toString('ascii',8,12),'WAVE');
 assert.equal(view.getUint16(20,true),1);assert.equal(view.getUint16(22,true),1);assert.equal(view.getUint32(24,true),48000);
 assert.equal(view.getUint16(34,true),16);assert.equal(view.getUint32(40,true),9600);assert.equal(view.getInt16(44,true),4096);assert.equal(view.getInt16(46,true),32767);assert.equal(view.getInt16(48,true),-32768);
 assert.equal(encodeVoiceoverWav([new Float32Array(5000)],6000).size,44+10000);
 assert.throws(()=>encodeVoiceoverWav([new Float32Array(4799)],1000),/too short/);
 assert.throws(()=>encodeVoiceoverWav([],1000),/decode/);
 assert.throws(()=>encodeVoiceoverWav([new Float32Array(4800),new Float32Array(4801)],1000),/decode/);
 assert.throws(()=>encodeVoiceoverWav([new Float32Array(4800).fill(NaN)],1000),/invalid samples/);
 assert.throws(()=>encodeVoiceoverWav([a],99),/time limit/);
});
const delay=(ms=0)=>new Promise(resolve=>setTimeout(resolve,ms));
function fakeBrowser(get:()=>Promise<unknown>,decodeReject=false){
 const globals=['window','navigator','MediaRecorder','OfflineAudioContext'] as const;
 const previous=globals.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)] as const);
 const set=(key:string,value:unknown)=>Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
 const stats={starts:0,stops:0,requests:0,recorderStops:0};
 const tracks=[{stop:()=>stats.stops++,addEventListener:()=>{}},{stop:()=>stats.stops++,addEventListener:()=>{}}];
 const stream={getTracks:()=>tracks,getAudioTracks:()=>tracks};
 class Recorder {
  static isTypeSupported=()=>true;state='inactive';mimeType='audio/webm;codecs=opus';
  ondataavailable:((e:{data:Blob})=>void)|null=null;onstop:(()=>void)|null=null;onerror:((e:unknown)=>void)|null=null;
  start(){stats.starts++;this.state='recording'}
  stop(){stats.recorderStops++;this.state='inactive';queueMicrotask(()=>{this.ondataavailable?.({data:new Blob(['fixture'])});this.onstop?.()})}
 }
 class Decoder {
  async decodeAudioData(){if(decodeReject)throw Error('fixture decode failed');return {sampleRate:VOICEOVER_SAMPLE_RATE,numberOfChannels:1,getChannelData:()=>new Float32Array(VOICEOVER_SAMPLE_RATE).fill(.25)}}
 }
 set('window',{isSecureContext:true});set('navigator',{mediaDevices:{getUserMedia:async (constraints:unknown)=>{assert.deepEqual(constraints,{audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});stats.requests++;return await get()}}});set('MediaRecorder',Recorder);set('OfflineAudioContext',Decoder);
 return {stats,stream,restore:()=>{for(const[key,descriptor]of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key)}}};
}
test('explicit stop and maximum timer yield bounded WAV with all fake microphone tracks stopped',async()=>{
 let env:ReturnType<typeof fakeBrowser>;env=fakeBrowser(async()=>env.stream);
 try{
  assert.equal(voiceoverSupported(),true);
  const c=new AbortController();let began=0;
  const capture=startVoiceoverCapture({maxDurationMs:350,signal:c.signal,onRecording:()=>began++});assert.equal(env.stats.requests,1);
  await delay();assert.equal(began,1);capture.stop();const blob=await capture.result;
  assert.equal(blob.type,'audio/wav');assert.equal(blob.size,44+350*96);assert.equal(env.stats.recorderStops,1);assert.ok(env.stats.stops>=2);
  const auto=startVoiceoverCapture({maxDurationMs:100,signal:new AbortController().signal,onRecording:()=>{}});const bounded=await auto.result;
  assert.equal(bounded.size,44+100*96);assert.equal(env.stats.starts,2);assert.equal(env.stats.recorderStops,2);
 }finally{env.restore()}
});
test('cancel pending permission stops late tracks without starting recorder; denial does not create one',async()=>{
 let grant!:(stream:unknown)=>void;const env=fakeBrowser(()=>new Promise(ok=>{grant=ok}));
 try{
  const c=new AbortController();const capture=startVoiceoverCapture({maxDurationMs:1000,signal:c.signal,onRecording:()=>assert.fail('must not start')});c.abort();await assert.rejects(capture.result,{name:'AbortError'});
  grant(env.stream);await delay();assert.equal(env.stats.starts,0);assert.equal(env.stats.stops,2)
 }finally{env.restore()}
 const denied=fakeBrowser(async()=>{throw new DOMException('denied','NotAllowedError')});
 try{
  await assert.rejects(startVoiceoverCapture({maxDurationMs:1000,signal:new AbortController().signal,onRecording:()=>assert.fail('denied')}).result,/permission was denied/);
  assert.equal(denied.stats.starts,0)
 }finally{denied.restore()}
});
test('cancel recording or decode failure releases all tracks and no asset is returned',async()=>{
 let env:ReturnType<typeof fakeBrowser>;env=fakeBrowser(async()=>env.stream);
 try{
  const c=new AbortController();const capture=startVoiceoverCapture({maxDurationMs:1000,signal:c.signal,onRecording:()=>{}});await delay();c.abort();await assert.rejects(capture.result,{name:'AbortError'});assert.ok(env.stats.stops>=2);assert.equal(env.stats.recorderStops,1)
 }finally{env.restore()}
 let invalid:ReturnType<typeof fakeBrowser>;invalid=fakeBrowser(async()=>invalid.stream,true);
 try{
  const capture=startVoiceoverCapture({maxDurationMs:1000,signal:new AbortController().signal,onRecording:()=>{}});await delay();capture.stop();await assert.rejects(capture.result,/fixture decode failed/);assert.ok(invalid.stats.stops>=2)
 }finally{invalid.restore()}
});
