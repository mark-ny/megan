import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseToolActivity,appendToolActivity,MAX_TOOL_ACTIVITY,type ToolActivity} from '../src/lib/intelligence/tool-activity';
import {normalizeSnapshot} from '../src/lib/conversations/format';
import {sanitizeGuestHistory} from '../src/lib/accounts/guest-history';
const docs={type:'tool',name:'request_docs_read',status:'approval-required',summary:'Not executed.',proposal:{kind:'docs',tool:'search_openai_docs',query:'API streaming'}};
const completed={type:'tool',name:'calculate',status:'completed',summary:'Calculated locally.'};
const snapshot=(toolActivity:unknown,role='assistant')=>({title:'Chat with local tool',modelId:'openrouter/free',systemPrompt:'',messages:[{id:'message',role,content:'Output',toolActivity}]});
test('safe activity and exact proposal survive conversation normalization',()=>{
 assert.deepEqual(normalizeSnapshot(snapshot([completed,docs])).messages[0].toolActivity,[completed,docs]);
 assert.equal(parseToolActivity({...docs,proposal:{kind:'docs',tool:'fetch_openai_doc',query:'https://platform.openai.com/docs/guides/streaming#example'}})?.status,'approval-required');
});
test('history rejects unexpected fields, credentials, fake external completion, invalid URL and user records',()=>{
 const invalid=[{...docs,proposal:{...docs.proposal,query:'sk-or-v1-'+'a'.repeat(40)}},{...docs,proposal:{...docs.proposal,query:'password: fakepassword'}},{...docs,status:'completed',proposal:undefined},{...docs,proposal:{...docs.proposal,token:'never'}},{...docs,proposal:{kind:'docs',tool:'fetch_openai_doc',query:'https://evil.invalid/private'}},{...docs,proposal:{kind:'docs',tool:'fetch_openai_doc',query:'https://developers.openai.com/account'}}];
 for(const e of invalid){assert.equal(parseToolActivity(e),null);assert.throws(()=>normalizeSnapshot(snapshot([e])))}
 assert.throws(()=>normalizeSnapshot(snapshot([docs],'user')));
});
test('activity history is capped, deduplicated and excluded from guest snapshots',()=>{
 let events:ToolActivity[]=[];
 for(let i=0;i<MAX_TOOL_ACTIVITY+4;i++)events=appendToolActivity(events,{...completed,type:'tool',name:'calculate',status:'completed',summary:'Calculation '+i});
 assert.equal(events.length,MAX_TOOL_ACTIVITY);assert.equal(appendToolActivity(events,events.at(-1)!),events);
 assert.throws(()=>normalizeSnapshot(snapshot(Array(MAX_TOOL_ACTIVITY+1).fill(completed))));
 const guest=sanitizeGuestHistory({chat:{messages:[{role:'assistant',toolActivity:[docs]}]}});
 assert.equal('toolActivity' in guest.chat.messages[0],false);
});
