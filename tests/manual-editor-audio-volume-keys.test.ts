import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,upsertAudioTrack,upsertAudioVolumeKey,removeAudioVolumeKey,clearAudioVolumeKeys,editAudioVolumeAt,setIndependentLayerFlag,moveAudioTrack,stretchAudioTrackEdge,trimAudioTrackEdge,parseProjectJson,validateProject,type AssetMetadata,type AudioTrack} from '../src/lib/manual-editor/timeline';
import {audioVolumeAt,audioEffectiveGainAt,audioTrackAudible,audioVolumeTick,MAX_AUDIO_VOLUME_KEYS} from '../src/lib/manual-editor/audio-volume-keyframes';
import {planTrackAudio,scheduleTrackAudio} from '../src/lib/manual-editor/track-render';
const assets:AssetMetadata[]=[{id:'v',name:'base.webm',mime:'video/webm',width:320,height:180,durationMs:10000,size:1000},{id:'a',name:'noise.wav',mime:'audio/wav',width:1,height:1,durationMs:6000,size:1000}];
const track:AudioTrack={id:'sound',assetId:'a',startMs:1000,inMs:500,outMs:2500,volume:.6,fadeInMs:500,fadeOutMs:250};
const make=(t=track)=>upsertAudioTrack(appendClip(createProject(),'v',assets),t,assets);
const keyed:AudioTrack={...track,volumeKeys:[{at:0,volume:0},{at:250000,volume:2},{at:1000000,volume:.5}]};
test('absolute linear volume keys multiply fade, hold boundaries and obey mute',()=>{
 assert.equal(audioVolumeAt(keyed,250),1);assert.equal(audioEffectiveGainAt(keyed,250),.5);
 assert.equal(audioEffectiveGainAt(keyed,1000),1.5);assert.equal(audioEffectiveGainAt(keyed,-1),0);assert.equal(audioEffectiveGainAt(keyed,2000),0);
 const held={...track,volumeKeys:[{at:250000,volume:.2},{at:750000,volume:1.2}]};
 assert.equal(audioVolumeAt(held,0),.2);assert.equal(audioVolumeAt(held,2000),1.2);
 assert.equal(audioVolumeAt(track,500),.6);assert.equal(audioVolumeTick(500,2000),250000);
 assert.equal(audioTrackAudible({...keyed,volume:0}),true);assert.equal(audioTrackAudible({...keyed,muted:true}),false);
 assert.equal(audioTrackAudible({...track,volumeKeys:[{at:0,volume:0}]}),false);
});
test('strict validation, CRUD, edit at playhead, roundtrip and restore base',()=>{
 const p=make(),before=JSON.stringify(p);
 let q=upsertAudioVolumeKey(p,'sound',{at:250000,volume:1.2},assets);
 q=editAudioVolumeAt(q,'sound',1000,.2,assets);
 assert.deepEqual(q.audioTracks![0].volumeKeys,[{at:250000,volume:1.2},{at:500000,volume:.2}]);
 assert.deepEqual(parseProjectJson(JSON.stringify(q),assets),q);
 assert.throws(()=>upsertAudioVolumeKey(q,'sound',{at:500000,volume:2},assets,250000),/Another audio/);
 q=upsertAudioVolumeKey(q,'sound',{at:200000,volume:1.1},assets,250000);
 q=removeAudioVolumeKey(q,'sound',200000,assets);assert.equal(q.audioTracks![0].volumeKeys?.length,1);
 assert.deepEqual(clearAudioVolumeKeys(q,'sound',assets),p);assert.equal(JSON.stringify(p),before);
 for(const keys of [[{at:-1,volume:1}],[{at:1.1,volume:1}],[{at:0,volume:2.1}],[{at:0,volume:NaN}],[{at:0,volume:1,bad:true}],[{at:0,volume:1},{at:0,volume:2}],Array.from({length:MAX_AUDIO_VOLUME_KEYS+1},(_,i)=>({at:i,volume:1}))])assert.throws(()=>validateProject({...p,audioTracks:[{...track,volumeKeys:keys}]},assets));
 assert.deepEqual(validateProject({...p,audioTracks:[{...track,volumeKeys:[]}]},assets),p);
});
test('locks prevent editing, mute, move and trim/stretch preserve keys',()=>{
 const p=make(keyed),locked=setIndependentLayerFlag(p,'audio','sound','locked',true,assets);
 assert.throws(()=>editAudioVolumeAt(locked,'sound',500,.8,assets),/Unlock/);
 assert.throws(()=>removeAudioVolumeKey(locked,'sound',0,assets),/Unlock/);
 assert.throws(()=>clearAudioVolumeKeys(locked,'sound',assets),/Unlock/);
 const muted=setIndependentLayerFlag(p,'audio','sound','muted',true,assets),moved=moveAudioTrack(muted,'sound',3000,assets);
 assert.deepEqual(moved.audioTracks![0].volumeKeys,keyed.volumeKeys);assert.equal(moved.audioTracks![0].muted,true);
 const stretched=stretchAudioTrackEdge(p,'sound','end',5000,assets).audioTracks![0];assert.equal(audioVolumeAt(stretched,1000),2);
 const trimmed=trimAudioTrackEdge(p,'sound','end',2000,assets).audioTracks![0];assert.equal(audioVolumeAt(trimmed,250),2);
 assert.deepEqual(stretched.volumeKeys,keyed.volumeKeys);assert.deepEqual(trimmed.volumeKeys,keyed.volumeKeys);
});
test('schedule uses separate exact gain curves at resume including partial fades',()=>{
 const plan=planTrackAudio(keyed,1250,2500)!;
 assert.equal(plan.whenMs,0);assert.equal(plan.sourceMs,750);assert.equal(plan.durationMs,1250);
 assert.deepEqual(plan.gainPoints,[{atMs:0,gain:1},{atMs:250,gain:2},{atMs:1250,gain:1}]);
 assert.deepEqual(plan.fadePoints,[{atMs:0,gain:.5},{atMs:250,gain:1},{atMs:1250,gain:1}]);
 assert.equal(planTrackAudio({...keyed,muted:true},0,4000),null);
 assert.deepEqual(planTrackAudio(track,1250,1500),{assetId:'a',whenMs:0,sourceMs:750,durationMs:250,rate:1,gainPoints:[{atMs:0,gain:.3},{atMs:250,gain:.6}]});
});
test('scheduler invokes native gain/fade automation separately, starts source correctly and disposes both',()=>{
 type Event=[string,number,number];const events:Event[][]=[],connections:unknown[][]=[],stopped:number[]=[];
 function gain(){const log:Event[]=[];events.push(log);const node={gain:{setValueAtTime(v:number,t:number){log.push(['set',v,t])},linearRampToValueAtTime(v:number,t:number){log.push(['ramp',v,t])}},connect(to:unknown){connections.push([node,to])},disconnect(){stopped.push(1)}};return node}
 const start:number[][]=[];const source={buffer:null,playbackRate:{setValueAtTime(){}},connect(to:unknown){connections.push([source,to])},start(...args:number[]){start.push(args)},stop(){stopped.push(1)},disconnect(){stopped.push(1)}};
 const context={currentTime:5,createBufferSource:()=>source,createGain:gain},destination={};
 const mix=scheduleTrackAudio(context as unknown as AudioContext,destination as AudioNode,[keyed],new Map([['a',{duration:6} as AudioBuffer]]),1250,2500,5);
 assert.deepEqual(events,[[['set',1,5],['ramp',2,5.25],['ramp',1,6.25]],[['set',.5,5],['ramp',1,5.25],['ramp',1,6.25]]]);
 assert.equal(connections.length,3);assert.deepEqual(start,[[5,.75,1.25]]);mix.dispose();mix.dispose();assert.equal(stopped.length,4);
});
