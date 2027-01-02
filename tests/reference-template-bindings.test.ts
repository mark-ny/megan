import {test} from 'node:test';
import assert from 'node:assert/strict';
import {autoBindTemplate} from '../src/app/video/reference-template-bindings';
import type {AssetMetadata} from '../src/lib/manual-editor/timeline';
import type {ReferenceTemplate} from '../src/lib/reference-template/model';
const template:ReferenceTemplate={schema:'megan-reference-template-v1',engine:'blood-0.0.30',title:'Sequence',aspect:'16:9',observed:{durationMs:3000,width:320,height:180,samplePeriodMs:125,sampleCount:24},shots:[0,1,2].map(i=>({id:'shot-0'+(i+1),referenceStartMs:i*1000,referenceEndMs:(i+1)*1000,durationMs:1000,boundaryStrength:i===0?null:700,motionChange:50}))};
const photo:AssetMetadata={id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',name:'photo.png',durationMs:60000,width:160,height:90,mime:'image/png',size:1234};
const video:AssetMetadata={id:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',name:'video.webm',durationMs:2400,width:320,height:180,mime:'video/webm',size:4321};
test('ordered photos/video fill slots and repeat source only when necessary',()=>{
 const out=autoBindTemplate(template,[photo,video]);assert.deepEqual(out.bindings.map(x=>x.assetId),[photo.id,video.id,photo.id]);assert.equal(out.shortened,0);assert.equal(out.reused,true);assert.equal(out.bindings[0].speed,1);
});
test('repeated video picks contiguous source spans when possible and restarts safely',()=>{
 const out=autoBindTemplate(template,[video]);assert.deepEqual(out.bindings.map(x=>x.inMs),[0,1000,0]);assert.equal(out.shortened,0);
});
test('short video slows or shortens the target, never changes observed intervals',()=>{
 const out=autoBindTemplate(template,[{...video,durationMs:300}]);assert.equal(out.shortened,3);assert.deepEqual(out.template.shots.map(x=>x.durationMs),[600,600,600]);assert.deepEqual(out.bindings.map(x=>x.speed),[.5,.5,.5]);assert.equal(out.template.shots[1].referenceStartMs,1000);assert.equal(template.shots[1].durationMs,1000);
});
test('audio alone cannot fill image or video slots',()=>assert.throws(()=>autoBindTemplate(template,[{...photo,mime:'audio/wav'}]),/local replacement/));
