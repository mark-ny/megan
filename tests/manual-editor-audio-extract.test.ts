import {test} from 'node:test';import assert from 'node:assert/strict';
import {planExtractAudio,applyExtractAudio,encodeExtractedWav,MAX_EXTRACT_SOURCE_MS,MAX_EXTRACT_SOURCE_BYTES} from '../src/lib/manual-editor/audio-extract';
import {audioTrackRate,projectDuration,validateProject,type Project,type AssetMetadata} from '../src/lib/manual-editor/timeline';

const source:AssetMetadata={id:'source',name:'source.webm',mime:'video/webm',durationMs:6000,width:320,height:180,size:1234};
const derived:AssetMetadata={id:'wav',name:'source – extracted.wav',mime:'audio/wav',durationMs:3000,width:1,height:1,size:44+3000*48*4};
const other:AssetMetadata={id:'other',name:'other.wav',mime:'audio/wav',durationMs:1000,width:1,height:1,size:8000};
const p:Project={version:1,name:'edit',aspect:'9:16',clips:[{id:'intro',assetId:source.id,inMs:0,outMs:1000,speed:1,volume:0},{id:'selected',assetId:source.id,inMs:1000,outMs:4000,speed:1.5,volume:.7}],captions:[{id:'caption',text:'Hello',startMs:200,endMs:1200}],audioTracks:[{id:'original-layer',assetId:other.id,startMs:0,inMs:0,outMs:1000,volume:0,fadeInMs:0,fadeOutMs:0,locked:true}]};
const inputs=[source,other];
test('plan derives selected trim, output start and rate from timeline, not playhead',()=>{
 const plan=planExtractAudio(p,'selected',inputs);
 assert.deepEqual(plan,{clipId:'selected',assetId:'source',inMs:1000,outMs:4000,speed:1.5,volume:.7,startMs:1000,durationMs:2000,sourceSpanMs:3000});
});
test('copy keeps original video audio and adds muted independent WAV in sync',()=>{
 const plan=planExtractAudio(p,'selected',inputs),res=applyExtractAudio(p,plan,'copy',derived,[...inputs,derived],'copy');
 assert.deepEqual(res.project.clips,p.clips);assert.equal(res.project.audioTracks!.length,2);
 const a=res.project.audioTracks![1];assert.equal(a.muted,true);assert.equal(a.volume,.7);assert.equal(a.startMs,1000);assert.equal(a.inMs,0);assert.equal(a.outMs,3000);assert.equal(a.outputDurationMs,2000);assert.equal(audioTrackRate(a),1.5);assert.deepEqual(res.project.captions,p.captions);assert.deepEqual(res.project.audioTracks![0],p.audioTracks![0]);
 assert.equal(projectDuration(res.project),projectDuration(p));assert.equal(res.trackId,'copy');
});
test('detach mutes only the selected clip, preserving original gain in the new independent layer',()=>{
 const plan=planExtractAudio(p,'selected',inputs),res=applyExtractAudio(p,plan,'detach',derived,[...inputs,derived],'detached');
 assert.deepEqual(res.project.clips,[p.clips[0],{...p.clips[1],volume:0}]);assert.equal(res.project.audioTracks![1].volume,.7);assert.equal(res.project.audioTracks![1].muted,undefined);
 assert.deepEqual(validateProject(JSON.parse(JSON.stringify(res.project)),[...inputs,derived]),res.project);
 assert.equal(p.clips[1].volume,.7);assert.equal(p.audioTracks!.length,1);
});
test('muted source remains silent on detach, independently editable later',()=>{
 const muted={...p,clips:[p.clips[0],{...p.clips[1],volume:0}]};
 const r=applyExtractAudio(muted,planExtractAudio(muted,'selected',inputs),'detach',derived,[...inputs,derived],'detached');
 assert.equal(r.project.audioTracks![1].muted,true);assert.equal(r.project.audioTracks![1].volume,1);
});
test('fractional boundaries remain inside selected clip and never spill into a neighbor',()=>{
 const fractional:Project={...p,clips:[{...p.clips[0],outMs:1001,speed:1.5},p.clips[1]]};
 const plan=planExtractAudio(fractional,'selected',inputs);assert.equal(plan.startMs,668);assert.equal(plan.durationMs,1999);
 const r=applyExtractAudio(fractional,plan,'detach',derived,[...inputs,derived],'detached');
 assert.ok(r.project.audioTracks![1].startMs+r.project.audioTracks![1].outputDurationMs!<=projectDuration(fractional));assert.ok(Math.abs(audioTrackRate(r.project.audioTracks![1])-1.5)<.002);
});
test('invalid selection, oversized source, unavailable slots and insufficient output time fail before native decode',()=>{
 assert.throws(()=>planExtractAudio(p,'missing',inputs),/Select/);
 assert.throws(()=>planExtractAudio(p,'selected',[{...source,durationMs:MAX_EXTRACT_SOURCE_MS+1},other]),/60 seconds/);
 assert.throws(()=>planExtractAudio(p,'selected',[{...source,size:MAX_EXTRACT_SOURCE_BYTES+1},other]),/24 MiB/);
 assert.throws(()=>planExtractAudio(p,'selected',[...inputs,...Array.from({length:6},(_,i)=>({...source,id:'another'+i}))]),/media slot/);
 assert.throws(()=>planExtractAudio({...p,audioTracks:Array.from({length:4},(_,i)=>({...p.audioTracks![0],id:'audio'+i}))},'selected',inputs),/audio layer/);
 assert.throws(()=>planExtractAudio({...p,captions:[],clips:[p.clips[0],{...p.clips[1],outMs:1100,speed:2}]},'selected',inputs),/100 ms of output/);
 assert.throws(()=>planExtractAudio(p,'selected',[...inputs,{...source,id:'large1',size:100*1024*1024},{...source,id:'large2',size:104500000}]),/storage/);
});
test('stale rate, source trim, gain or output position and fake WAV metadata cannot commit',()=>{
 const plan=planExtractAudio(p,'selected',inputs);
 for(const patch of [{speed:1 as const},{inMs:1100},{volume:.9}]){
  assert.throws(()=>applyExtractAudio({...p,clips:[p.clips[0],{...p.clips[1],...patch}]},plan,'detach',derived,[...inputs,derived]),/changed/);
 }
 assert.throws(()=>applyExtractAudio({...p,clips:[p.clips[1],p.clips[0]]},plan,'detach',derived,[...inputs,derived]),/changed/);
 assert.throws(()=>applyExtractAudio(p,plan,'detach',{...derived,size:123},[...inputs,{...derived,size:123}]),/verified WAV/);
 assert.throws(()=>applyExtractAudio(p,plan,'detach',derived,inputs),/verified WAV/);
});
test('actual PCM16 RIFF channel order, source offset and length are exact',()=>{
 const left=new Float32Array(48000),right=new Float32Array(48000);
 left[4800]=.5;right[4800]=-.5;left[4801]=1;right[4801]=-1;left[4799]=-.95;right[9600]=.95;
 const {bytes,peak}=encodeExtractedWav([left,right],100,200),v=new DataView(bytes);
 assert.equal(peak,32768);assert.equal(bytes.byteLength,44+4800*4);
 assert.equal(Buffer.from(bytes,0,4).toString(),'RIFF');assert.equal(Buffer.from(bytes,8,4).toString(),'WAVE');assert.equal(v.getUint16(22,true),2);assert.equal(v.getUint32(24,true),48000);assert.equal(v.getUint32(40,true),4800*4);
 assert.deepEqual([44,46,48,50,52,54].map(i=>v.getInt16(i,true)),[16384,-16384,32767,-32768,0,0]);assert.equal(v.getInt16(bytes.byteLength-2,true),0);
 const mono=encodeExtractedWav([left],100,200).bytes;assert.equal(mono.byteLength,44+4800*2);assert.equal(new DataView(mono).getUint16(22,true),1);
});
test('short codec padding tail becomes zeros; silence, non-finite or unverifiable samples are rejected',()=>{
 const ch=new Float32Array(4800);ch[4700]=.3;const result=encodeExtractedWav([ch],0,200);
 assert.equal(result.bytes.byteLength,44+9600*2);assert.equal(new DataView(result.bytes).getInt16(44+9599*2,true),0);
 assert.throws(()=>encodeExtractedWav([new Float32Array(48000)],0,100),/no audible/);
 assert.throws(()=>encodeExtractedWav([ch],0,221),/timing differs/);
 ch[0]=Number.NaN;assert.throws(()=>encodeExtractedWav([ch],0,100),/invalid samples/);
 assert.throws(()=>encodeExtractedWav([ch,ch,ch],0,100),/Invalid bounded/);
});
