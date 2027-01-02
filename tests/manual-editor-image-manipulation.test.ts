import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,upsertImageOverlay,moveImageOverlay,nudgeImageOverlay,resizeImageOverlayEdge,DEFAULT_CLIP_VISUAL,validateProject,parseProjectJson,type ImageOverlay,type AssetMetadata} from '../src/lib/manual-editor/timeline';
const assets:AssetMetadata[]=[
 {id:'v',name:'video.webm',mime:'video/webm',width:320,height:180,durationMs:6000,size:1000},
 {id:'i',name:'image.png',mime:'image/png',width:100,height:120,durationMs:60000,size:1000},
 {id:'i2',name:'second.png',mime:'image/png',width:100,height:120,durationMs:60000,size:1000}];
const o:ImageOverlay={id:'first',assetId:'i',startMs:1000,endMs:2000,visual:{...DEFAULT_CLIP_VISUAL,rotation:45,x:.25,opacity:.4,brightness:1.25}};
const second={id:'second',assetId:'i2',startMs:1500,endMs:3000};
function make(){return upsertImageOverlay(upsertImageOverlay(appendClip(createProject(),'v',assets),o,assets),second,assets)}
test('moving rounds, bounds to timeline and preserves length and stack',()=>{
 const p=make(),right=moveImageOverlay(p,o.id,9000,assets);
 assert.deepEqual(right.overlays,[{...o,startMs:5000,endMs:6000},second]);
 const left=nudgeImageOverlay(right,o.id,-9000,assets);assert.deepEqual(left.overlays,[{...o,startMs:0,endMs:1000},second]);
 assert.equal(nudgeImageOverlay(left,o.id,49.7,assets).overlays![0].startMs,50);
 assert.deepEqual(p.overlays,[o,second]);assert.deepEqual(right.clips,p.clips);
});
test('resize anchors the opposite edge, clamps to minimum 100ms and timeline bounds',()=>{
 const p=make();let resized=resizeImageOverlayEdge(p,o.id,'start',9000,assets);
 assert.deepEqual(resized.overlays,[{...o,startMs:1900},second]);
 resized=resizeImageOverlayEdge(p,o.id,'start',-1,assets);assert.deepEqual(resized.overlays,[{...o,startMs:0},second]);
 resized=resizeImageOverlayEdge(p,o.id,'end',-1000,assets);assert.deepEqual(resized.overlays,[{...o,endMs:1100},second]);
 resized=resizeImageOverlayEdge(p,o.id,'end',50000,assets);assert.deepEqual(resized.overlays,[{...o,endMs:6000},second]);
 assert.deepEqual(parseProjectJson(JSON.stringify(resized),assets),resized);
 assert.deepEqual(p.overlays,[o,second]);
});
test('invalid positions, edges and identifiers fail closed',()=>{
 const p=make();assert.throws(()=>moveImageOverlay(p,o.id,NaN,assets),/Invalid image edit/);
 assert.throws(()=>resizeImageOverlayEdge(p,o.id,'end',Infinity,assets),/Invalid image edit/);
 assert.throws(()=>resizeImageOverlayEdge(p,o.id,'bad' as 'start',1000,assets),/Invalid image edit edge/);
 assert.throws(()=>nudgeImageOverlay(p,'missing',50,assets),/no longer/);
});
test('boundary combinations remain valid and unchanged source order',()=>{
 const p=make(),before=JSON.stringify(p);
 for(const edge of ['start','end'] as const) for(const ms of [-10,0,1050,1999,3000,6000,9000]){
  const next=resizeImageOverlayEdge(p,o.id,edge,ms,assets);
  assert.deepEqual(validateProject(next,assets),next);assert.equal(next.overlays![0].assetId,o.assetId);assert.deepEqual(next.overlays![0].visual,o.visual);assert.deepEqual(next.overlays![1],second);
 }
 assert.equal(JSON.stringify(p),before);
});
