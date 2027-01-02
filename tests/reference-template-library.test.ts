import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ORIGINAL_TEMPLATES,MAX_SAVED_TEMPLATES,loadSavedTemplates,storeTemplate,deleteSavedTemplate,templateScope,parseTemplateLibrary,describeRecipe} from '../src/app/video/reference-template-library';
import {validateReferenceTemplate,templateDuration} from '../src/lib/reference-template/model';
const memoryStorage=()=>{const data=new Map<string,string>();return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)},data}};
test('three native authored recipes validate; each has visible slot count/aspect and no external media',()=>{
 assert.equal(ORIGINAL_TEMPLATES.length,3);
 for(const card of ORIGINAL_TEMPLATES){assert.deepEqual(validateReferenceTemplate(card.recipe),card.recipe);assert.equal(card.origin,'original');assert.equal(card.recipe.shots.length,3);assert.match(describeRecipe(card.recipe),/3 slots/);assert.ok(templateDuration(card.recipe)>0);assert.doesNotMatch(JSON.stringify(card),/https?:|blob:|data:|\.mp4|\.png/)}
});
test('saved recipe is scoped, survives reload, and stores no bindings, generated media, or preview',()=>{
 const a=memoryStorage(),recipe=ORIGINAL_TEMPLATES[0].recipe,item=storeTemplate(a,'account-a',recipe,'original');
 assert.deepEqual(loadSavedTemplates(a,'account-a'),[item]);assert.deepEqual(loadSavedTemplates(a,'account-b'),[]);assert.deepEqual(loadSavedTemplates(a,null),[]);
 assert.notEqual(templateScope('guest'),templateScope(null));assert.notEqual(templateScope('account-a'),templateScope('account-b'));
 const raw=a.getItem(templateScope('account-a'))!;assert.doesNotMatch(raw,/assetId|blob:|previewUrl|bindings|sourceUrl|filename/);
 const reloaded=memoryStorage();reloaded.setItem(templateScope('account-a'),raw);assert.deepEqual(loadSavedTemplates(reloaded,'account-a'),[item]);
});
test('updating a saved item preserves ID and deletion is device-local',()=>{
 const s=memoryStorage(),first=storeTemplate(s,'a',ORIGINAL_TEMPLATES[0].recipe,'original');
 const edited=storeTemplate(s,'a',{...first.recipe,title:'Edited recipe'},'original',first.id);
 assert.equal(first.id,edited.id);assert.equal(loadSavedTemplates(s,'a').length,1);assert.equal(loadSavedTemplates(s,'a')[0].recipe.title,'Edited recipe');
 storeTemplate(s,'b',first.recipe,'imported');assert.deepEqual(deleteSavedTemplate(s,'a',edited.id),[]);assert.equal(loadSavedTemplates(s,'b').length,1);
});
test('bounded library rejects oversized malformed storage and unsupported recipe fields',()=>{
 const s=memoryStorage(),recipe=ORIGINAL_TEMPLATES[0].recipe;
 for(let i=0;i<MAX_SAVED_TEMPLATES;i++)storeTemplate(s,'a',recipe,'original');
 assert.throws(()=>storeTemplate(s,'a',recipe,'original'),/full/);
 assert.throws(()=>parseTemplateLibrary(JSON.stringify([{id:'x',origin:'blood',recipe,savedAt:0}])),/Invalid local template/);
 assert.throws(()=>parseTemplateLibrary('not-json'),/could not be read/);
 assert.throws(()=>storeTemplate(s,'b',{...recipe,bindings:[]} as any,'imported'),/Unexpected or missing/);
});
