import {test} from 'node:test';import assert from 'node:assert/strict';
import {CREATIVE_KNOWLEDGE,CREATIVE_KNOWLEDGE_VERSION} from '../src/lib/creative-knowledge/catalog';
import {creativeGuidance,searchCreativeCards,selectCreativeKnowledge} from '../src/lib/creative-knowledge/guidance';
import {runCompletion} from '../src/lib/intelligence/providers';
import {createEditDecision,FREE_TEXT_MODEL,type EditPlan,type AssetObservation} from '../src/lib/video-edit/plan';
import {modelDraft} from '../src/lib/agents/model';
import {makePlan,start,localArtifact,dispatch} from '../src/lib/agents/engine';
import type {ChatRequest} from '../src/lib/intelligence/protocol';
const signal=new AbortController().signal;
test('catalog is original bounded guidance across seven categories, cards uniquely addressable and searchable',()=>{
 assert.equal(CREATIVE_KNOWLEDGE.length,19);assert.equal(new Set(CREATIVE_KNOWLEDGE.map(c=>c.id)).size,19);assert.equal(new Set(CREATIVE_KNOWLEDGE.map(c=>c.category)).size,7);
 assert.ok(CREATIVE_KNOWLEDGE.reduce((n,c)=>n+c.principles.length,0)>=76);assert.ok(searchCreativeCards('lip sync','animation').some(c=>c.id==='speech-lipsync'));
 const text=JSON.stringify(CREATIVE_KNOWLEDGE);assert.doesNotMatch(text,/markomodho|mak-portfolio|macrointeligenceai|\/workspace\/|libfile_|Sentinel_|\bsk-or-v1-|tvly-/i);assert.match(text,/not a verified beat grid/i);
});
test('targeted retrieval for real creative tasks, neutral chat does not receive irrelevant guidance; bounded static instructions',()=>{
 assert.equal(creativeGuidance('Solve algebra equation x + 5 = 9'), '');
 assert.ok(selectCreativeKnowledge('create anime character lip sync','chat').some(c=>c.id==='speech-lipsync'));
 assert.ok(selectCreativeKnowledge('marketing strategy for client leads','marketing-agent').some(c=>c.id==='audience-intent'));
 assert.ok(selectCreativeKnowledge('review a car edit','edit-review').some(c=>c.id==='quality-gate'));
 assert.ok(selectCreativeKnowledge('create a realistic 3d vehicle','chat').some(c=>c.id==='realistic-3d'));
 const g=creativeGuidance('reel edit: INJECT SECRET 12345', 'edit-plan',2600);assert.ok(g.length<=2600);assert.match(g,/Apply only operations supported/);assert.doesNotMatch(g,/INJECT SECRET 12345/);
 });
test('actual manual free model chat adapter gets relevant system guidance; unrelated prompt gets none',async()=>{
 const calls:any[]=[];const transport:typeof fetch=async(_u,init)=>{calls.push(JSON.parse(String(init?.body)));return Response.json({model:'example/model:free',choices:[{finish_reason:'stop',message:{content:'Planning draft'}}]});};
 const base:ChatRequest={provider:'openrouter',modelId:'example/model:free',routing:'selected',messages:[{role:'user',content:'Create a cinematic reel with a strong hook'}],stream:false};
 await runCompletion(base,'fixture',signal,()=>{},transport);
 await runCompletion({...base,messages:[{role:'user',content:'Explain the Pythagorean theorem'}]},'fixture',signal,()=>{},transport);
 assert.match(calls[0].messages[0].content,/Creative team playbook/);assert.match(calls[0].messages[0].content,/not a claim of training/);assert.doesNotMatch(JSON.stringify(calls[1]),/Creative team playbook/);
 assert.equal(calls[0].provider.max_price.prompt,0);
});
test('actual editor decision receives bounded reference-first and quality review playbook with original free/schema guard',async()=>{
 const source:AssetObservation={id:'a'.repeat(32),role:'source',durationMs:6000,width:360,height:640,fps:24,hasAudio:true,shotsMs:[0,1500],beatsMs:[1000]};
 const ref:AssetObservation={...source,id:'b'.repeat(32),role:'reference'};
 const preview:AssetObservation={...source,id:'c'.repeat(32),role:'preview',durationMs:2000};
 const plan:EditPlan={version:1,sourceId:source.id,aspect:'9:16',segments:[{startMs:0,endMs:2000,speed:1,grade:'neutral',transition:'cut'}],rationale:'Visible source metadata only.'};
 const calls:any[]=[];let review=false;const t:typeof fetch=async(url,init)=>{if(String(url).endsWith('/models'))return Response.json({data:[{id:FREE_TEXT_MODEL,pricing:{prompt:'0',completion:'0'},architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:['structured_outputs','response_format','tools']}]});calls.push(JSON.parse(String(init?.body)));return Response.json({model:FREE_TEXT_MODEL,choices:[{finish_reason:'stop',message:{content:JSON.stringify({plan,...(review?{review:{verdict:'pass',issues:[]}}:{})})}}]});};
 const input={accountId:'fixture-private-owner',mode:'plan',brief:'Cinematic car reel with source sound and reference',aspect:'9:16',assets:[source,ref],providerConsent:true};
 assert.deepEqual((await createEditDecision(input,'fixture',{fetcher:t})).plan,plan);review=true;
 assert.equal((await createEditDecision({...input,mode:'review',preview,previousPlan:plan},'fixture',{fetcher:t})).review?.verdict,'pass');
 assert.match(calls[0].messages[0].content,/\[reference-first\]/);assert.match(calls[1].messages[0].content,/\[quality-gate\]/);
 assert.match(calls[1].messages[0].content,/exact edit schema/);assert.equal(calls[0].provider.allow_fallbacks,false);assert.doesNotMatch(JSON.stringify(calls),/fixture-private-owner/);
});
test('marketing and creative specialists receive actual guidance in free drafts, local role plan includes versioned learned content',async()=>{
 const bodies:any[]=[];const f:typeof fetch=async(_u,init)=>{bodies.push(JSON.parse(String(init?.body)));return Response.json({choices:[{message:{content:'A draft.'}}]});};
 await modelDraft({role:'marketing',goal:'Plan a marketing campaign for a video editing service',context:'fixture context',dependencies:'',apiKey:'fixture'},f,signal);
 await modelDraft({role:'creative',goal:'Create cinematic anime acting and character lip sync',context:'',dependencies:'',apiKey:'fixture'},f,signal);
 assert.match(bodies[0].messages[0].content,/Creative team playbook/);assert.match(bodies[0].messages[0].content,/audience|buyer/i);assert.match(bodies[1].messages[0].content,/speech-lipsync|acting-staging|character-rigs/);
 assert.equal(bodies[0].provider.max_price.prompt,0);assert.equal(bodies[0].provider.allow_fallbacks,false);
 const j=start(makePlan({goal:'Create a video marketing campaign'},'fixture'),10);let current=j;const tasks=current.tasks;const task=tasks.find(t=>t.role==='marketing')!;assert.ok(task);assert.match(localArtifact(task,j).text,/Creative team guidance/);
});
