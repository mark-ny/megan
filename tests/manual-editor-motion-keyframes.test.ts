import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DEFAULT_CLIP_VISUAL,validateProject,parseProjectJson,upsertMotionKey,removeMotionKey,clearMotionKeys,editMotionVisualAt,trimClip,splitClip,updateClip,resizeImageOverlayEdge,moveImageOverlay,type AssetMetadata,type Project} from '../src/lib/manual-editor/timeline';
import {easeMotionTS,installMotionBloodEase,motionBloodReady,motionVisualAt,motionTick,motionTime,splitMotionKeys,sliceMotionKeys,MOTION_TICKS,MOTION_EASINGS,type MotionKeyframe} from '../src/lib/manual-editor/motion-keyframes';
import {createCreativeBloodKernel} from '../src/lib/manual-editor/creative-blood';
const base=DEFAULT_CLIP_VISUAL;
const assets:AssetMetadata[]=[{id:'v',name:'video.webm',durationMs:6000,width:320,height:180,mime:'video/webm',size:100},{id:'i',name:'photo.png',durationMs:60000,width:80,height:80,mime:'image/png',size:100}];
const project:Project={version:1,name:'Motion test',aspect:'16:9',clips:[{id:'clip',assetId:'v',inMs:0,outMs:4000,speed:1,volume:0}],captions:[],overlays:[{id:'overlay',assetId:'i',startMs:500,endMs:2500,visual:{...base,scale:.5}}]};
const key=(at:number,x=0,easing:MotionKeyframe['easing']='linear',scale=1):MotionKeyframe=>({at,x,y:0,scale,rotation:0,opacity:1,easing});
const close=(a:number,b:number,tolerance=.00002)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);
test('legacy untouched and immutable optional model round trip',()=>{
 assert.deepEqual(validateProject(project,assets),project);
 const one=upsertMotionKey(project,'video','clip',key(0,-.5,'ease-in-out'),assets);
 const two=upsertMotionKey(one,'video','clip',{...key(MOTION_TICKS,.5),rotation:90,opacity:.5,scale:1.5},assets);
 assert.equal(project.clips[0].motionKeys,undefined);assert.equal(one.clips[0].motionKeys?.length,1);
 assert.deepEqual(parseProjectJson(JSON.stringify(two),assets),two);
 const removed=removeMotionKey(two,'video','clip',0,assets);assert.equal(removed.clips[0].motionKeys?.length,1);
 assert.equal(clearMotionKeys(removed,'video','clip',assets).clips[0].motionKeys,undefined);
});
test('strict key shapes, ordered times, per-layer/pool caps, image-only range',()=>{
 const invalid=(motionKeys:any)=>({...project,clips:[{...project.clips[0],motionKeys}]});
 for(const keys of [[key(1),key(1)],[key(2),key(1)],[{...key(0),at:-1}],[{...key(0),scale:4}],[{...key(0),easing:'bad'}],[{...key(0),opacity:2}],[{...key(0),attachment:'x'}],[{...key(0),easeFrom:.8,easeTo:.2}],[...Array.from({length:13},(_,i)=>key(i))]])assert.throws(()=>validateProject(invalid(keys),assets));
 const many={...project,overlays:[],clips:Array.from({length:9},(_,i)=>({...project.clips[0],id:'clip'+i,outMs:1000,motionKeys:Array.from({length:12},(_,n)=>key(n))}))};
 assert.throws(()=>validateProject(many,assets),/96 motion/);
 const image=upsertMotionKey(project,'image','overlay',key(0,0,'linear',5),assets);
 assert.equal(image.overlays?.[0].motionKeys?.[0].scale,5);
 assert.throws(()=>upsertMotionKey(project,'image','overlay',key(0,0,'linear',.09),assets));
 const duplicate=upsertMotionKey(upsertMotionKey(project,'video','clip',key(0),assets),'video','clip',key(MOTION_TICKS),assets);
 assert.throws(()=>upsertMotionKey(duplicate,'video','clip',key(MOTION_TICKS),assets,0),/already uses/);
});
test('exact endpoints, held poses, vector interpolation and explicit cubic easing',()=>{
 const keys=[{...key(200000,-.5,'ease-in'),y:-.4,scale:.5,rotation:-90,opacity:0},{...key(800000,.5),y:.4,scale:2,rotation:90,opacity:1}];
 const before=motionVisualAt(base,keys,100,1000),after=motionVisualAt(base,keys,999,1000),middle=motionVisualAt(base,keys,500,1000);
 assert.equal(before.x,-.5);assert.equal(after.x,.5);close(middle.x,-.375);close(middle.y,-.3);close(middle.scale,.6875);close(middle.rotation,-67.5);close(middle.opacity,.125);
 assert.equal(motionTick(500,1000),500000);assert.equal(motionTime(500000,1000),500);
 assert.deepEqual(motionVisualAt(base,undefined,500,1000),base);
});
test('ordinary timing changes retain normalized keys and direct edits author a current pose',()=>{
 let p=upsertMotionKey(upsertMotionKey({...project,overlays:[]},'video','clip',key(0,-.4),assets),'video','clip',key(MOTION_TICKS,.4),assets);
 const old=p.clips[0].motionKeys;assert.throws(()=>updateClip(project,'clip',{speed:2},assets),/Trim or remove/);
 p=trimClip(p,'clip',100,4100,assets);p=updateClip(p,'clip',{speed:2},assets);assert.deepEqual(p.clips[0].motionKeys,old);
 close(motionVisualAt(base,p.clips[0].motionKeys,1000,2000).x,0);
 const edited=editMotionVisualAt(p,'video','clip',1000,{y:.3,opacity:.8,brightness:1.2},assets);
 assert.equal(edited.clips[0].motionKeys?.length,3);assert.equal(edited.clips[0].motionKeys?.[1].at,500000);assert.equal(edited.clips[0].motionKeys?.[1].y,.3);assert.equal(edited.clips[0].motionKeys?.[1].opacity,.8);assert.equal(edited.clips[0].visual?.brightness,1.2);
 const still=editMotionVisualAt(project,'image','overlay',0,{x:.4},assets);assert.equal(still.overlays?.[0].motionKeys,undefined);assert.equal(still.overlays?.[0].visual?.x,.4);
});
test('overlay moves preserve keys; resizing retimes duration and crop',()=>{
 const p=upsertMotionKey(upsertMotionKey(project,'image','overlay',key(0,-.2),assets),'image','overlay',key(MOTION_TICKS,.2),assets);
 const moved=moveImageOverlay(p,'overlay',1000,assets);assert.deepEqual(moved.overlays?.[0].motionKeys,p.overlays?.[0].motionKeys);
 const resized=resizeImageOverlayEdge(moved,'overlay','end',3500,assets);assert.deepEqual(resized.overlays?.[0].motionKeys,p.overlays?.[0].motionKeys);
 close(motionVisualAt(base,resized.overlays?.[0].motionKeys,1250,2500).x,0);
});
test('split preserves animated poses and eased subintervals; ramp slice composition matches original',()=>{
 const keys=[key(0,-.8,'ease-in-out'),key(800000,.6,'ease-out'),key(MOTION_TICKS,.9)];
 const [left,right]=splitMotionKeys(keys,base,1400,4000);
 for(let i=0;i<=14;i++){const t=i*100;close(motionVisualAt(base,left,t,1400).x,motionVisualAt(base,keys,t,4000).x,.00004)}
 for(let i=0;i<=26;i++){const t=i*100;close(motionVisualAt(base,right,t,2600).x,motionVisualAt(base,keys,t+1400,4000).x,.00004)}
 const slice=sliceMotionKeys(keys,base,500,2300,4000);
 for(let i=0;i<=18;i++){const t=i*100;close(motionVisualAt(base,slice,t,1800).x,motionVisualAt(base,keys,t+500,4000).x,.00006)}
 let p=project;for(const k of keys)p=upsertMotionKey(p,'video','clip',k,assets);
 const split=splitClip(p,'clip',1400,assets);assert.equal(split.clips.length,2);close(motionVisualAt(base,split.clips[0].motionKeys,1400,1400).x,motionVisualAt(base,split.clips[1].motionKeys,0,2600).x);
});
test('actual compiled Blood easing equals exact fixed-point TypeScript fallback, including arbitrary fractions',async()=>{
 const bytes=await readFile('public/creative-blood-v0.0.30.wasm');const kernel=await createCreativeBloodKernel(new Uint8Array(bytes));
 for(const easing of MOTION_EASINGS){for(let i=0;i<=1237;i++)assert.equal(kernel.ease(i/1237,easing),easeMotionTS(i/1237,easing))}
 installMotionBloodEase(kernel.ease);assert.equal(motionBloodReady(),true);
 // Evaluator now calls actual verified Blood; fixed fallback parity unchanged.
 close(motionVisualAt(base,[key(0,-.5,'ease-in'),key(MOTION_TICKS,.5)],500,1000).x,-.375);
 assert.throws(()=>installMotionBloodEase(()=>.5),/parity/);
});
