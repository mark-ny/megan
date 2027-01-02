import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validateProject,parseProjectJson,trimClip,projectDuration,DEFAULT_CLIP_VISUAL,DEFAULT_TEMPLATE_STYLE,type Project,type AssetMetadata,type Speed} from '../src/lib/manual-editor/timeline';
import {trimPrimaryClipEdge} from '../src/lib/manual-editor/primary-clip-trim';
const v:AssetMetadata={id:'v',name:'synthetic.webm',mime:'video/webm',width:320,height:180,durationMs:10000,size:1000};
const i:AssetMetadata={...v,id:'i',name:'synthetic.png',mime:'image/png',durationMs:60000};
const a:AssetMetadata={id:'a',name:'synthetic.wav',mime:'audio/wav',width:1,height:1,durationMs:6000,size:1000};
const assets=[v,i,a];
const motion=[{at:0,easing:'ease-in' as const,x:0,y:0,scale:1,rotation:0,opacity:1},{at:1000000,easing:'linear' as const,x:.4,y:0,scale:1.3,rotation:10,opacity:.8}];
const p:Project=validateProject({version:1,name:'Primary trim',aspect:'16:9',localExportMode:'offline-timing',clips:[{id:'first',assetId:'v',inMs:1000,outMs:4000,speed:1.5,volume:.7,visual:{...DEFAULT_CLIP_VISUAL,scale:1.2},templateStyle:{...DEFAULT_TEMPLATE_STYLE,motion:'zoom-in',intensity:.3},motionKeys:motion},{id:'second',assetId:'v',inMs:5000,outMs:8000,speed:1,volume:.3}],captions:[{id:'cue',text:'Timeline cue',startMs:4000,endMs:4800}]},assets);
test('direct V1 trim maps output delta through positive source rate, retains timing metadata and ripple order',()=>{
 let r=trimPrimaryClipEdge(p,'first','start',500,assets);assert.equal(r.clip.inMs,1750);assert.equal(r.clip.outMs,4000);assert.equal(r.clipStartMs,0);assert.equal(r.oldEndMs,2000);assert.equal(r.newEndMs,1500);assert.equal(projectDuration(r.project),4500);
 assert.deepEqual(r.project,trimClip(p,'first',1750,4000,assets));assert.deepEqual(r.clip.motionKeys,motion);assert.deepEqual(r.project.clips[1],p.clips[1]);assert.equal(r.project.localExportMode,'offline-timing');assert.deepEqual(r.clip.visual,p.clips[0].visual);assert.deepEqual(r.clip.templateStyle,p.clips[0].templateStyle);assert.equal(r.project.captions[0].endMs,4500);
 r=trimPrimaryClipEdge(p,'second','end',-400,assets);assert.equal(r.clip.outMs,7600);assert.equal(r.clipStartMs,2000);assert.equal(r.newEndMs,4600);assert.equal(r.project.clips[0].inMs,p.clips[0].inMs);
 assert.deepEqual(parseProjectJson(JSON.stringify(r.project),assets),r.project);
});
test('clamps selected source edges, minimum source span and 60s sequence length',()=>{
 let r=trimPrimaryClipEdge(p,'first','start',-10000,assets);assert.equal(r.clip.inMs,0);assert.ok(r.limited);
 r=trimPrimaryClipEdge(p,'first','end',10000,assets);assert.equal(r.clip.outMs,10000);assert.ok(r.limited);
 r=trimPrimaryClipEdge(p,'first','start',10000,assets);assert.equal(r.clip.outMs-r.clip.inMs,100);
 const long={...v,id:'long',durationMs:60000},media=[...assets,long],almost={...p,clips:[{...p.clips[0],id:'target',speed:.5 as const,inMs:2000,outMs:3000},{id:'long',assetId:'long',inMs:0,outMs:57000,speed:1 as const,volume:0}],captions:[]};
 r=trimPrimaryClipEdge(almost,'target','end',10000,media);assert.equal(projectDuration(r.project),60000);assert.equal(r.clip.outMs,3500);assert.ok(r.limited);
});
test('clamp independent image, muted audio and hidden V2 absolute timing without losing layers or automation',()=>{
 const withLayers:Project=validateProject({...p,overlays:[{id:'im',assetId:'i',startMs:4300,endMs:4900,hidden:true}],audioTracks:[{id:'sound',assetId:'a',startMs:4200,inMs:0,outMs:750,volume:1,fadeInMs:0,fadeOutMs:0,muted:true,volumeKeys:[{at:0,volume:.4},{at:1000000,volume:1.4}]}],videoOverlays:[{id:'v2',assetId:'v',startMs:4600,inMs:0,outMs:300,hidden:true}]},assets);
 for(const edge of ['start','end'] as const){
  const r=trimPrimaryClipEdge(withLayers,'first',edge,edge==='start'?3000:-3000,assets);
  assert.equal(Math.floor(projectDuration(r.project)+1e-8),4950);assert.ok(r.limited);
  assert.deepEqual(r.project.overlays,withLayers.overlays);assert.deepEqual(r.project.videoOverlays,withLayers.videoOverlays);assert.deepEqual(r.project.audioTracks,withLayers.audioTracks);
 }
});
test('snap to playhead and existing cut only when mapped source fits; no snapping on keyboard/no option',()=>{
 const end=trimPrimaryClipEdge(p,'first','end',-470,assets,{playheadMs:1500,toleranceMs:80});assert.equal(end.clip.outMs,3250);assert.equal(end.newEndMs,1500);assert.ok(end.snapped);
 const start=trimPrimaryClipEdge(p,'second','start',-35,assets,{playheadMs:500,toleranceMs:80});assert.equal(start.clip.inMs,5000);assert.ok(start.snapped);
 const plain=trimPrimaryClipEdge(p,'first','end',-470,assets);assert.equal(plain.clip.outMs,3295);assert.equal(plain.snapped,false);
 const bad=trimPrimaryClipEdge(p,'first','start',-1000,assets,{playheadMs:-1000,toleranceMs:80});assert.equal(bad.clip.inMs,0);assert.equal(bad.snapped,false);
});
test('all admitted speed/edge extremes remain immutable, finite, valid; strict input errors',()=>{
 for(const speed of [.5,1,1.5,2] as Speed[]){
  const baseline=validateProject({...p,clips:[{...p.clips[0],speed},{...p.clips[1]}],captions:[]},assets),before=JSON.stringify(baseline);
  for(const edge of ['start','end'] as const)for(const delta of [-60000,-310.2,-50,0,50,321.7,60000]){
   const r=trimPrimaryClipEdge(baseline,'first',edge,delta,assets);assert.deepEqual(validateProject(r.project,assets),r.project);assert.equal(r.clip.speed,speed);assert.equal(JSON.stringify(baseline),before)
  }
 }
 assert.throws(()=>trimPrimaryClipEdge(p,'missing','start',0,assets));assert.throws(()=>trimPrimaryClipEdge(p,'first','start',NaN,assets));assert.throws(()=>trimPrimaryClipEdge(p,'first','middle' as never,0,assets));
 assert.throws(()=>trimPrimaryClipEdge(p,'first','end',0,assets,{playheadMs:0,toleranceMs:201}));
});
test('recent crop and reversed-derived positive-rate source semantics survive direct trim',()=>{
 const derived:AssetMetadata={...v,id:'reversed',name:'Reversed fixture.webm',durationMs:3000};
 const media=[...assets,derived];
 const newer=validateProject({...p,clips:[{...p.clips[0],assetId:derived.id,inMs:0,outMs:3000,volume:0,crop:{left:.15,right:.1,top:.05,bottom:.2}},p.clips[1]]},media);
 const q=trimPrimaryClipEdge(newer,'first','start',400,media).project;
 assert.equal(q.clips[0].assetId,derived.id);assert.equal(q.clips[0].inMs,600);assert.equal(q.clips[0].outMs,3000);
 assert.equal(q.clips[0].volume,0);assert.deepEqual(q.clips[0].crop,newer.clips[0].crop);assert.deepEqual(q.clips[0].motionKeys,motion);
 assert.deepEqual(q.clips[0].templateStyle,newer.clips[0].templateStyle);assert.equal(q.localExportMode,'offline-timing');
 assert.deepEqual(parseProjectJson(JSON.stringify(q),media),q);
});
