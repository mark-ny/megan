import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,upsertVideoOverlay,removeVideoOverlay,moveVideoOverlay,trimClip,assetIsUsed,parseProjectJson,DEFAULT_CLIP_VISUAL,type VideoOverlay,type AssetMetadata} from '../src/lib/manual-editor/timeline';
import {videoOverlayFrameIndex,videoOverlayCachePlan,VIDEO_OVERLAY_CACHE_BYTES,VIDEO_OVERLAY_LONG_EDGE} from '../src/lib/manual-editor/video-overlay-render';
const a:AssetMetadata={id:'a',name:'base.webm',mime:'video/webm',size:100,width:320,height:180,durationMs:10000};
const b:AssetMetadata={...a,id:'b',name:'overlay.webm',durationMs:12000};
const assets=[a,b],base=appendClip(createProject(),'a',assets);
const layer:VideoOverlay={id:'v2',assetId:'b',startMs:2000,inMs:500,outMs:2500,visual:{...DEFAULT_CLIP_VISUAL,scale:.5,x:.1,opacity:.8}};
test('one bounded V2 survives validation and roundtrip; does not change V1 clock',()=>{
 const p=upsertVideoOverlay(base,layer,assets);assert.deepEqual(p.clips,base.clips);assert.ok(assetIsUsed(p,'b'));assert.deepEqual(parseProjectJson(JSON.stringify(p),assets),p);
 const moved=moveVideoOverlay(p,'v2',99999,assets);assert.deepEqual(moved.videoOverlays,[{...layer,startMs:8000}]);assert.deepEqual(p.videoOverlays,[layer]);
 assert.deepEqual(removeVideoOverlay(p,'v2',assets).videoOverlays,[]);
 assert.throws(()=>upsertVideoOverlay(p,{...layer,id:'another'},assets),/one independent/);
 assert.throws(()=>trimClip(p,p.clips[0].id,0,3900,assets),/Trim or remove/);
});
test('rejects out-of-bounds, short, >6s, invalid gains and malformed source',()=>{
 for(const patch of [{startMs:-1},{startMs:9000},{outMs:550},{outMs:6501},{outMs:15000},{inMs:NaN},{assetId:'missing'},{visual:{...DEFAULT_CLIP_VISUAL,opacity:2}}])assert.throws(()=>upsertVideoOverlay(base,{...layer,...patch},assets));
 assert.throws(()=>upsertVideoOverlay(base,{...layer,volume:1} as VideoOverlay,assets),/Unexpected/);
});
test('half-open output sample mapping, bounded budget and explicit source cadence',()=>{
 assert.equal(videoOverlayFrameIndex(layer,1999,48),-1);
 assert.equal(videoOverlayFrameIndex(layer,2000,48),0);
 assert.equal(videoOverlayFrameIndex(layer,2500,48),12);
 assert.equal(videoOverlayFrameIndex(layer,3999,48),47);
 assert.equal(videoOverlayFrameIndex(layer,4000,48),-1);
 for(const [w,h] of [[4096,4096],[4096,1],[1,4096],[320,180],[720,1280]])for(const d of [100,1000,6000]){
  const p=videoOverlayCachePlan(w,h,d);assert.ok(p.width*p.height*p.count*4<=VIDEO_OVERLAY_CACHE_BYTES);assert.ok(Math.max(p.width,p.height)<=VIDEO_OVERLAY_LONG_EDGE);assert.ok(p.count<=144);
 }
});
