import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCreativeBloodKernel} from '../src/lib/manual-editor/creative-blood';
import {createChromaProcessor,chromaMatteTable,DEFAULT_CHROMA_KEY,validateChromaKey} from '../src/lib/manual-editor/chroma-key';
import {appendClip,createProject,upsertVideoOverlay,updateVideoOverlayChromaKey,validateProject,parseProjectJson,setIndependentLayerFlag,updateVideoOverlayCrop,moveVideoOverlay,DEFAULT_CLIP_VISUAL,type AssetMetadata,type VideoOverlay} from '../src/lib/manual-editor/timeline';
import {videoOverlayKey,videoOverlayCachePlan,VIDEO_OVERLAY_CACHE_BYTES,loadVideoOverlayFrames,drawVideoOverlay} from '../src/lib/manual-editor/video-overlay-render';

const meta:AssetMetadata={id:'main',name:'main.webm',durationMs:8000,mime:'video/webm',width:320,height:180,size:1000};
const metas=[meta,{...meta,id:'overlay',name:'overlay.webm'}],base=appendClip(createProject(),'main',metas);
const layer:VideoOverlay={id:'v2',assetId:'overlay',startMs:1000,inMs:300,outMs:6300,visual:{...DEFAULT_CLIP_VISUAL,opacity:.8}};
const p=upsertVideoOverlay(base,layer,metas),settings={...DEFAULT_CHROMA_KEY};
const apply=(values:number[],key=settings)=>{const data=new Uint8ClampedArray(values);createChromaProcessor(key).apply(data);return [...data]};

test('chroma v1 additive only on V2; strict canonical fields and range checks',()=>{
 assert.equal(validateChromaKey({...settings,color:'#00FF00'}).color,'#00ff00');
 for(const bad of [null,[],{...settings,color:'#000000'},{...settings,color:'#eeeeee'},{...settings,color:'#fff'},{...settings,color:'url(http://x)'},{...settings,tolerance:-1},{...settings,tolerance:61},{...settings,tolerance:1.25},{...settings,softness:41},{...settings,spill:101},{...settings,spill:NaN},{...settings,tolerance:'20'},{...settings,injected:true},{color:'#00ff00'}]){
  assert.throws(()=>validateChromaKey(bad));
  assert.throws(()=>validateProject({...p,videoOverlays:[{...layer,chromaKey:bad}]},metas));
 }
 assert.throws(()=>validateProject({...p,clips:[{...p.clips[0],chromaKey:settings}]},metas),/Unexpected/);
 assert.deepEqual(parseProjectJson(JSON.stringify(p),metas),p);
 assert.equal(videoOverlayKey(layer),'overlay:300:6300');
});

test('key/move/trim/crop/lock/clear preserve immutable source and timing',()=>{
 const original=JSON.stringify(p),keyed=updateVideoOverlayChromaKey(p,'v2',settings,metas);
 assert.deepEqual(keyed.clips,p.clips);
 assert.deepEqual(keyed.videoOverlays,[{...layer,chromaKey:settings}]);
 assert.deepEqual(parseProjectJson(JSON.stringify(keyed),metas),keyed);
 assert.equal(videoOverlayKey(keyed.videoOverlays![0]),'overlay:300:6300:chroma:#00ff00:20:15:40');
 const moved=moveVideoOverlay(keyed,'v2',1500,metas);
 assert.equal(videoOverlayKey(moved.videoOverlays![0]),videoOverlayKey(keyed.videoOverlays![0]));
 const crop=updateVideoOverlayCrop(moved,'v2',{left:.1,right:.1,top:0,bottom:0},metas);
 assert.deepEqual(crop.videoOverlays![0].chromaKey,settings);
 assert.equal(videoOverlayKey(crop.videoOverlays![0]),videoOverlayKey(keyed.videoOverlays![0]));
 const trimmed=upsertVideoOverlay(keyed,{id:'v2',assetId:'overlay',startMs:2000,inMs:500,outMs:2500},metas);
 assert.deepEqual(trimmed.videoOverlays![0].chromaKey,settings);
 assert.notEqual(videoOverlayKey(trimmed.videoOverlays![0]),videoOverlayKey(keyed.videoOverlays![0]));
 for(const diff of [{color:'#0000ff'},{tolerance:25},{softness:20},{spill:70}]){
  const next=updateVideoOverlayChromaKey(keyed,'v2',{...settings,...diff},metas);
  assert.notEqual(videoOverlayKey(next.videoOverlays![0]),videoOverlayKey(keyed.videoOverlays![0]));
 }
 assert.deepEqual(updateVideoOverlayChromaKey(keyed,'v2',null,metas),p);
 assert.equal(JSON.stringify(p),original);
 const locked=setIndependentLayerFlag(keyed,'video','v2','locked',true,metas);
 assert.throws(()=>updateVideoOverlayChromaKey(locked,'v2',null,metas),/Unlock this layer/);
 assert.throws(()=>updateVideoOverlayChromaKey(locked,'missing',settings,metas),/no longer/);
});

