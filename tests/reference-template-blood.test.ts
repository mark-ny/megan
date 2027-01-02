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

test('compiled classifier exposes optional reusable style; legacy no-style recipes roundtrip exactly',async()=>{
 const {inferBloodTemplate}=await import('../src/lib/reference-template/blood');
 const source=stats([0,90,492,155,430,0,0,0]).map((f,i)=>({...f,timeMs:i*125,luma:[0,163,319,482,645,645,645,645][i],
  dark:i===0?1000:0,bright:0,centroidX:500,spread:i===0?0:400,energy:i===0?0:33,horizontalChange:500}));
 const {cuts,styles}=await inferBloodTemplate(await readCore(),source,1000);
 assert.ok(cuts.every(n=>n===0));
 assert.equal(styles[0]?.transitionIn,'fade-black');
 const template=buildReferenceTemplate(source,cuts,{...observed,durationMs:1000,samplePeriodMs:125},undefined,styles);
 assert.deepEqual(parseReferenceTemplate(JSON.stringify(template)),template);
 const media:AssetMetadata={id:'clip',name:'local.webm',mime:'video/webm',width:320,height:180,durationMs:3000,size:10};
 const bindings=[{slotId:'shot-01',assetId:'clip',inMs:100,speed:1 as const}];
 const project=applyReferenceTemplate(template,[media],bindings);
 assert.deepEqual(project.clips[0].templateStyle,styles[0]);
 const shortened=validateReferenceTemplate({...template,shots:[{...template.shots[0],durationMs:200}]});
 assert.equal(applyReferenceTemplate(shortened,[media],bindings).clips[0].templateStyle?.transitionMs,100);
 for(const style of [{...styles[0],motion:'camera-pose'},{...styles[0],transitionMs:1001},{...styles[0],intensity:2},{...styles[0],url:'https://invalid.test'},{...styles[0],transitionMs:1.5},null]){
  assert.throws(()=>validateReferenceTemplate({...template,shots:[{...template.shots[0],style}]}));
 }
 await assert.rejects(inferBloodTemplate(await readCore(),source.map((f,i)=>i===0?{...f,luma:1001}:f),1000));
 const old=buildReferenceTemplate(frame,await inferBloodCuts(await readCore(),frame,1600),observed);
 assert.ok(old.shots.every(s=>!Object.hasOwn(s,'style')));
});
