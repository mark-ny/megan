import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,upsertVideoOverlay,upsertImageOverlay,upsertAudioTrack,upsertCaption,upsertMotionKey,removeClip,trimClip,updateClip,validateProject,parseProjectJson,projectDuration,DEFAULT_CLIP_VISUAL,MAX_DURATION_MS,type AssetMetadata,type VideoOverlay} from '../src/lib/manual-editor/timeline';
import {videoOverlayFrameIndex,videoOverlayKey} from '../src/lib/manual-editor/video-overlay-render';
const base:AssetMetadata={id:'base',name:'base.webm',mime:'video/webm',width:320,height:180,durationMs:10000,size:1000};
const source:AssetMetadata={...base,id:'v2',name:'v2.webm',durationMs:6000};
const image:AssetMetadata={...base,id:'image',name:'image.png',mime:'image/png',durationMs:MAX_DURATION_MS};
const audio:AssetMetadata={id:'audio',name:'noise.wav',mime:'audio/wav',width:1,height:1,durationMs:3000,size:1000};
const assets=[base,source,image,audio],layer:VideoOverlay={id:'v2-layer',assetId:'v2',startMs:2000,inMs:500,outMs:2500,visual:{...DEFAULT_CLIP_VISUAL,x:.2,opacity:.75,scale:.5}};
function make(layerValue=layer){
 let p=appendClip(createProject(),'base',assets);
 p=upsertVideoOverlay(p,layerValue,assets);
 p=upsertImageOverlay(p,{id:'image-layer',assetId:'image',startMs:500,endMs:1500,visual:{...DEFAULT_CLIP_VISUAL,scale:.5}},assets);
 p=upsertAudioTrack(p,{id:'audio-layer',assetId:'audio',startMs:1000,inMs:0,outMs:800,fadeInMs:0,fadeOutMs:0,volume:1},assets);
 p=upsertCaption(p,{id:'caption',startMs:500,endMs:2000,text:'Fixture'},assets);
 return upsertMotionKey(p,'image','image-layer',{at:0,easing:'linear',x:.2,y:0,scale:.5,rotation:0,opacity:.8},assets);
}
function assertIndependent(before:ReturnType<typeof make>,after:ReturnType<typeof make>){
 assert.deepEqual(after.videoOverlays,before.videoOverlays);assert.deepEqual(after.overlays,before.overlays);assert.deepEqual(after.audioTracks,before.audioTracks);assert.deepEqual(after.captions,before.captions);
 const a=after.videoOverlays![0],b=before.videoOverlays![0];assert.equal(videoOverlayKey(a),videoOverlayKey(b));
 for(const time of [1999,2000,2500,3999,4000])assert.equal(videoOverlayFrameIndex(a,time,48),videoOverlayFrameIndex(b,time,48));
 assert.deepEqual(parseProjectJson(JSON.stringify(after),assets),after);
}
test('ordinary native speed and trim change V1 total only; independent layer times stay exact',()=>{
 const p=make(),before=JSON.stringify(p),sped=updateClip(p,p.clips[0].id,{speed:2},assets);
 assert.equal(projectDuration(sped),5000);assertIndependent(p,sped);
 const trimmed=trimClip(p,p.clips[0].id,0,4500,assets);
 assert.equal(projectDuration(trimmed),4500);assertIndependent(p,trimmed);
 assert.equal(JSON.stringify(p),before);
});
test('ordinary trim, speed and removal reject timeline shrink that would erase V2',()=>{
 const p=make({...layer,startMs:7000}),before=JSON.stringify(p);
 assert.throws(()=>trimClip(p,p.clips[0].id,0,8000,assets),/video overlay.*past/);
 assert.throws(()=>updateClip(p,p.clips[0].id,{speed:2},assets),/video overlay.*past/);
 assert.throws(()=>removeClip(p,p.clips[0].id,assets),/video overlay.*past/);
 assert.equal(JSON.stringify(p),before);
});
test('base and image motion keys coexist with V2 static fields but cannot be applied to V2',()=>{
 const p=make(),before=JSON.stringify(p),motion=upsertMotionKey(p,'video',p.clips[0].id,{at:0,easing:'linear',x:.1,y:0,scale:1,rotation:5,opacity:1},assets);
 assert.ok(motion.clips[0].motionKeys?.length);assert.deepEqual(motion.videoOverlays,p.videoOverlays);assert.deepEqual(motion.overlays,p.overlays);
 assert.throws(()=>upsertMotionKey(p,'video',layer.id,{at:0,easing:'linear',x:.1,y:0,scale:1,rotation:0,opacity:1},assets),/motion layer no longer/);
 assert.throws(()=>validateProject({...p,videoOverlays:[{...layer,motionKeys:[{at:0,easing:'linear',x:0,y:0,scale:1,rotation:0,opacity:1}]}]},assets),/Unexpected/);
 assert.equal(JSON.stringify(p),before);
});
