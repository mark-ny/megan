import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSnapshot} from '../src/lib/conversations/format';
import {parseWorkspace,projectAttachments,EMPTY_WORKSPACE} from '../src/lib/projects/format';
import {projectHandlers} from '../src/lib/projects/http';
import {runCompletion} from '../src/lib/intelligence/providers';
import {rollingChatHistory} from '../src/lib/intelligence/continuation';
import {ChatError,validateChat} from '../src/lib/intelligence/protocol';

test('checkpoint keeps exact task, attachments, original system and latest partial plus rotation; artifact versions survive validation',()=>{
 const snap={title:'Test',modelId:'openrouter/free',systemPrompt:'Current',messages:[{id:'u',role:'user',content:'Task',taskSystem:'Original system',context:[{title:'Skill /fixture',kind:'skill',text:'Exact instructions'}]},{id:'a',role:'assistant',content:'```html\n<div',interruption:'Saved partial response',checkpoint:{blocked:['a/model:free'],used:['b/model:free'],previous:'b/model:free',smart:true},artifactVersions:[{source:'<h1>edit</h1>',createdAt:1}]}]};
 assert.deepEqual(normalizeSnapshot(snap),snap);
 assert.throws(()=>normalizeSnapshot({...snap,messages:[snap.messages[0],{...snap.messages[1],checkpoint:{...snap.messages[1].checkpoint,key:'secret'}}]}));
});
test('projects parse bounded records, memory is explicitly staged, exact docs remain private until selected',()=>{
 const data=parseWorkspace({projects:[{id:'p',name:'Fixture',instructions:'Use clear design.',files:[{id:'f',name:'reference.md',text:'Private reference'}]}],memory:{enabled:true,text:'Preferred concise answers'}});
 assert.equal(projectAttachments(data.projects[0],[],data.memory,false).length,1);
 assert.equal(projectAttachments(data.projects[0],['f'],data.memory,true).length,3);
 assert.equal(projectAttachments(undefined,[],{enabled:false,text:'private'},true).length,0);
 assert.throws(()=>parseWorkspace({...data,memory:{enabled:true,text:'x'.repeat(4001)}}));
});
test('project API mocks account and origin isolation and revision conflicts',async()=>{
 let account:string|null='alice';const records=new Map<string,{revision:number;data:typeof EMPTY_WORKSPACE}>();
 const h=projectHandlers({account:async()=>account?{id:account}:null,read:async id=>records.get(id)??{revision:0,data:EMPTY_WORKSPACE},save:async(id,revision,data)=>{if(revision!==(records.get(id)?.revision??0))throw new ChatError(409,'Revision conflict');const next={revision:revision+1,data};records.set(id,next);return next}});
 const req=(method:string,id:string,body?:unknown,origin='https://fixture.test')=>new Request('https://fixture.test/api/account/projects?accountId='+id,{method,headers:{origin,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const body={revision:0,data:{projects:[],memory:{enabled:true,text:'Alice only'}}};
 assert.equal((await h.PUT(req('PUT','alice',body))).status,200);
 assert.equal((await h.PUT(req('PUT','alice',body))).status,409);
 assert.equal((await h.GET(req('GET','bob'))).status,409);
 assert.equal((await h.PUT(req('PUT','alice',body,'https://other.test'))).status,403);
 account='bob';assert.deepEqual(await (await h.GET(req('GET','bob'))).json(),{revision:0,data:EMPTY_WORKSPACE});
 account=null;assert.equal((await h.GET(req('GET','bob'))).status,401);
});
test('compact only old history against verified free catalog without losing latest tail/task/context',async()=>{
 const old=[{role:'user' as const,content:'Old 1'},{role:'assistant' as const,content:'a'.repeat(28000)},{role:'user' as const,content:'Old 2'},{role:'assistant' as const,content:'b'.repeat(28000)}];
 const task={role:'user' as const,content:'Create a landing page with all requirements.'};
 const partial='```html\n<div>exact newest output';
 const metadata={provider:'openrouter',modelId:'openrouter/free',routing:'auto',autoTask:'coding',stream:false,context:[{kind:'skill',title:'Skill /fixture',text:'Exact attached instructions'}],systemPrompt:'Keep original system',rotation:{blocked:[],used:[]}};
 const messages=rollingChatHistory([...old,task],partial,metadata);
 const request=validateChat({...metadata,messages},new Set());
 let called=0;let payload:any;
 const transport=async(input:RequestInfo|URL,init?:RequestInit)=>{
  if(String(input).includes('/models'))return Response.json({data:[{id:'fixture/small:free',name:'Fixture small',description:'Coding model',context_length:32768,pricing:{prompt:'0',completion:'0',request:'0'},architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:['max_tokens'],top_provider:{max_completion_tokens:4096}}]});
  called++;payload=JSON.parse(String(init?.body));return Response.json({model:'fixture/small:free',choices:[{message:{content:'done'},finish_reason:'stop'}]});
 };
 const answer=await runCompletion(request,'fixture-key',new AbortController().signal,()=>{},transport as typeof fetch);
 assert.equal(answer.reply,'done');assert.equal(called,1);assert.equal(payload.provider.max_price.completion,0);
 assert.ok(payload.messages.some((m:any)=>m.content===task.content));assert.ok(payload.messages.some((m:any)=>m.content===partial));assert.ok(payload.messages.at(-1).content.includes('Exact attached instructions'));
 assert.ok(payload.messages[0].content.includes('Keep original system'));assert.ok(!payload.messages.some((m:any)=>m.content==='Old 1'));
});
