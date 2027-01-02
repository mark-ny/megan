import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,upsertVideoOverlay,updateClipCrop,updateVideoOverlayCrop,updateClipVisual,updateClipTemplateStyle,upsertMotionKey,trimClip,splitClip,updateClip,moveVideoOverlay,setIndependentLayerFlag,validateProject,parseProjectJson,validateVideoCrop,DEFAULT_CLIP_VISUAL,type AssetMetadata} from '../src/lib/manual-editor/timeline';
import {videoCropGeometry} from '../src/lib/manual-editor/video-crop-geometry';
import {drawManualFrame} from '../src/lib/manual-editor/export';
import {videoOverlayKey,type VideoOverlayFrames} from '../src/lib/manual-editor/video-overlay-render';
const meta:AssetMetadata={id:'v',name:'base.webm',mime:'video/webm',width:320,height:180,durationMs:6000,size:1000};
const assets=[meta,{...meta,id:'v2',name:'v2.webm'}];
const crop={left:.5,right:0,top:0,bottom:0};
function make(){return upsertVideoOverlay(appendClip(createProject(),'v',assets),{id:'overlay',assetId:'v2',startMs:1000,inMs:0,outMs:2000,visual:{...DEFAULT_CLIP_VISUAL,scale:.5}},assets)}
test('video crop roundtrips, is optional and preserves source/visual/motion',()=>{
 const p=make(),before=JSON.stringify(p),a=updateClipCrop(p,p.clips[0].id,crop,assets),b=updateVideoOverlayCrop(a,'overlay',crop,assets);
 assert.deepEqual(a.clips[0],{...p.clips[0],crop});assert.deepEqual(b.videoOverlays![0],{...p.videoOverlays![0],crop});
 assert.deepEqual(parseProjectJson(JSON.stringify(b),assets),b);assert.equal(JSON.stringify(p),before);
 const reset=updateVideoOverlayCrop(updateClipCrop(b,p.clips[0].id,null,assets),'overlay',null,assets);assert.deepEqual(reset,p);
});
test('strict validation, source bounds and locked V2',()=>{
 const p=make();
 for(const bad of [null,{}, {...crop,left:NaN},{...crop,left:.96},{...crop,left:.8,right:.3},{...crop,top:.6,bottom:.5},{...crop,file:'url'},{...crop,left:'50'}])assert.throws(()=>validateVideoCrop(bad));
 assert.deepEqual(validateVideoCrop({left:.5,right:.45,top:0,bottom:0}),{left:.5,right:.45,top:0,bottom:0});
 assert.throws(()=>validateProject({...p,clips:[{...p.clips[0],crop:{...crop,top:5}}]},assets));
 const locked=setIndependentLayerFlag(p,'video','overlay','locked',true,assets);assert.throws(()=>updateVideoOverlayCrop(locked,'overlay',crop,assets),/Unlock/);
});
test('ordinary trim/speed/split and motion preserve crop; V2 changes retain crop and flags',()=>{
 let p=make();p=updateClipCrop(p,p.clips[0].id,crop,assets);p=updateVideoOverlayCrop(p,'overlay',crop,assets);
 const id=p.clips[0].id;
 p=updateClipVisual(p,id,{scale:1.5},assets);p=updateClipTemplateStyle(p,id,{motion:'zoom-in',intensity:.5},assets);p=upsertMotionKey(p,'video',id,{at:0,easing:'linear',x:.1,y:0,scale:1.5,rotation:5,opacity:1},assets);
 assert.deepEqual(p.clips[0].crop,crop);
 const trimmed=trimClip(p,id,0,5000,assets),sped=updateClip(p,id,{speed:1.5},assets),split=splitClip(p,id,2000,assets);
 assert.deepEqual(trimmed.clips[0].crop,crop);assert.deepEqual(sped.clips[0].crop,crop);assert.ok(split.clips.every(c=>c.crop?.left===.5));
 const moved=moveVideoOverlay(p,'overlay',3000,assets);assert.deepEqual(moved.videoOverlays![0].crop,crop);
 const previous=p.videoOverlays![0],{crop:_,...rest}=previous;
 assert.deepEqual(upsertVideoOverlay(p,{...rest,visual:{...DEFAULT_CLIP_VISUAL,scale:.8}},assets).videoOverlays![0].crop,crop);
});
test('geometry fits retained frame, template scale and unchanged legacy destination',()=>{
 const full=videoCropGeometry(undefined,DEFAULT_CLIP_VISUAL,320,180,640,360);
 assert.deepEqual(full,{sx:0,sy:0,sw:320,sh:180,width:640,height:360,cropped:false});
 assert.deepEqual(videoCropGeometry(crop,DEFAULT_CLIP_VISUAL,320,180,640,360),{sx:160,sy:0,sw:160,sh:180,width:320,height:360,cropped:true});
 const cover=videoCropGeometry(crop,{fit:'cover',scale:.5},320,180,640,360,1.25);
 assert.equal(cover.width,400);assert.equal(cover.height,450);
 assert.throws(()=>videoCropGeometry(crop,DEFAULT_CLIP_VISUAL,0,180,640,360));
});
test('shared draw graph applies real 9-argument crop to V1 and V2, full legacy 5-argument paths unchanged',()=>{
 const p=make(),v={readyState:2,videoWidth:320,videoHeight:180},frame={width:160,height:90},cache={key:videoOverlayKey(p.videoOverlays![0]),frames:Array(48).fill(frame),width:160,height:90} as unknown as VideoOverlayFrames;
 const calls:unknown[][]=[],translates:number[][]=[];
 const ctx={canvas:{width:640,height:360},save(){},restore(){},setTransform(){},fillRect(){},translate(...v:number[]){translates.push(v)},rotate(){},drawImage(...args:unknown[]){calls.push(args)}} as unknown as CanvasRenderingContext2D;
 drawManualFrame(ctx,v as HTMLVideoElement,p,1500,undefined,cache);
 assert.deepEqual(calls,[ [v,-320,-180,640,360],[frame,-160,-90,320,180] ]);
 calls.length=0;
 const both=updateVideoOverlayCrop(updateClipCrop(p,p.clips[0].id,crop,assets),'overlay',{left:0,right:.5,top:0,bottom:0},assets);
 drawManualFrame(ctx,v as HTMLVideoElement,both,1500,undefined,cache);
 assert.deepEqual(calls,[[v,160,0,160,180,-160,-180,320,360],[frame,0,0,80,90,-80,-90,160,180]]);
 assert.equal(videoOverlayKey(both.videoOverlays![0]),cache.key);
});

test('freeze and stepped ramp preserve normalized native source crop',async()=>{
 const {planFreeze,insertFreeze,applySteppedRamp}=await import('../src/lib/manual-editor/advanced-timing');
 const p=make(),id=p.clips[0].id,a=updateClipCrop(p,id,crop,assets);
 const derived={...meta,id:'freeze',name:'Hold.webm',durationMs:1001};
 const inserted=insertFreeze(a,planFreeze(a,2000,1000,assets),derived,[...assets,derived]).project;
 assert.ok(inserted.clips.every(c=>c.crop?.left===.5));
 const ramp=applySteppedRamp(a,id,[.5,1,2],assets);
 assert.ok(ramp.clips.every(c=>c.crop?.left===.5));
 assert.deepEqual(a.videoOverlays,inserted.videoOverlays);
});
