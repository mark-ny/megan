import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inferBloodCuts} from '../src/lib/reference-template/blood';
import {applyReferenceTemplate,buildReferenceTemplate,parseReferenceTemplate,templateDuration,validateReferenceTemplate,type FrameStatistics} from '../src/lib/reference-template/model';
import {projectDuration,trimClip,type AssetMetadata} from '../src/lib/manual-editor/timeline';
const stats=(changes:number[],returns:number[]=[]):FrameStatistics[]=>changes.map((change,i)=>({timeMs:i*200,change,returnChange:returns[i]??1000}));
const observed={durationMs:1600,width:320,height:180,samplePeriodMs:200,sampleCount:8};
const readCore=()=>readFile(new URL('../public/reference-template-blood-v0.0.30.wasm',import.meta.url));
const frame=stats([0,12,10,700,8,10,670,12]);
test('actual compiled Blood WASM validates memory and identifies hard cut estimates',async()=>{
 const bytes=await readCore(),m=await WebAssembly.compile(Uint8Array.from(bytes).buffer);
 assert.deepEqual(WebAssembly.Module.imports(m),[]);
 assert.ok(WebAssembly.Module.exports(m).some(x=>x.name==='infer_reference_cuts'));
 const scores=await inferBloodCuts(bytes,frame,1600);
 assert.deepEqual(scores,[0,0,0,870,0,0,840,0]);
 const t=buildReferenceTemplate(frame,scores,observed);
 assert.deepEqual(t.shots.map(x=>x.durationMs),[500,600,500]);assert.equal(t.engine,'blood-0.0.30');assert.equal(t.aspect,'16:9');
 const again=parseReferenceTemplate(JSON.stringify(t));assert.deepEqual(again,t);
});
test('Blood rejects malicious/invalid input; local flash is suppressed',async()=>{
 const bytes=await readCore();const f=stats([0,12,850,850,5],[1000,1000,12,1000,1000]);
 assert.deepEqual(await inferBloodCuts(bytes,f,1000),[0,0,0,0,0]);
 await assert.rejects(inferBloodCuts(bytes,stats([0,1200]),600));
 await assert.rejects(inferBloodCuts(bytes,[{timeMs:1,change:0,returnChange:0},{timeMs:200,change:400,returnChange:0}],400));
 await assert.rejects(inferBloodCuts(new Uint8Array(8),f,1000));
});
test('template application binds only actual verified local replacement assets and returns editable v1 project',async()=>{
 const t=buildReferenceTemplate(frame,await inferBloodCuts(await readCore(),frame,1600),observed);
 const edited=validateReferenceTemplate({...t,shots:t.shots.map((s,i)=>i===0?{...s,durationMs:800}:s)});
 const asset:AssetMetadata={id:'replacement',name:'Original-local.webm',durationMs:3000,width:320,height:180,mime:'video/webm',size:1234};
 const bindings=edited.shots.map(s=>({slotId:s.id,assetId:asset.id,inMs:200,speed:1 as const}));
 const project=applyReferenceTemplate(edited,[asset],bindings);
 assert.equal(templateDuration(edited),1900);assert.equal(projectDuration(project),1900);
 assert.ok(project.clips.every(c=>c.assetId===asset.id&&c.volume===0));
 const trimmed=trimClip(project,project.clips[0].id,200,600,[asset]);assert.equal(projectDuration(trimmed),1500);
 assert.throws(()=>applyReferenceTemplate(edited,[],bindings));assert.throws(()=>applyReferenceTemplate(edited,[asset],bindings.map(b=>({...b,inMs:2900}))));
 assert.throws(()=>validateReferenceTemplate({...edited,originalMusic:'song'}));assert.throws(()=>validateReferenceTemplate({...edited,shots:edited.shots.map(s=>({...s,url:'https://example.invalid'}))}));
});
