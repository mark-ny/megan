import test from 'node:test';
import assert from 'node:assert/strict';
import {
 createProject,validateProject,validateAssets,validateAssetMetadata,parseProjectJson,projectDuration,clipDuration,locatePlayhead,
 appendClip,trimClip,splitClip,moveClip,removeClip,updateClip,upsertCaption,removeCaption,newId,MAX_TOTAL_BYTES,MAX_ASSET_BYTES,
 type AssetMetadata,type Project
} from '../src/lib/manual-editor/timeline';
import {validateStoredAssets,restoreMedia,disposeMedia,inspectMedia} from '../src/lib/manual-editor/media';
import {saveProject,loadProject,clearProject} from '../src/lib/manual-editor/storage';
const a:AssetMetadata={id:'first',name:'first.mp4',durationMs:8000,width:320,height:180,mime:'video/mp4',size:20};
const b:AssetMetadata={...a,id:'second',name:'second.webm',durationMs:20000,mime:'video/webm'};
const assets=[a,b];
const initial=()=>appendClip(appendClip(createProject('Local demo','16:9'),a.id,assets),b.id,assets);
test('manual timeline is immutable, ripple ordered, source-only and exact output clock at different speeds',()=>{
 const p=initial(), [first,second]=p.clips;
 assert.equal(projectDuration(p),28000);
 const shortened=trimClip(p,first.id,1000,5000,assets);
 const sped=updateClip(shortened,first.id,{speed:1.5,volume:.25},assets);
 assert.equal(clipDuration(sped.clips[0]),4000/1.5);
 assert.equal(projectDuration(sped),4000/1.5+20000);
 assert.equal(sped.clips[0].volume,.25);assert.equal(p.clips[0].inMs,0);assert.equal(p.clips[0].volume,1);
 const at=locatePlayhead(sped,1000)!;assert.equal(at.clip.id,first.id);assert.equal(at.sourceMs,2500);
 assert.equal(locatePlayhead(sped,clipDuration(sped.clips[0]))!.clip.id,second.id);
 assert.equal(locatePlayhead(sped,projectDuration(sped))!.sourceMs,20000);
 assert.equal(locatePlayhead(createProject(),0),null);
});
test('split at global output playhead rounds mapped source, preserves same asset/rate/volume and duration',()=>{
 const p=initial(),first=p.clips[0],second=p.clips[1];
 const adjusted=updateClip(p,second.id,{speed:2,volume:0},assets);
 const split=splitClip(adjusted,second.id,9000,assets);
 assert.equal(split.clips.length,3);assert.equal(split.clips[0].id,first.id);
 assert.equal(split.clips[1].outMs,2000);assert.equal(split.clips[2].inMs,2000);
 assert.equal(split.clips[2].assetId,b.id);assert.equal(split.clips[2].volume,0);
 assert.equal(projectDuration(split),projectDuration(adjusted));assert.notEqual(split.clips[1].id,split.clips[2].id);
 assert.throws(()=>splitClip(adjusted,second.id,8001,assets),/100 ms/);
 const moved=moveClip(split,split.clips[2].id,0,assets);assert.equal(moved.clips[0].id,split.clips[2].id);
 assert.equal(projectDuration(moved),projectDuration(split));
 assert.equal(removeClip(moved,moved.clips[0].id,assets).clips.length,2);
});
test('output-time captions are sorted, bounded, single-lane and clamp when footage is removed',()=>{
 let p=initial();p=upsertCaption(p,{id:'c2',text:'Second',startMs:15000,endMs:27000},assets);
 p=upsertCaption(p,{id:'c1',text:'First',startMs:1000,endMs:2100},assets);
 assert.deepEqual(p.captions.map(c=>c.id),['c1','c2']);
 assert.throws(()=>upsertCaption(p,{id:'c3',text:'overlap',startMs:2000,endMs:2300},assets),/overlap/);
 assert.throws(()=>upsertCaption(p,{id:'c3',text:'<script>',startMs:2500,endMs:2700},assets),/printable/);
 const clipped=trimClip(p,p.clips[1].id,0,8000,assets);
 assert.equal(clipped.captions[1].endMs,16000);
 const reduced=removeClip(clipped,clipped.clips[1].id,assets);assert.equal(reduced.captions.length,1);
 assert.equal(removeCaption(reduced,'c1',assets).captions.length,0);
});
test('limits, missing/local asset bindings, unexpected fields and arbitrary paths are rejected',()=>{
 const long={...a,durationMs:90000},p=appendClip(createProject(),long.id,[long]);
 assert.equal(projectDuration(p),60000);assert.equal(p.clips[0].outMs,60000);
 assert.throws(()=>appendClip(p,long.id,[long]),/60-second/);
 assert.throws(()=>updateClip(p,p.clips[0].id,{speed:.5},[long]),/60 seconds/);
 assert.throws(()=>validateProject({...p,workerUrl:'https://remote.invalid'},[long]),/fields/);
 assert.throws(()=>validateProject(p,[]),/missing local video/);
 assert.throws(()=>validateProject({...p,clips:[{...p.clips[0],assetId:'https://remote.invalid'}]},[long]),/identifier/);
 assert.throws(()=>validateProject({...p,clips:[{...p.clips[0],outMs:90001}]},[long]),/bounds/);
 assert.throws(()=>validateAssets([{...a,size:MAX_ASSET_BYTES},{...b,size:MAX_ASSET_BYTES},{...b,id:'third',size:1}]),/200 MiB/);
 assert.equal(MAX_TOTAL_BYTES,200*1024*1024);
 assert.throws(()=>validateAssets([a,a]),/Duplicate/);
 assert.throws(()=>validateAssets(Array.from({length:9},(_,i)=>({...a,id:'x'+i}))),/eight/);
 assert.throws(()=>validateAssetMetadata({...a,mime:'text/html'}));
 assert.throws(()=>validateAssetMetadata({...a,durationMs:Infinity}));
});
test('project JSON normalizes names, validates exact keys and never fetches attached media',()=>{
 const project=initial();
 assert.deepEqual(parseProjectJson(JSON.stringify(project),assets),project);
 assert.throws(()=>parseProjectJson('{',assets),/Invalid/);
 assert.throws(()=>parseProjectJson('x'.repeat(64001),assets),/64 KB/);
 assert.throws(()=>parseProjectJson(JSON.stringify(project),[a]),/missing/);
 assert.equal(createProject('demo/<test>\nname').name,'demo test name');
 assert.notEqual(newId(),newId());
});
test('stored asset records verify exact bytes/MIME and restore only local object URLs',()=>{
 const data=new Blob([new Uint8Array(a.size)],{type:a.mime}),stored={meta:a,blob:data};
 assert.deepEqual(validateStoredAssets([{...stored,url:'https://not-persisted.invalid'}]),[stored]);
 assert.throws(()=>validateStoredAssets([{meta:a,blob:new Blob(['wrong'],{type:'text/plain'})}]),/match/);
 const local=restoreMedia(stored);assert.match(local.url,/^blob:/);disposeMedia(local);
});
test('media bounds reject before any DOM or object URL creation; storage scope validation rejects invalid key',async()=>{
 await assert.rejects(inspectMedia(new Blob([]),[]),/100 MiB/);
 await assert.rejects(inspectMedia(new Blob(['x'],{type:'text/html'}),[],{name:'fake.mp4'}),/MP4/);
 const c=new AbortController();c.abort();
 await assert.rejects(inspectMedia(new Blob(['x'],{type:'video/mp4'}),[],{signal:c.signal}),{name:'AbortError'});
 await assert.rejects(saveProject('account / wrong',createProject(),[]),/scope/);
 await assert.rejects(loadProject(''),/scope/);
 await assert.rejects(clearProject('a\n'),/scope/);
});

test('decoded playback assessment keeps a completed file when presentation sampling is sparse',async()=>{
 const {assessManualPlayback}=await import('../src/lib/manual-editor/export');
 const duration=10026;
 const smooth=Array.from({length:240},(_,i)=>i/24);
 assert.equal(assessManualPlayback(smooth,duration,360).status,'smooth');
 assert.equal(assessManualPlayback([0,...smooth],duration,360).status,'smooth');
 const sparse=Array.from({length:48},(_,i)=>i/5);
 assert.equal(assessManualPlayback(sparse,duration,360).status,'review');
 assert.equal(assessManualPlayback(sparse,duration,720).status,'review');
 assert.match(assessManualPlayback(sparse,duration,360).message,/Download is available/);
 assert.equal(assessManualPlayback(smooth.slice(0,-12),duration,360).status,'review');
 assert.throws(()=>assessManualPlayback([],duration,360),/valid decoded/);
 assert.throws(()=>assessManualPlayback([0,1,.5],duration,360),/valid decoded/);
 assert.throws(()=>assessManualPlayback([0,NaN],duration,360),/valid decoded/);
});
