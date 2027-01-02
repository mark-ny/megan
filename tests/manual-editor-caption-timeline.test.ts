import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validateProject,parseProjectJson,updateCaptionStyle,upsertAudioTrack,upsertAudioVolumeKey,DEFAULT_CAPTION_STYLE,type Project,type AssetMetadata} from '../src/lib/manual-editor/timeline';
import {moveCaption,trimCaptionEdge,duplicateCaption} from '../src/lib/manual-editor/caption-editing';
const assets:AssetMetadata[]=[{id:'v',name:'fixture.webm',mime:'video/webm',width:320,height:180,durationMs:6000,size:1000}];
const project:Project=validateProject({version:1,name:'Caption timing',aspect:'16:9',clips:[{id:'v1',assetId:'v',inMs:0,outMs:3000,speed:1,volume:0},{id:'v2',assetId:'v',inMs:3000,outMs:6000,speed:1,volume:0}],captions:[{id:'a',text:'First',startMs:500,endMs:1200,style:{...DEFAULT_CAPTION_STYLE,enter:'pop',exit:'fade',fontFamily:'mono'}},{id:'b',text:'Second',startMs:2000,endMs:3000}]},assets);
test('moving caption uses nearest free gap, keeps exact style, duration and other tracks',()=>{
 const p=moveCaption(project,'a',3500,assets),q=p.project;
 assert.deepEqual(p.caption,{...project.captions[0],startMs:3500,endMs:4200});
 assert.deepEqual(q.clips,project.clips);assert.deepEqual(q.captions[0],project.captions[1]);assert.deepEqual(parseProjectJson(JSON.stringify(q),assets),q);
 assert.equal(moveCaption(project,'a',-1000,assets).caption.startMs,0);
 assert.equal(moveCaption(project,'a',9999,assets).caption.endMs,6000);
 assert.equal(moveCaption(project,'a',2400,assets).caption.startMs,3000);
 assert.equal(moveCaption(project,'a',1950,assets).caption.endMs,2000);
 assert.equal(project.captions[0].startMs,500);
});
test('snap to playhead/cut/neighbor for either edge of moved caption, only if valid',()=>{
 let r=moveCaption(project,'a',1470,assets,{playheadMs:1500,toleranceMs:80});
 // End snaps to next cue; selected interval must remain admissible.
 assert.equal(r.caption.endMs,2000);
 r=moveCaption(project,'a',3029,assets,{playheadMs:4000,toleranceMs:80});assert.equal(r.caption.startMs,3000);assert.ok(r.snapped);
 r=moveCaption(project,'a',4215,assets,{playheadMs:4200,toleranceMs:80});assert.equal(r.caption.startMs,4200);assert.ok(r.snapped);
 r=moveCaption(project,'a',4215,assets);assert.equal(r.caption.startMs,4215);assert.equal(r.snapped,false);
});
test('independent trim clamps at neighbours and minimum duration; snap does not alter opposite edge or style',()=>{
 const left=trimCaptionEdge(project,'b','start',100,assets),right=trimCaptionEdge(project,'a','end',5000,assets);
 assert.equal(left.caption.startMs,1200);assert.equal(left.caption.endMs,3000);
 assert.equal(right.caption.startMs,500);assert.equal(right.caption.endMs,2000);assert.deepEqual(right.caption.style,project.captions[0].style);
 assert.equal(trimCaptionEdge(project,'a','start',1200,assets).caption.startMs,1100);
 assert.equal(trimCaptionEdge(project,'a','end',0,assets).caption.endMs,600);
 const snap=trimCaptionEdge(project,'a','end',1780,assets,{playheadMs:1800,toleranceMs:50});assert.equal(snap.caption.endMs,1800);assert.ok(snap.snapped);
});
test('duplicate first following fitting gap, clone animation style and exact duration, no overlap',()=>{
 const r=duplicateCaption(project,'a',assets);assert.notEqual(r.caption.id,'a');assert.equal(r.caption.startMs,1200);assert.equal(r.caption.endMs,1900);
 assert.deepEqual(r.caption.style,project.captions[0].style);assert.equal(r.project.captions.length,3);
 const future=duplicateCaption(r.project,'a',assets);assert.equal(future.caption.startMs,3000);assert.equal(future.caption.endMs,3700);
 const changed=updateCaptionStyle(r.project,r.caption.id,{fontFamily:'serif'},assets);assert.equal(changed.captions.find(c=>c.id==='a')?.style?.fontFamily,'mono');
 const full={...project,captions:[{id:'all',text:'All',startMs:0,endMs:6000}]};assert.throws(()=>duplicateCaption(full,'all',assets),/No following gap/);
});
test('strict guard rejects missing ids, invalid edge/coordinates, tolerance and duplicate quota',()=>{
 assert.throws(()=>moveCaption(project,'missing',0,assets));assert.throws(()=>moveCaption(project,'a',NaN,assets));assert.throws(()=>trimCaptionEdge(project,'a','other' as never,100,assets));
 assert.throws(()=>moveCaption(project,'a',1000,assets,{playheadMs:500,toleranceMs:201}));
 const many={...project,captions:Array.from({length:20},(_,i)=>({id:'c'+i,text:'Cue',startMs:i*200,endMs:i*200+100}))};
 assert.throws(()=>duplicateCaption(many,'c0',assets),/20 captions/);
});

test('caption timing and duplicate preserve keyframed audio mix, flags and source independently',()=>{
 const sound:AssetMetadata={id:'a',name:'synthetic.wav',mime:'audio/wav',width:1,height:1,durationMs:4000,size:1000},media=[...assets,sound];
 let p=upsertAudioTrack(project,{id:'sound',assetId:'a',startMs:1000,inMs:0,outMs:2000,volume:1.25,fadeInMs:100,fadeOutMs:200},media);
 p=upsertAudioVolumeKey(p,'sound',{at:0,volume:.25},media);p=upsertAudioVolumeKey(p,'sound',{at:1000000,volume:1.5},media);
 const withKeys=p.audioTracks;
 const moved=moveCaption(p,'a',3300,media).project,trimmed=trimCaptionEdge(moved,'a','end',4100,media).project,duplicated=duplicateCaption(trimmed,'a',media).project;
 assert.deepEqual(duplicated.audioTracks,withKeys);assert.deepEqual(duplicated.clips,p.clips);
 assert.deepEqual(parseProjectJson(JSON.stringify(duplicated),media),duplicated);
 const reverse=upsertAudioVolumeKey(duplicated,'sound',{at:500000,volume:.8},media);
 assert.deepEqual(reverse.captions,duplicated.captions);
});
