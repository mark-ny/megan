import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,upsertImageOverlay,upsertVideoOverlay,upsertAudioTrack,setIndependentLayerFlag,moveImageOverlayStack,moveImageOverlay,resizeImageOverlayEdge,moveVideoOverlay,moveAudioTrack,removeImageOverlay,removeVideoOverlay,removeAudioTrack,upsertMotionKey,editMotionVisualAt,assetIsUsed,validateProject,parseProjectJson,DEFAULT_CLIP_VISUAL,type AssetMetadata} from '../src/lib/manual-editor/timeline';
import {planTrackAudio,drawImageOverlays,loadOverlayImages,loadTrackAudio} from '../src/lib/manual-editor/track-render';
import {loadVideoOverlayFrames,drawVideoOverlay} from '../src/lib/manual-editor/video-overlay-render';
const base:AssetMetadata={id:'v',name:'base.webm',mime:'video/webm',width:320,height:180,durationMs:6000,size:1000};
const assets:AssetMetadata[]=[base,{...base,id:'v2',name:'v2.webm'},...['a','b'].map(id=>({...base,id,name:id+'.png',mime:'image/png',durationMs:60000})),{id:'s',name:'noise.wav',mime:'audio/wav',width:1,height:1,durationMs:4000,size:1000}];
const motion={at:0,easing:'linear' as const,x:0,y:0,scale:1,rotation:0,opacity:1};
function make(){
 let p=appendClip(createProject(),'v',assets);
 p=upsertImageOverlay(p,{id:'i1',assetId:'a',startMs:1000,endMs:3000,visual:{...DEFAULT_CLIP_VISUAL,scale:.5},motionKeys:[motion]},assets);
 p=upsertImageOverlay(p,{id:'i2',assetId:'b',startMs:1500,endMs:3500},assets);
 p=upsertVideoOverlay(p,{id:'v2-layer',assetId:'v2',startMs:1000,inMs:0,outMs:2000},assets);
 return upsertAudioTrack(p,{id:'s1',assetId:'s',startMs:1000,inMs:100,outMs:2100,volume:1.5,fadeInMs:100,fadeOutMs:200},assets);
}
test('legacy absence, persisted non-destructive mute and visibility, original media references retained',()=>{
 const p=make(),original=JSON.stringify(p);
 let next=setIndependentLayerFlag(p,'audio','s1','muted',true,assets);
 assert.deepEqual(next.audioTracks![0],{...p.audioTracks![0],muted:true});
 assert.equal(planTrackAudio(next.audioTracks![0],0,6000),null);
 assert.deepEqual(setIndependentLayerFlag(next,'audio','s1','muted',false,assets),p);
 next=setIndependentLayerFlag(next,'image','i1','hidden',true,assets);
 next=setIndependentLayerFlag(next,'video','v2-layer','hidden',true,assets);
 assert.equal(next.overlays![0].hidden,true);assert.equal(next.videoOverlays![0].hidden,true);
 assert.ok(assetIsUsed(next,'a')&&assetIsUsed(next,'s')&&assetIsUsed(next,'v2'));
 assert.deepEqual(parseProjectJson(JSON.stringify(next),assets),next);
 assert.equal(JSON.stringify(p),original);
});
test('strict flags, canonical false and no wrong-kind or arbitrary updates',()=>{
 const p=make();
 assert.throws(()=>validateProject({...p,overlays:[{...p.overlays![0],hidden:1}]},assets),/Invalid independent layer flag/);
 assert.throws(()=>validateProject({...p,overlays:[{...p.overlays![0],muted:true}]},assets),/Unexpected/);
 assert.throws(()=>setIndependentLayerFlag(p,'audio','s1','hidden',true,assets),/Invalid/);
 assert.throws(()=>setIndependentLayerFlag(p,'image','missing','locked',true,assets),/no longer/);
 assert.deepEqual(validateProject({...p,overlays:[{...p.overlays![0],hidden:false,locked:false},p.overlays![1]]},assets),p);
});
test('lock prevents timing, motion, transforms, reorder/removal, but permits explicit hide/mute/unlock',()=>{
 const p=make(),locked=setIndependentLayerFlag(setIndependentLayerFlag(setIndependentLayerFlag(p,'image','i1','locked',true,assets),'audio','s1','locked',true,assets),'video','v2-layer','locked',true,assets);
 for(const edit of [
  ()=>moveImageOverlay(locked,'i1',0,assets),()=>resizeImageOverlayEdge(locked,'i1','end',3500,assets),
  ()=>editMotionVisualAt(locked,'image','i1',100,{x:.1},assets),()=>upsertMotionKey(locked,'image','i1',{...motion,at:50000},assets),
  ()=>moveImageOverlayStack(locked,'i1',1,assets),()=>moveImageOverlayStack(locked,'i2',-1,assets),
  ()=>removeImageOverlay(locked,'i1',assets),()=>moveAudioTrack(locked,'s1',0,assets),()=>removeAudioTrack(locked,'s1',assets),
  ()=>moveVideoOverlay(locked,'v2-layer',0,assets),()=>removeVideoOverlay(locked,'v2-layer',assets),
  ()=>upsertImageOverlay(locked,{...locked.overlays![0],locked:false},assets),
 ])assert.throws(edit,/Unlock this layer/);
 const hidden=setIndependentLayerFlag(locked,'image','i1','hidden',true,assets);
 assert.equal(hidden.overlays![0].locked,true);assert.equal(hidden.overlays![0].hidden,true);
 const unlocked=setIndependentLayerFlag(hidden,'image','i1','locked',false,assets);
 assert.equal(moveImageOverlay(unlocked,'i1',0,assets).overlays![0].hidden,true);
});
test('image stack swap changes only compositing order, no source/visual/timing or other tracks',()=>{
 const p=make(),next=moveImageOverlayStack(p,'i1',1,assets);
 assert.deepEqual(next.overlays,[p.overlays![1],p.overlays![0]]);
 assert.deepEqual(next.clips,p.clips);assert.deepEqual(next.videoOverlays,p.videoOverlays);assert.deepEqual(next.audioTracks,p.audioTracks);
 assert.deepEqual(moveImageOverlayStack(next,'i1',-1,assets),p);
});
test('all hidden/muted media require no cache decoder, hidden render emits no pixels',async()=>{
 let p=make();for(const id of ['i1','i2'])p=setIndependentLayerFlag(p,'image',id,'hidden',true,assets);
 p=setIndependentLayerFlag(p,'video','v2-layer','hidden',true,assets);p=setIndependentLayerFlag(p,'audio','s1','muted',true,assets);
 assert.equal((await loadOverlayImages(p,new Map())).size,0);assert.equal(await loadVideoOverlayFrames(p,new Map()),null);assert.equal((await loadTrackAudio(p,new Map(),{} as AudioContext)).size,0);
 drawImageOverlays({} as CanvasRenderingContext2D,p,2000);
 drawVideoOverlay({} as CanvasRenderingContext2D,p,2000);
});
