import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,upsertImageOverlay,updateImageOverlayVisual,moveImageOverlay,resizeImageOverlayEdge,parseProjectJson,validateImageCrop,validateProject,validateClipVisual,DEFAULT_CLIP_VISUAL,DEFAULT_IMAGE_CROP,MAX_DURATION_MS,type ImageOverlay,type AssetMetadata} from '../src/lib/manual-editor/timeline';
import {imageOverlayGeometry} from '../src/lib/manual-editor/image-overlay-geometry';
import {drawImageOverlays} from '../src/lib/manual-editor/track-render';
const v:AssetMetadata={id:'v',name:'base.webm',mime:'video/webm',size:10,width:320,height:180,durationMs:4000};
const i:AssetMetadata={id:'i',name:'image.png',mime:'image/png',size:10,width:200,height:100,durationMs:MAX_DURATION_MS};
const assets=[v,i],o:ImageOverlay={id:'o',assetId:i.id,startMs:500,endMs:3000};
const base=()=>upsertImageOverlay(appendClip(createProject(),'v',assets),o,assets);
const crop={left:.25,right:.25,top:0,bottom:0};
test('old projects are exact; crop is explicit and round trips; timing and transform operations preserve source crop',()=>{
 const original=base();assert.equal(original.overlays![0].crop,undefined);
 assert.deepEqual(parseProjectJson(JSON.stringify(original),assets),original);
 const p=upsertImageOverlay(original,{...o,crop},assets);
 assert.deepEqual(parseProjectJson(JSON.stringify(p),assets),p);
 const q=updateImageOverlayVisual(p,'o',{x:.1,rotation:35},assets),m=moveImageOverlay(q,'o',800,assets),z=resizeImageOverlayEdge(m,'o','end',3500,assets);
 assert.deepEqual(z.overlays![0].crop,crop);
 assert.equal(z.overlays![0].visual!.rotation,35);
 assert.equal(z.overlays![0].startMs,800);
 assert.deepEqual(upsertImageOverlay(z,{...o,startMs:1000},assets).overlays![0].crop,crop);
 assert.equal(original.overlays![0].crop,undefined);
 const reset=upsertImageOverlay(z,{...z.overlays![0],crop:{...DEFAULT_IMAGE_CROP}},assets);
 assert.deepEqual(reset.overlays![0].crop,DEFAULT_IMAGE_CROP);
});
test('invalid crop rejects unrecognized, nonnumeric, nonfinite, negative and empty values',()=>{
 for(const invalid of [null,{}, {...crop,left:NaN},{...crop,top:-1},{...crop,left:.98},{...crop,left:.8,right:.3},{...crop,top:.6,bottom:.5},{...crop,extra:'url'},{...crop,left:'25'}])assert.throws(()=>validateImageCrop(invalid));
 assert.deepEqual(validateImageCrop({left:.5,right:.45,top:0,bottom:0}),{left:.5,right:.45,top:0,bottom:0});
 assert.throws(()=>validateProject({...base(),overlays:[{...o,crop:undefined}]},assets));
});
test('shared output geometry fits cropped source and position scales resolution-independently',()=>{
 const legacy=imageOverlayGeometry(o,200,100,360,640);
 assert.deepEqual(legacy,{cx:180,cy:320,width:360,height:180,rotation:0,sx:0,sy:0,sw:200,sh:100});
 const cropped={crop,visual:{...DEFAULT_CLIP_VISUAL,scale:.5,x:.1,y:-.2,rotation:30}};
 const g=imageOverlayGeometry(cropped,200,100,360,640);
 assert.deepEqual(g,{cx:216,cy:192,width:180,height:180,rotation:30,sx:50,sy:0,sw:100,sh:100});
 const big=imageOverlayGeometry(cropped,200,100,720,1280);
 assert.equal(big.width,g.width*2);assert.equal(big.cy,g.cy*2);
 const filled=imageOverlayGeometry({...cropped,visual:{...cropped.visual,fit:'cover'}},200,100,360,640);
 assert.equal(filled.width,320);assert.equal(filled.height,320);
});
test('drawImageOverlays passes exact source sub-rectangle, preserves legacy overload, ordering and half-open intervals',()=>{
 const args:unknown[][]=[],ctx={canvas:{width:360,height:640},save(){},restore(){},translate(){},rotate(){},drawImage(...values:unknown[]){args.push(values)},globalAlpha:1} as unknown as CanvasRenderingContext2D;
 const image={width:200,height:100} as ImageBitmap,images=new Map([[i.id,image]]);
 const p=upsertImageOverlay(base(),{...o,id:'cropped',crop},assets);
 drawImageOverlays(ctx,p,0,images);assert.equal(args.length,0);
 drawImageOverlays(ctx,p,1500,images);assert.deepEqual(args[0],[image,-180,-90,360,180]);
 assert.deepEqual(args[1],[image,50,0,100,100,-180,-180,360,360]);
 drawImageOverlays(ctx,p,3000,images);assert.equal(args.length,2);
});

test('overlay-only scale matches local Image Studio without widening video clip validation',()=>{
 const p=base(),tiny=updateImageOverlayVisual(p,'o',{scale:.1},assets),large=updateImageOverlayVisual(p,'o',{scale:5},assets);
 assert.equal(tiny.overlays![0].visual!.scale,.1);
 assert.equal(large.overlays![0].visual!.scale,5);
 for(const scale of [.099,5.01])assert.throws(()=>updateImageOverlayVisual(p,'o',{scale},assets));
 for(const scale of [.1,5])assert.throws(()=>validateClipVisual({...DEFAULT_CLIP_VISUAL,scale}));
});
