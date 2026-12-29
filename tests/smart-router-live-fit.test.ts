import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseFreeCatalog} from '../src/lib/intelligence/catalog';
import {classifyTask,chooseSmartModel} from '../src/lib/intelligence/smart-router';
import {validateChat,type ChatRequest} from '../src/lib/intelligence/protocol';
// Frozen, sanitized official public catalog fetched anonymously on 2026-12-29.
// No credentials or live inference; these expectations verify deterministic fit
// to the advertised metadata, not model quality or availability today.
const snapshot=JSON.parse(readFileSync(new URL('./live-free-catalog-20261229.json',import.meta.url),'utf8'));
const models=parseFreeCatalog(snapshot);
test('current live metadata: excludes tool-only/redirect models but keeps actual text model variants',()=>{
 assert.equal(snapshot.data.length,14);
 assert.ok(!models.some(m=>m.id==='scaledown/toolcall:free'));
 assert.ok(!models.some(m=>m.id.startsWith('~')));
 assert.equal(models.length,11);
 assert.ok(models.some(m=>m.id==='particle-ai/particle-1:free'));
 const only=snapshot.data.find((m:any)=>m.id==='scaledown/toolcall:free');
 assert.equal(parseFreeCatalog({data:[{...only,description:'Unknown tool selector'}]}).length,0);
 assert.equal(parseFreeCatalog({data:[{...only,supported_parameters:['max_tokens','tools']}]}).length,0);
});
test('actual representative prompts select distinct documented capability profiles, not max-context tie',()=>{
 const cases=[
  ['Hello','conversation','google/gemma-4-26b-a4b-it:free'],
  ['What is Kenya?','general','google/gemma-4-26b-a4b-it:free'],
  ['Write a business caption','writing','google/gemma-4-26b-a4b-it:free'],
  ['Write a script for a video','writing','google/gemma-4-26b-a4b-it:free'],
  ['Write a proposal about a website','writing','google/gemma-4-26b-a4b-it:free'],
  ['Build a landing page','coding','particle-ai/particle-1:free'],
  ['landing page','coding','particle-ai/particle-1:free'],
  ['Fix app CSS and redesign user interface','coding','particle-ai/particle-1:free'],
  ['Prove this equation','reasoning','nvidia/nemotron-3-ultra-550b-a55b:free'],
  ['Create an anime video','media','nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free'],
  ['Generate a picture','media','nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free'],
 ] as const;
 for(const [prompt,kind,id] of cases){
  assert.equal(classifyTask(prompt),kind,prompt);
  assert.equal(chooseSmartModel(models,kind,160)?.model.id,id,prompt);
 }
 assert.equal(chooseSmartModel(models,'conversation',160)?.maxOutput,2048);
});
test('explicit skill titles help vague requests but cannot override actual task; request schema accepts new categories',()=>{
 assert.equal(classifyTask('Use the skill to make it',['remotion-video']),'media');
 assert.equal(classifyTask('Use skill',['frontend-development']),'coding');
 assert.equal(classifyTask('Use skill',['content-principles']),'writing');
 assert.equal(classifyTask('Build a CSS landing page',['video-editing']),'coding');
 assert.equal(classifyTask('What is Kenya?',['video-editing']),'general');
 for(const autoTask of ['conversation','media'] as const)validateChat({provider:'openrouter',modelId:'openrouter/free',routing:'auto',autoTask,messages:[{role:'user',content:'hello'}]},new Set());
});
test('large context stays eligible; handoffs choose a distinct model and never lock on the prior/blocked model',()=>{
 const long=chooseSmartModel(models,'general',900000);
 assert.ok(long&&long.model.contextLength>=901024);
 assert.notEqual(long.model.id,'google/gemma-4-26b-a4b-it:free');
 const first=chooseSmartModel(models,'coding',3000)!;
 const second=chooseSmartModel(models,'coding',3000,{previous:first.model.id,used:[first.model.id],blocked:[]})!;
 assert.notEqual(first.model.id,second.model.id);
 assert.notEqual(second.model.id,'scaledown/toolcall:free');
 const third=chooseSmartModel(models,'coding',3000,{previous:second.model.id,used:[first.model.id,second.model.id],blocked:[first.model.id]})!;
 assert.notEqual(third.model.id,first.model.id);assert.notEqual(third.model.id,second.model.id);
 assert.equal(chooseSmartModel(models,'coding',3000,{used:[],blocked:models.map(m=>m.id)}),undefined);
});
test('manual selected free opt-in validates exact preferred model; no Google/cross-provider rotation',()=>{
 const manual={provider:'openrouter',modelId:'particle-ai/particle-1:free',routing:'selected',autoRotate:true,autoTask:'coding',messages:[{role:'user',content:'Build the site'}]};
 assert.equal(validateChat(manual,new Set()).autoRotate,true);
 for(const invalid of [
  {...manual,provider:'google',modelId:'gemini-fixture',allowGoogle:true},
  {...manual,modelId:'openrouter/free'}, {...manual,modelId:'example/model'},
  {...manual,routing:'auto'}, {...manual,reasoningMode:'deep'}
 ])assert.throws(()=>validateChat(invalid,new Set(['gemini-fixture'])));
});
