import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,upsertAudioTrack,moveAudioTrack,nudgeAudioTrack,trimAudioTrackEdge,stretchAudioTrackEdge,
 audioTrackDuration,audioTrackRate,validateProject,parseProjectJson,trimClip,type AudioTrack,type AssetMetadata} from '../src/lib/manual-editor/timeline';
const v:AssetMetadata={id:'v',name:'video.webm',mime:'video/webm',width:300,height:200,durationMs:10000,size:1024};
const a:AssetMetadata={id:'a',name:'sound.wav',mime:'audio/wav',width:1,height:1,durationMs:12000,size:1024};
const assets=[v,a];
const legacy:AudioTrack={id:'sound',assetId:'a',startMs:2000,inMs:1000,outMs:4000,volume:1,fadeInMs:1000,fadeOutMs:500};
const make=(track=legacy)=>upsertAudioTrack(appendClip(createProject(),'v',assets),track,assets);
test('legacy track remains exact, boosted and stretched tracks persist in same project schema',()=>{
 const p=make(),original=JSON.stringify(p);
 assert.deepEqual(parseProjectJson(original,assets),p);
 assert.deepEqual(p.audioTracks,[legacy]);assert.equal(audioTrackDuration(legacy),3000);assert.equal(audioTrackRate(legacy),1);
 const boosted=upsertAudioTrack(p,{...legacy,volume:2,outputDurationMs:6000},assets);
 assert.equal(boosted.audioTracks![0].volume,2);assert.equal(audioTrackRate(boosted.audioTracks![0]),.5);
 assert.deepEqual(parseProjectJson(JSON.stringify(boosted),assets),boosted);
 assert.equal(JSON.stringify(p),original);
});
test('drag and keyboard nudge round and clamp to both timeline bounds without modifying clip length or inputs',()=>{
 const p=make();
 const atEnd=moveAudioTrack(p,'sound',999999,assets);assert.equal(atEnd.audioTracks![0].startMs,7000);
 const atStart=nudgeAudioTrack(atEnd,'sound',-8000,assets);assert.deepEqual(atStart.audioTracks![0],{...legacy,startMs:0});
 const rounded=nudgeAudioTrack(atStart,'sound',123.6,assets);assert.equal(rounded.audioTracks![0].startMs,124);
 assert.deepEqual(p.audioTracks,[legacy]);
 assert.throws(()=>moveAudioTrack(p,'sound',NaN,assets),/Invalid audio edit/);
 assert.throws(()=>nudgeAudioTrack(p,'missing',0,assets),/no longer/);
});
test('ordinary trim can shrink and extend within original source and preserve the opposite edge',()=>{
 const p=make();
 const left=trimAudioTrackEdge(p,'sound','start',3000,assets);assert.deepEqual(left.audioTracks![0],{...legacy,startMs:3000,inMs:2000});
 const earlier=trimAudioTrackEdge(p,'sound','start',-10,assets);assert.deepEqual(earlier.audioTracks![0],{...legacy,startMs:1000,inMs:0});
 const later=trimAudioTrackEdge(p,'sound','end',12000,assets);assert.deepEqual(later.audioTracks![0],{...legacy,outMs:9000});
 const tiny=trimAudioTrackEdge(p,'sound','end',100,assets).audioTracks![0];
 assert.equal(audioTrackDuration(tiny),100);assert.equal(tiny.outMs,1100);
 assert.equal(tiny.fadeInMs+tiny.fadeOutMs,100);assert.equal(tiny.fadeInMs,67);
});
test('stretch preserves read range and anchor, clamps duration and fades, and uses pitch-changing resample rate',()=>{
 const p=make();
 const long=stretchAudioTrackEdge(p,'sound','end',99999,assets).audioTracks![0];
 assert.deepEqual(long,{...legacy,outputDurationMs:8000});assert.equal(audioTrackRate(long),.375);
 const short=stretchAudioTrackEdge(p,'sound','start',99999,assets).audioTracks![0];
 assert.equal(short.startMs,4250);assert.equal(audioTrackDuration(short),750);assert.equal(audioTrackRate(short),4);
 assert.equal(short.inMs,1000);assert.equal(short.outMs,4000);assert.equal(short.fadeInMs+short.fadeOutMs,750);
 const minRate=stretchAudioTrackEdge(make({...legacy,inMs:0,outMs:500,fadeInMs:0,fadeOutMs:0,startMs:0}),'sound','end',99999,assets).audioTracks![0];
 assert.equal(audioTrackDuration(minRate),2000);assert.equal(audioTrackRate(minRate),.25);
});
test('trim stretched clips keeps rate up to millisecond rounding and remains bounded at extreme rates',()=>{
 const p=make({...legacy,outputDurationMs:6001});
 for(const edge of ['start','end'] as const){
  for(const pos of [-1000,0,1999.75,2500,3500,5000,8000,9000,20000]){
   const t=trimAudioTrackEdge(p,'sound',edge,pos,assets).audioTracks![0];
   assert.ok(t.outMs>=t.inMs+100&&t.outMs<=a.durationMs&&t.inMs>=0);
   assert.ok(t.startMs>=0&&t.startMs+audioTrackDuration(t)<=10000);
   assert.ok(Math.abs((t.outMs-t.inMs)-audioTrackRate(p.audioTracks![0])*audioTrackDuration(t))<=1);
   assert.equal(edge==='start'?t.startMs+audioTrackDuration(t):t.startMs,edge==='start'?8001:2000);
  }
 }
 for(const outputDurationMs of [750,8000]){
  const q=make({...legacy,outputDurationMs,fadeInMs:10,fadeOutMs:10});
  for(const edge of ['start','end'] as const) for(const pos of [-1,9000]){
   const t=trimAudioTrackEdge(q,'sound',edge,pos,assets).audioTracks![0];
   assert.ok(audioTrackRate(t)>=.25&&audioTrackRate(t)<=4);
  }
 }
});
test('invalid output duration, rate, gain, fade or timeline bounds rejected, not silently truncated',()=>{
 for(const patch of [{outputDurationMs:0},{outputDurationMs:99},{outputDurationMs:333.3},{outputDurationMs:Infinity},{outputDurationMs:undefined},
  {outputDurationMs:700,fadeInMs:0,fadeOutMs:0},{outputDurationMs:9000},{outputDurationMs:2000,fadeOutMs:1200},{volume:2.001},{volume:NaN},{volume:-.1},
  {inMs:3901,outMs:4000,outputDurationMs:3000},{outMs:12001}]){
  assert.throws(()=>make({...legacy,...patch}));
 }
 const p=make({...legacy,outputDurationMs:6000});
 assert.throws(()=>trimClip(p,p.clips[0].id,0,7999,assets),/Trim or remove/);
 assert.throws(()=>stretchAudioTrackEdge(p,'sound','bad' as 'start',3000,assets),/Invalid audio edit edge/);
});
test('many integer-duration/source combinations stay valid at edge extremes and never mutate original state',()=>{
 for(let span=101;span<=4000;span+=173){
  for(const d of [Math.max(100,Math.ceil(span/4)),Math.min(7000,span*4),span]){
   const q=make({...legacy,inMs:1000,outMs:1000+span,outputDurationMs:d,fadeInMs:0,fadeOutMs:0});
   const before=JSON.stringify(q);
   for(const edge of ['start','end'] as const) for(const pos of [-800,3001,30002]){
    validateProject(trimAudioTrackEdge(q,'sound',edge,pos,assets),assets);
    validateProject(stretchAudioTrackEdge(q,'sound',edge,pos,assets),assets);
   }
   assert.equal(JSON.stringify(q),before);
  }
 }
});
