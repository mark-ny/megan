import test from 'node:test';
import assert from 'node:assert/strict';
import {outputFrameCount,outputFrameIndex,outputFrameUs,stepOutputFrame} from '../src/lib/manual-editor/output-frames';
import {planFrames} from '../src/lib/manual-editor/offline/plan';
import {createProject,appendClip,addTimelineMarker,removeTimelineMarker,parseProjectJson,validateProject,trimClip,updateClip,locatePlayhead,projectDuration,type AssetMetadata} from '../src/lib/manual-editor/timeline';
const asset:AssetMetadata={id:'a',name:'local.webm',durationMs:1329,width:320,height:180,mime:'video/webm',size:100};
const assets=[asset];
const initial=()=>appendClip(createProject(),asset.id,assets);
test('output frame clock matches deterministic export exactly including rounded microseconds and fractional tail',()=>{
 const p=initial(),n=outputFrameCount(projectDuration(p)),plan=planFrames(p.clips);
 assert.equal(n,plan.length);
 let position=0;
 for(let i=0;i<n;i++){
  assert.equal(position,plan[i].timestampUs/1000);
  assert.equal(outputFrameIndex(position,projectDuration(p)),i);
  assert.equal(outputFrameUs(i),plan[i].timestampUs);
  const next=stepOutputFrame(position,projectDuration(p),1);
  if(i===n-1)assert.equal(next,null);else position=next!;
 }
 for(let i=n-1;i>0;i--)position=stepOutputFrame(position,projectDuration(p),-1)!;
 assert.equal(position,0);assert.equal(stepOutputFrame(0,1329,-1),null);
 assert.equal(stepOutputFrame(1329,1329,-1),plan.at(-1)!.timestampUs/1000);
 assert.equal(stepOutputFrame(75,1329,-1),41.667);
 assert.equal(stepOutputFrame(75,1329,1),83.333);
 assert.equal(outputFrameCount(0),0);assert.equal(stepOutputFrame(0,0,1),null);
});
test('output grid maps trimmed/speed-adjusted sources and clip boundary rather than adding source milliseconds',()=>{
 let p=initial();const id=p.clips[0].id;p=trimClip(p,id,100,700,assets);p=updateClip(p,id,{speed:2},assets);p=appendClip(p,asset.id,assets);
 const plans=planFrames(p.clips),before=plans.find(x=>x.clipIndex===0&&x.index===7)!,after=plans[8];
 assert.equal(before.timestampUs,291667);assert.equal(after.timestampUs,333333);assert.equal(after.clipIndex,1);
 assert.ok(Math.abs(locatePlayhead(p,before.timestampUs/1000)!.sourceMs-before.sourceMs)<1e-7);
 assert.ok(Math.abs(locatePlayhead(p,after.timestampUs/1000)!.sourceMs-after.sourceMs)<1e-7);
});
test('marker local roundtrip, ordering, labels, independent original output clock, no legacy shape changes',()=>{
 const p=initial(),a=addTimelineMarker(p,500,'Hook',assets),b=addTimelineMarker(a,41.667,'',assets);
 assert.equal(p.markers,undefined);assert.equal(b.markers![0].atUs,41667);assert.equal(b.markers![0].label,undefined);assert.equal(b.markers![1].label,'Hook');
 assert.deepEqual(parseProjectJson(JSON.stringify(b),assets),b);
 assert.deepEqual(validateProject(p,assets),p);
 const trimmed=trimClip(b,p.clips[0].id,0,300,assets);
 assert.deepEqual(trimmed.markers,b.markers);assert.equal(projectDuration(trimmed),300);
 const removed=removeTimelineMarker(trimmed,b.markers![0].id,assets);
 assert.deepEqual(removed.markers,[b.markers![1]]);assert.equal(trimmed.markers!.length,2);
});
test('markers reject unsafe fields, labels, invalid time, invalid ids and duplicates',()=>{
 const p=initial(),a=addTimelineMarker(p,0,'Intro',assets),m=a.markers![0];
 assert.throws(()=>addTimelineMarker(p,1500,'Bad',assets));
 assert.throws(()=>addTimelineMarker(p,0,'bad\nlabel',assets));
 assert.throws(()=>validateProject({...a,markers:[{...m,atUs:-1}]},assets));
 assert.throws(()=>validateProject({...a,markers:[{...m,html:'<script>'}]},assets));
 assert.throws(()=>validateProject({...a,markers:[m,m]},assets));
 assert.throws(()=>validateProject({...a,markers:[{...m,id:'__proto__'}]},assets));
});
