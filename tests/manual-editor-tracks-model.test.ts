import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,appendClip,validateProject,validateAssets,validateAssetMetadata,parseProjectJson,projectDuration,
 trimClip,splitClip,removeClip,updateClip,upsertCaption,upsertImageOverlay,updateImageOverlayVisual,removeImageOverlay,
 upsertAudioTrack,removeAudioTrack,assetKind,assetIsUsed,audioTrackDuration,DEFAULT_CLIP_VISUAL,MAX_DURATION_MS,MAX_TRACK_ASSET_BYTES,
 type Project,type AssetMetadata,type ImageOverlay,type AudioTrack} from '../src/lib/manual-editor/timeline';
import {inspectMedia,inspectTrackMedia,inspectStillRaster,validateStoredAssets} from '../src/lib/manual-editor/media';
const video:AssetMetadata={id:'v',name:'base.webm',durationMs:10000,width:320,height:180,mime:'video/webm',size:10};
const image:AssetMetadata={id:'i',name:'still.png',durationMs:MAX_DURATION_MS,width:1000,height:1000,mime:'image/png',size:10};
const sound:AssetMetadata={id:'a',name:'noise.wav',durationMs:12000,width:1,height:1,mime:'audio/wav',size:10};
const assets=[video,image,sound];
const base=()=>appendClip(createProject(),video.id,assets);
const overlay:ImageOverlay={id:'o1',assetId:'i',startMs:1000,endMs:8500};
const audio:AudioTrack={id:'a1',assetId:'a',startMs:2000,inMs:1000,outMs:8000,volume:.6,fadeInMs:200,fadeOutMs:300};
test('legacy v1 project shape remains unchanged and absent fields roundtrip unchanged',()=>{
 const p=base();
 assert.deepEqual(Object.keys(p),['version','name','aspect','clips','captions']);
 assert.deepEqual(parseProjectJson(JSON.stringify(p),assets),p);
 assert.deepEqual(validateProject(p,assets),p);
 assert.equal(projectDuration(p),10000);
 assert.deepEqual(assets.map(assetKind),['video','image','audio']);
});
test('strict local media metadata permits only canonical supported formats and bounds',()=>{
 assert.deepEqual(validateAssets(assets),assets);
 for(const [value,re] of [
  [{...image,durationMs:1000},/virtual duration/],
  [{...image,width:4096,height:4096},/bounded native dimensions/],
  [{...image,size:MAX_TRACK_ASSET_BYTES+1},/bounds/],
  [{...sound,durationMs:120001},/bounds/],
  [{...sound,width:2},/dimension-free/],
  [{...sound,mime:'audio/mp4'},/Unsupported/],
  [{...image,mime:'image/svg+xml'},/Unsupported/],
 ] as [AssetMetadata,RegExp][])assert.throws(()=>validateAssetMetadata(value),re);
 assert.throws(()=>appendClip(base(),'i',assets),/video/);
 assert.throws(()=>validateProject({...base(),clips:[{...base().clips[0],assetId:'a'}]},assets),/missing local video/);
});
test('image overlays retain array compositing order, independent clock and visual styles through immutable source operations',()=>{
 let p=base();p=upsertImageOverlay(p,overlay,assets);
 const stacked=upsertImageOverlay(p,{...overlay,id:'o2',startMs:500,endMs:9000},assets);
 const styled=updateImageOverlayVisual(stacked,'o1',{x:.2,opacity:.35,rotation:20,scale:.6},assets);
 assert.deepEqual(styled.overlays?.map(o=>o.id),['o1','o2']);
 assert.equal(styled.overlays?.[0].visual?.x,.2);
 assert.equal(styled.overlays?.[0].visual?.fit,DEFAULT_CLIP_VISUAL.fit);
 assert.equal(stacked.overlays?.[0].visual,undefined);
 assert.equal(p.overlays?.length,1);
 const changed=upsertImageOverlay(styled,{...overlay,startMs:2000},assets);
 assert.equal(changed.overlays?.[0].visual?.opacity,.35);
 assert.equal(changed.overlays?.[0].startMs,2000);
 const split=splitClip(changed,changed.clips[0].id,4000,assets);
 assert.deepEqual(split.overlays,changed.overlays);
 assert.deepEqual(removeImageOverlay(split,'o1',assets).overlays?.map(o=>o.id),['o2']);
 assert.equal(projectDuration(split),10000);
});
test('audio track trim, placement, gain and fades remain independent and preserve the base duration',()=>{
 const p=upsertAudioTrack(base(),audio,assets);
 const stacked=upsertAudioTrack(p,{...audio,id:'a2',startMs:1500,volume:.2},assets);
 assert.equal(audioTrackDuration(audio),7000);assert.equal(projectDuration(stacked),10000);
 assert.deepEqual(p.audioTracks,[audio]);assert.deepEqual(parseProjectJson(JSON.stringify(stacked),assets),stacked);
 const changed=upsertAudioTrack(stacked,{...audio,volume:.4,fadeInMs:400},assets);
 assert.equal(changed.audioTracks?.[0].volume,.4);
 assert.equal(stacked.audioTracks?.[0].volume,.6);
 assert.equal(removeAudioTrack(changed,'a2',assets).audioTracks?.length,1);
 assert.equal(assetIsUsed(changed,'a'),true);
 assert.equal(assetIsUsed(changed,'v'),true);
 assert.equal(assetIsUsed(changed,'i'),false);
 assert.equal(assetIsUsed(upsertImageOverlay(changed,overlay,assets),'i'),true);
});
test('base shrink refuses rather than silently erasing independent tracks; legacy captions still clamp',()=>{
 let p=upsertImageOverlay(upsertAudioTrack(base(),audio,assets),overlay,assets);
 p=upsertCaption(p,{id:'cc',text:'Label',startMs:1000,endMs:9500},assets);
 const id=p.clips[0].id;
 assert.throws(()=>trimClip(p,id,0,8000,assets),/Trim or remove/);
 assert.throws(()=>updateClip(p,id,{speed:2},assets),/Trim or remove/);
 assert.throws(()=>removeClip(p,id,assets),/Trim or remove/);
 const reduced=trimClip(removeImageOverlay(removeAudioTrack(p,'a1',assets),'o1',assets),id,0,5000,assets);
 assert.equal(reduced.captions[0].endMs,5000);
 assert.equal(projectDuration(reduced),5000);
 assert.equal(p.audioTracks?.[0].outMs,8000);
});
test('unexpected fields, wrong asset kinds, bounds and duplicate independent IDs are rejected',()=>{
 for(const invalid of [
  {...overlay,assetId:'a'},{...overlay,assetId:'missing'},{...overlay,startMs:NaN},{...overlay,endMs:10001},
  {...overlay,startMs:8499},{...overlay,imageUrl:'https://forbidden.invalid/image.png'}
 ])assert.throws(()=>validateProject({...base(),overlays:[invalid]},assets));
 for(const invalid of [
  {...audio,assetId:'i'},{...audio,assetId:'missing'},{...audio,startMs:3500},{...audio,inMs:-1},{...audio,outMs:13000},
  {...audio,volume:2.01},{...audio,fadeInMs:5000,fadeOutMs:4000},{...audio,fadeOutMs:Infinity},{...audio,url:'file:///tmp/no'}
 ])assert.throws(()=>validateProject({...base(),audioTracks:[invalid]},assets));
 assert.throws(()=>validateProject({...base(),overlays:undefined},assets),/four/);
 assert.throws(()=>validateProject({...base(),audioTracks:null},assets),/four/);
 assert.throws(()=>validateProject({...base(),overlays:[overlay,overlay]},assets),/Duplicate/);
 assert.throws(()=>validateProject({...base(),audioTracks:[audio,audio]},assets),/Duplicate/);
 assert.throws(()=>validateProject({...base(),overlays:Array.from({length:5},(_,i)=>({...overlay,id:'o'+i}))},assets),/four/);
 assert.throws(()=>validateProject({...base(),audioTracks:Array.from({length:5},(_,i)=>({...audio,id:'a'+i}))},assets),/four/);
 assert.throws(()=>validateProject({...createProject(),overlays:[overlay]},assets));
});
test('unique used decoded-source budgets prevent memory blowups without double charging reused source',()=>{
 const im1={...image,width:3000,height:4000},im2={...image,id:'i2',width:3000,height:4000};
 const so1={...sound,durationMs:120000},so2={...sound,id:'a2',durationMs:61000};
 const local=[video,im1,im2,so1,so2];
 const p=appendClip(createProject(),video.id,local);
 assert.equal(validateProject({...p,overlays:[overlay,{...overlay,id:'o2'}]},local).overlays?.length,2);
 assert.throws(()=>validateProject({...p,overlays:[overlay,{...overlay,id:'o2',assetId:'i2'}]},local),/pixel rendering budget/);
 assert.equal(validateProject({...p,audioTracks:[audio,{...audio,id:'a3'}]},local).audioTracks?.length,2);
 assert.throws(()=>validateProject({...p,audioTracks:[audio,{...audio,id:'a3',assetId:'a2'}]},local),/decoded-source budget/);
});
test('supplemental inspection fails on oversized, malformed and nonlocal media; video importer stays video-only',async()=>{
 const c=new AbortController();c.abort();
 await assert.rejects(inspectTrackMedia(new Blob(['x'],{type:'image/png'}),[],{signal:c.signal}),{name:'AbortError'});
 await assert.rejects(inspectTrackMedia(new Blob([]),[]),/25 MiB/);
 await assert.rejects(inspectTrackMedia(new Blob(['x'],{type:'image/svg+xml'}),[],{name:'bad.svg'}),/PNG/);
 await assert.rejects(inspectMedia(new Blob(['x'],{type:'audio/wav'}),[],{name:'sound.wav'}),/MP4/);
 assert.throws(()=>inspectStillRaster(new Uint8Array([137,80,78,71,13,10,26,10]),'image/png'));
 const valid=assets.map(meta=>({meta,blob:new Blob([new Uint8Array(meta.size)],{type:meta.mime})}));
 assert.deepEqual(validateStoredAssets(valid),valid);
 assert.throws(()=>validateStoredAssets([{meta:image,blob:new Blob(['1234567890'],{type:'audio/wav'})}]),/match/);
});
