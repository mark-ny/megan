import {test} from 'node:test';
import assert from 'node:assert/strict';
import {basicFeatures,captionEndBound,durationUnits,nearestCue,outputFrames,parseWorkerFeatures,rampSteps,samePlan,validPlan,type EditPlan,type WorkerFeatures} from '../src/app/video/edit-timeline';
import type {Limits} from '../src/app/video/edit-capabilities';
const limits:Limits={maxAssetBytes:12*1048576,maxReferences:2,maxDurationMs:20000,maxWidth:1280,maxHeight:1280,maxPixels:921600,maxFps:30,maxOutputMs:12000,maxSegments:6,maxResolution:720,ttlSeconds:21600};
const source={id:'a'.repeat(32),durationMs:4000};
const features:WorkerFeatures={editPlanVersions:[1,2],captions:true,speedRamps:true,beatHints:true};
const base={sourceId:source.id,aspect:'9:16' as const,rationale:'Purposeful pacing',segments:[{startMs:0,endMs:3001,speed:1 as const,grade:'neutral' as const,transition:'cut' as const,speedRamp:[0.75,1,1.5] as Array<0.75|1|1.5>}],version:2 as const,captions:[{startMs:0,endMs:1000,text:'Craft matters.',style:'clean' as const}]};
test('exact floor boundaries and rational duration/frame rounding',()=>{
 assert.deepEqual(rampSteps(base.segments[0]).map(s=>[s.startMs,s.endMs]),[[0,1000],[1000,2000],[2000,3001]]);
 assert.equal(durationUnits(base),1000*40+1000*30+1001*20);
 assert.equal(outputFrames(base),32+24+16);
 assert.equal(captionEndBound(base),3000);
 assert.equal(validPlan(base,source,'9:16',limits,2,features,'standard'),true);
});
test('v2 bounds reject Quick ramp, repeated/nonmonotonic ramp, overlapping, newline and unsupported fields',()=>{
 const check=(p:unknown,q:'standard'|'quick'='standard')=>validPlan(p,source,'9:16',limits,2,features,q);
 assert.equal(check(base,'quick'),false);
 for(const ramp of [[1,1,1],[0.5,2,1],[0.5,1]])assert.equal(check({...base,segments:[{...base.segments[0],speedRamp:ramp}]}),false);
 for(const captions of [[{...base.captions[0],text:'Caption\n'}],[{...base.captions[0],text:'<markup>'}],[...base.captions,{...base.captions[0],startMs:500}],[{...base.captions[0],endMs:3001}]])assert.equal(check({...base,captions}),false);
 assert.equal(check({...base,url:'https://example.invalid'}),false);
 assert.equal(check({...base,segments:[{...base.segments[0],endMs:899}]}),false);
});
test('v1 compatibility and conservative feature parsing, full plan equality and snap window',()=>{
 const {speedRamp,...segment}=base.segments[0];
 const {captions,...rest}=base;const v1={...rest,version:1 as const,segments:[segment]};
 assert.equal(validPlan(v1,source,'9:16',limits,1,basicFeatures,'standard'),true);
 assert.equal(validPlan({...v1,captions:[]},source,'9:16',limits,1,basicFeatures,'standard'),false);
 assert.deepEqual(parseWorkerFeatures(undefined,'standard',false),basicFeatures);
 assert.throws(()=>parseWorkerFeatures(features,'quick',false));
 assert.throws(()=>parseWorkerFeatures(features,'standard',true));
 assert.equal(samePlan(base,{...base,captions:[{...base.captions[0],text:'Different'}]}),false);
 assert.equal(samePlan(base,{...base,segments:[{...base.segments[0],speedRamp:[0.5,1,1.5]}]}),false);
 assert.equal(nearestCue(1000,[840,900,1100]),900);
 assert.equal(nearestCue(1000,[849,1151]),undefined);
 assert.equal(nearestCue(1000,[850]),850);
});
