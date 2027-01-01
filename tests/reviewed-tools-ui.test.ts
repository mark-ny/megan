import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureReviewOrigin,matchesReviewOrigin,reviewedContinuationPrompt,isReviewedContinuation,parseToolSuggestion,reviewedReference} from '../src/lib/intelligence/reviewed-tools-ui';
import {validateTaskContext} from '../src/lib/intelligence/task-context';
import type {RemoteTool} from '../src/lib/external-plugins/mcp';
const now={accountId:'a',conversationId:'conversation',navigation:2,messages:[{id:'u',role:'user' as const,content:'Find the relevant evidence',provider:'openrouter',modelId:'openrouter/free'},{id:'a1',role:'assistant' as const,content:'Review the proposal'}]};
test('reviewed continuation identifies latest originating exact request and free model, no stale account/navigation/turn',()=>{
 const origin=captureReviewOrigin(now,'a1')!;
 assert.equal(origin.prompt,now.messages[0].content);assert.equal(origin.modelId,'openrouter/free');
 assert.equal(matchesReviewOrigin(origin,now),true);
 for(const changed of [{...now,accountId:'b'},{...now,conversationId:'other'},{...now,navigation:3},{...now,messages:[...now.messages,{id:'u2',role:'user' as const,content:'New draft'}]}])assert.equal(matchesReviewOrigin(origin,changed),false);
 assert.equal(captureReviewOrigin(now,'old'),null);
 assert.equal(captureReviewOrigin({...now,messages:[{...now.messages[0],provider:'google',modelId:'gemini-2'},now.messages[1]]}),null);
 const prompt=reviewedContinuationPrompt(origin);assert.ok(isReviewedContinuation(prompt));assert.ok(prompt.endsWith(origin.prompt));assert.throws(()=>reviewedContinuationPrompt({...origin,prompt:'x'.repeat(30000)}));
});
test('suggestion must bind an exact discovered read-only hint and fingerprint; no execution or lossy arguments',()=>{
 const tools:RemoteTool[]=[{name:'lookup',description:'Synthetic read',inputSchema:{type:'object'},readOnlyHint:true,fingerprint:'fixture-a'},{name:'write',description:'Synthetic effect',inputSchema:{type:'object'},readOnlyHint:false,fingerprint:'fixture-b'}];
 const suggestion={tool:'lookup',fingerprint:'fixture-a',args:{query:'exact fixture',limit:2},why:'Relevant to request'};
 const parsed=parseToolSuggestion(suggestion,tools)!;assert.deepEqual(JSON.parse(parsed.argsJson),suggestion.args);assert.equal(parsed.tool,'lookup');assert.equal(parsed.why,suggestion.why);
 for(const bad of [{...suggestion,fingerprint:'changed'},{...suggestion,tool:'write',fingerprint:'fixture-b'},{...suggestion,args:[]},{...suggestion,args:{text:'x'.repeat(11000)}},{...suggestion,unexpected:'x'}])assert.equal(parseToolSuggestion(bad,tools),null);
});
test('reviewed reference preserved exactly when bounded; larger excerpt visibly marked and validates',()=>{
 const short=reviewedReference('Fixture','Untrusted output');
 assert.deepEqual(short,{title:'Fixture',text:'Untrusted output'});
 const long=reviewedReference('Fixture','😀'.repeat(10000));
 assert.ok(long.text.length<=7900);assert.ok(long.text.endsWith('[Excerpt truncated to the attachment limit.]'));assert.ok(validateTaskContext([long]));
 assert.throws(()=>validateTaskContext([reviewedReference('Fixture','sk-or-v1-'+'a'.repeat(50))]));
});
