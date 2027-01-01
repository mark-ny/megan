import {test} from 'node:test';
import assert from 'node:assert/strict';
import {creativeContext,searchCreativeCards,CREATIVE_LIBRARY_TITLE} from '../src/lib/creative-knowledge/library-ui';
import type {CreativeCard} from '../src/lib/creative-knowledge/catalog';
import {addCreativePackDraft,parseCreativePack,CREATIVE_PACK_MAX_BYTES} from '../src/lib/projects/creative-pack';
import type {ProjectWorkspace} from '../src/lib/projects/format';
const cards:CreativeCard[]=[
 {id:'a',title:'Synthetic buyer hook',category:'marketing',summary:'Relevance first',principles:['Use a clear promise.'],tags:['outreach'],provenance:'Original fixture'},
 {id:'b',title:'Synthetic motion study',category:'motion',summary:'Intentional pacing',principles:['Review the transitions.'],tags:['video','hook'],provenance:'Original fixture'}
];
test('filter/search category, title, principles and tags; exact chosen reference with provenance',()=>{
 assert.deepEqual(searchCreativeCards(cards,'hook','all').map(c=>c.id),['a','b']);
 assert.deepEqual(searchCreativeCards(cards,'hook','motion').map(c=>c.id),['b']);
 assert.deepEqual(searchCreativeCards(cards,'CLEAR promise','marketing').map(c=>c.id),['a']);
 const context=creativeContext([cards[1],cards[0]]);
 assert.equal(context.valid,true);assert.equal(context.characters,context.text.length);assert.ok(context.text.includes('Provenance: Original fixture'));assert.ok(context.text.includes('not proof of execution'));
 assert.ok(context.text.indexOf(cards[1].title)<context.text.indexOf(cards[0].title));
 assert.equal(CREATIVE_LIBRARY_TITLE,'Creative Team Library');
});
test('oversize reference is blocked without truncation; empty and credential-like references blocked',()=>{
 const large={...cards[0],principles:['x'.repeat(8100)]};
 const context=creativeContext([large]);assert.equal(context.valid,false);assert.ok(context.text.includes('x'.repeat(8100)));assert.ok(context.error);
 assert.equal(creativeContext([]).valid,false);
 assert.equal(creativeContext([{...cards[0],summary:'sk-or-v1-'+'a'.repeat(50)}]).valid,false);
});
const pack={format:'megan-creative-project-v1',name:'Synthetic creative project',instructions:'Fixture instructions.',files:[{name:'Synthetic notes.md',text:'Original fixture evidence.'}]};
const workspace:ProjectWorkspace={projects:[{id:'existing',name:'Existing',instructions:'Keep me.',files:[]}],memory:{enabled:true,text:'Keep memory',entries:[{id:'note',label:'Scoped',text:'Original memory',projectId:'existing',updatedAt:1}]}};
test('pack append creates new IDs and preserves exact existing workspace/memory',()=>{
 let i=0;const result=addCreativePackDraft(workspace,parseCreativePack(JSON.stringify(pack)),()=>['new-project','new-file'][i++]);
 assert.deepEqual(result.workspace.projects[0],workspace.projects[0]);assert.deepEqual(result.workspace.memory,workspace.memory);
 assert.equal(result.projectId,'new-project');assert.equal(result.workspace.projects[1].files[0].id,'new-file');
 assert.equal(workspace.projects.length,1);assert.equal(result.workspace.projects.length,2);
});
test('pack rejects unknown fields, malformed format, raw IDs, workspace size, credential text and collisions',()=>{
 for(const v of [{...pack,memory:{}},{...pack,id:'existing'},{...pack,format:'other'},{...pack,files:[{id:'old',name:'f',text:'x'}]},{...pack,files:Array.from({length:13},()=>({name:'f',text:'x'}))},{...pack,files:[{name:'secret',text:'sk-or-v1-'+'a'.repeat(50)}]}])assert.throws(()=>parseCreativePack(JSON.stringify(v)));
 assert.throws(()=>parseCreativePack('x'.repeat(CREATIVE_PACK_MAX_BYTES+1)));
 assert.throws(()=>addCreativePackDraft(workspace,parseCreativePack(JSON.stringify(pack)),()=> 'existing'));
 assert.throws(()=>addCreativePackDraft({...workspace,projects:Array.from({length:20},(_,i)=>({id:'p'+i,name:'Project',instructions:'',files:[]})),memory:{enabled:false,text:''}},parseCreativePack(JSON.stringify(pack)),()=>crypto.randomUUID()));
 assert.equal(workspace.projects.length,1);
});
