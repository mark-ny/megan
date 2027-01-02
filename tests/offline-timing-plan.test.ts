import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planFrames,planAudioSamples} from '../src/lib/manual-editor/offline/plan';
import {applySteppedRamp,insertFreeze,planFreeze} from '../src/lib/manual-editor/advanced-timing';
import {validateProject,type Project,type AssetMetadata} from '../src/lib/manual-editor/timeline';
const source:AssetMetadata={id:'s',name:'source.webm',durationMs:6000,width:320,height:180,mime:'video/webm',size:100};
const derived:AssetMetadata={...source,id:'hold',durationMs:1001};
const project:Project={version:1,name:'proof',aspect:'1:1',clips:[{id:'c',assetId:'s',inMs:0,outMs:6000,speed:1,volume:1}],captions:[]};
test('legacy project exact shape and strict export mode',()=>{assert.deepEqual(validateProject(project,[source]),project);assert.throws(()=>validateProject({...project,localExportMode:'bad'},[source]));});
test('ramp is real source partitions and deterministic output clock',()=>{const p=applySteppedRamp(project,'c',[.5,.5,1,2],[source]);assert.equal(p.localExportMode,'offline-timing');assert.deepEqual(p.clips.map(x=>[x.inMs,x.outMs,x.speed]),[[0,1500,.5],[1500,3000,.5],[3000,4500,1],[4500,6000,2]]);const f=planFrames(p.clips),a=planAudioSamples(p.clips);assert.equal(f.length,198);assert.equal(a.length,396000);assert.equal(a.durationUs,8250000);assert.equal(f[144].sourceMs,3000);assert.equal(f[180].sourceMs,4500);});
test('freeze at start middle end, silent and no source mutation',()=>{for(const at of [0,3000,6000]){const plan=planFreeze(project,at,1000,[source]),f=insertFreeze(project,plan,derived,[source,derived]);assert.equal(f.project.localExportMode,'offline-timing');assert.equal(f.project.clips.find(c=>c.id===f.clipId)?.volume,0);assert.equal(planAudioSamples(f.project.clips).length,336000);assert.deepEqual(project.clips,[{id:'c',assetId:'s',inMs:0,outMs:6000,speed:1,volume:1}]);} });
test('shortening cannot silently cut off captions and layers',()=>{assert.throws(()=>applySteppedRamp({...project,captions:[{id:'cc',text:'tail',startMs:5000,endMs:6000}]},'c',[2,2,2],[source]));});
test('bad schedules rejected',()=>{assert.throws(()=>planFrames([{...project.clips[0],outMs:30}]));assert.throws(()=>planFrames([{...project.clips[0],speed:0 as any}]));});
test('freeze at end retains outer source transition, middle holds motion pose',()=>{
 const p={...project,clips:[{...project.clips[0],templateStyle:{motion:'none' as const,transitionIn:'fade-black' as const,transitionOut:'fade-white' as const,transitionMs:300,intensity:1},visual:{fit:'contain' as const,scale:1,x:0,y:0,rotation:0,opacity:1,brightness:1,contrast:1,saturation:1},motionKeys:[{at:0,x:0,y:0,scale:1,rotation:0,opacity:1,easing:'linear' as const},{at:1000000,x:1,y:0,scale:2,rotation:0,opacity:1,easing:'linear' as const}]}]};
 const end=insertFreeze(p,planFreeze(p,6000,1000,[source]),derived,[source,derived]).project;assert.equal(end.clips[0].templateStyle?.transitionOut,'fade-white');
 const middle=insertFreeze(p,planFreeze(p,3000,1000,[source]),derived,[source,derived]).project;assert.ok(Math.abs(middle.clips[1].visual!.x-.5)<.0001);assert.equal(middle.clips[1].motionKeys,undefined);
});
test('actual compiled Blood supplies stepped curve',async()=>{const {readFileSync}=await import('node:fs'),{createCreativeBloodKernel}=await import('../src/lib/manual-editor/creative-blood'),{suggestedRamp}=await import('../src/lib/manual-editor/advanced-timing');const kernel=await createCreativeBloodKernel(new Uint8Array(readFileSync('public/creative-blood-v0.0.30.wasm')));assert.deepEqual(suggestedRamp(kernel,'ease-in','rise',4),[.5,.5,1,2]);});
