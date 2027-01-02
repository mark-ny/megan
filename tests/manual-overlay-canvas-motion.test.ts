import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CLIP_VISUAL} from '../src/lib/manual-editor/timeline';
import {contentRect,rotatedPoint,safeHandle,gestureVisual,keyboardVisual,sameOverlayVisual,normalizeOverlayRotation} from '../src/app/video/overlay-canvas-motion';
test('letterbox geometry equals actual aspect content, not full monitor',()=>{
 assert.deepEqual(contentRect(640,360,360,640),{left:218.75,top:0,width:202.5,height:360});
 assert.deepEqual(contentRect(320,300,640,360),{left:0,top:60,width:320,height:180});
 assert.deepEqual(contentRect(0,200,360,360),{left:0,top:0,width:0,height:0});
});
test('moves normalized relative to visible content, clamped to model bounds',()=>{
 const v=gestureVisual(DEFAULT_CLIP_VISUAL,'move',{x:20,y:30},{x:60,y:120},{x:100,y:100},200,300);
 assert.equal(v.x,.2);assert.equal(v.y,.3);
 const bounded=gestureVisual(v,'move',{x:0,y:0},{x:400,y:-600},{x:100,y:100},200,300);
 assert.equal(bounded.x,1);assert.equal(bounded.y,-1);
});
test('resize scales about exact center and keeps native visual transform fields',()=>{
 const start={...DEFAULT_CLIP_VISUAL,scale:.5,x:.2,rotation:45,opacity:.6};
 const n=gestureVisual(start,'resize',{x:25,y:25},{x:50,y:50},{x:0,y:0},200,200);
 assert.equal(n.scale,1);assert.equal(n.x,.2);assert.equal(n.rotation,45);assert.equal(n.opacity,.6);
 assert.equal(gestureVisual(start,'resize',{x:5,y:0},{x:5,y:0},{x:0,y:0},200,200).scale,.5);
 assert.equal(gestureVisual(start,'resize',{x:25,y:0},{x:1000,y:0},{x:0,y:0},200,200).scale,5);
 assert.equal(gestureVisual(start,'resize',{x:25,y:0},{x:0,y:0},{x:0,y:0},200,200).scale,.1);
});
test('rotation uses output-space polar angle and wraps within validation range',()=>{
 const n=gestureVisual({...DEFAULT_CLIP_VISUAL,rotation:170},'rotate',{x:20,y:0},{x:0,y:20},{x:0,y:0},200,200);
 assert.equal(n.rotation,-100);assert.equal(normalizeOverlayRotation(360),0);
 const p=rotatedPoint(20,30,10,0,90);assert.ok(Math.abs(p.x-20)<1e-8);assert.equal(p.y,40);
 assert.deepEqual(safeHandle({x:-10,y:500},100,70),{x:15,y:55});
});
test('keyboard commands nudge, resize and rotate without changing other visual settings',()=>{
 const v={...DEFAULT_CLIP_VISUAL,opacity:.3};
 const moved=keyboardVisual(v,'move','ArrowRight',true)!;assert.equal(moved.x,.05);assert.equal(moved.opacity,.3);
 const scale=keyboardVisual(v,'resize','ArrowUp',false)!;assert.equal(scale.scale,1.05);
 const rot=keyboardVisual(v,'rotate','ArrowLeft',true)!;assert.equal(rot.rotation,-15);
 assert.equal(keyboardVisual(v,'move','x',false),null);
 assert.equal(sameOverlayVisual(v,{...v}),true);assert.equal(sameOverlayVisual(v,rot),false);
});
