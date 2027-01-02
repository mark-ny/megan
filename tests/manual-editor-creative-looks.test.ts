import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createCreativeBloodKernel,CREATIVE_BLOOD_WASM_PATH} from '../src/lib/manual-editor/creative-blood';
import {CREATIVE_LOOK_IDS,CREATIVE_LOOKS,planCreativeLook,type CreativeLook} from '../src/lib/manual-editor/creative-looks';
import {createProject,appendClip,updateClipVisual,parseProjectJson,DEFAULT_CLIP_VISUAL,type AssetMetadata} from '../src/lib/manual-editor/timeline';

test('all original looks scale with actual Blood and exact explicitly labeled local fallback',async()=>{
 const kernel=await createCreativeBloodKernel(new Uint8Array(readFileSync(new URL('../public'+CREATIVE_BLOOD_WASM_PATH,import.meta.url))));
 for(const look of CREATIVE_LOOK_IDS){
  for(let intensity=0;intensity<=100;intensity++){
   const blood=planCreativeLook(look,intensity,kernel);
   const fallback=planCreativeLook(look,intensity);
   assert.equal(blood.engine,'blood');assert.equal(fallback.engine,'local-math');assert.deepEqual(blood.values,fallback.values);
   for(const v of Object.values(blood.values))assert.ok(v>=0&&v<=2&&Math.abs(v*20-Math.round(v*20))<1e-9);
  }
  assert.deepEqual(planCreativeLook(look,0,kernel).values,{brightness:1,contrast:1,saturation:1});
  assert.deepEqual(planCreativeLook(look,100,kernel).values,CREATIVE_LOOKS[look].values);
 }
 assert.equal(planCreativeLook('mono-detail',50,kernel).values.saturation,.5);
 assert.equal(planCreativeLook('mono-detail',100,kernel).values.saturation,0);
});
test('unknown or executable-shaped look and out of bounds intensity fail closed',()=>{
 for(const look of ['__proto__','constructor','url(https://bad)','unknown'])assert.throws(()=>planCreativeLook(look as CreativeLook,100),/Unknown/);
 for(const value of [-1,101,1.5,NaN,Infinity])assert.throws(()=>planCreativeLook('neutral',value),/0–100/);
 assert.throws(()=>planCreativeLook('neutral',50,{ease:()=>NaN}),/Invalid/);
});
test('applied ordinary color values preserve all other transforms and round-trip project JSON',()=>{
 const assets:AssetMetadata[]=[{id:'fixture',name:'fixture.webm',durationMs:1000,width:320,height:180,mime:'video/webm',size:42}];
 let project=appendClip(createProject(),'fixture',assets);
 const id=project.clips[0].id;
 project=updateClipVisual(project,id,{opacity:.75,x:.15,rotation:20},assets);
 const changed=updateClipVisual(project,id,planCreativeLook('mono-detail',100).values,assets);
 assert.deepEqual(changed.clips[0].visual,{...DEFAULT_CLIP_VISUAL,opacity:.75,x:.15,rotation:20,brightness:1.05,contrast:1.2,saturation:0});
 assert.deepEqual(parseProjectJson(JSON.stringify(changed),assets),changed);
 assert.equal(project.clips[0].visual?.saturation,1);
});