test('hard and feathered color alpha are monotonic, original opaque nonkeys unchanged',()=>{
 const table=chromaMatteTable(settings);
 assert.equal(table[0],0);assert.equal(table[255],255);
 assert.equal(table[50],0);assert.equal(table[90],255);
 for(let i=1;i<256;i++)assert.ok(table[i]>=table[i-1]);
 const hard=chromaMatteTable({...settings,softness:0});
 assert.equal(hard[50],0);assert.equal(hard[52],255);
 assert.deepEqual(apply([0,255,0,255,15,100,10,255,0,0,0,255,255,0,0,255,0,0,255,255,128,128,128,255]),[0,0,0,0,0,0,0,0,0,0,0,255,255,0,0,255,0,0,255,255,128,128,128,255]);
 // A blue key reveals a blue region but preserves the same green region.
 assert.deepEqual(apply([0,0,220,255,10,180,0,255],{...settings,color:'#0000ff'}),[0,0,0,0,10,180,0,255]);
 assert.deepEqual(apply([20,30,40,0]),[20,30,40,0]);
});

test('edge softness scales existing alpha; despill affects only dominant channel and partial matte',()=>{
 const px=[70,255,0,180],without=apply(px,{...settings,spill:0}),withSpill=apply(px,{...settings,spill:100});
 assert.ok(without[3]>0&&without[3]<180);
 assert.equal(without[3],withSpill[3]);
 assert.equal(withSpill[0],70);assert.equal(withSpill[2],0);assert.ok(withSpill[1]>=70&&withSpill[1]<255);
 assert.deepEqual(apply([255,0,0,180],{...settings,spill:100}),[255,0,0,180]);
 const tie=apply([255,180,70,255],{color:'#ffff00',tolerance:0,softness:40,spill:100});
 assert.equal(tie[0],255);assert.equal(tie[1],180);assert.equal(tie[2],70);
 assert.ok(tie[3]>0&&tie[3]<255);
 assert.throws(()=>createChromaProcessor(settings).apply(new Uint8ClampedArray(3)),/pixels/);
});

test('verified compiled Blood creates the exact local matte table and pixel output',async()=>{
 const bytes=new Uint8Array(readFileSync('public/creative-blood-v0.0.30.wasm')),blood=await createCreativeBloodKernel(bytes);
 let calls=0;
 const kernel={ease(...args:Parameters<typeof blood.ease>){calls++;return blood.ease(...args)}};
 for(let tolerance=0;tolerance<=60;tolerance+=5)for(let softness=0;softness<=40;softness+=5){
  const key={...settings,tolerance,softness};
  assert.deepEqual(chromaMatteTable(key,kernel),chromaMatteTable(key));
 }
 assert.equal(calls,13*9*256);
 const pixels=new Uint8ClampedArray(256*4);
 for(let i=0;i<256;i++)pixels.set([i,249,10,255],i*4);
 const expected=pixels.slice(),actual=pixels.slice(),processor=createChromaProcessor(settings,blood);
 processor.apply(actual);createChromaProcessor(settings).apply(expected);
 assert.equal(processor.engine,'blood');assert.deepEqual(actual,expected);
 assert.throws(()=>chromaMatteTable(settings,{ease:()=>.5}),/parity/);
});

test('keying does not widen existing native 144-frame/48 MiB cache; hidden V2 skips all preparation',async()=>{
 const plan=videoOverlayCachePlan(4096,2160,6000);
 assert.equal(plan.count,144);assert.ok(plan.count*plan.width*plan.height*4<=VIDEO_OVERLAY_CACHE_BYTES);
 const hidden=setIndependentLayerFlag(updateVideoOverlayChromaKey(p,'v2',settings,metas),'video','v2','hidden',true,metas);
 assert.equal(await loadVideoOverlayFrames(hidden,new Map()),null);
 drawVideoOverlay({} as CanvasRenderingContext2D,hidden,2000);
});
