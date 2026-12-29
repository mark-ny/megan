import test from 'node:test';
import assert from 'node:assert/strict';
import {CLARIFICATION_OPEN,CLARIFICATION_CLOSE,ClarificationCapture,parseQuestions,parseClarificationFrame,parseRounds,parseAnswers,recommendedAnswers,clarificationInstruction,type ClarificationQuestion} from '../src/lib/intelligence/clarification';
import {runCompletion} from '../src/lib/intelligence/providers';
import {validateChat,withContext,type ChatEvent} from '../src/lib/intelligence/protocol';
import {normalizeSnapshot} from '../src/lib/conversations/format';
import {rollingChatHistory} from '../src/lib/intelligence/continuation';
import {sealConversation,openConversation} from '../src/lib/conversations/crypto';
import {randomBytes} from 'node:crypto';
const questions:ClarificationQuestion[]=[
 {prompt:'What output format do you prefer?',kind:'preference',options:['PDF','HTML'],recommended:1},
 {prompt:'Which audience is this for?',kind:'essential',options:['Customers','Internal team']},
];
const frame=CLARIFICATION_OPEN+JSON.stringify({questions})+CLARIFICATION_CLOSE;
test('strict whole-response clarification framing rejects prose, code fences, HTML, partial and extra keys',()=>{
 assert.deepEqual(parseClarificationFrame(frame),questions);
 for(const input of ['Example:\n'+frame,'```json\n'+frame+'\n```','<div>'+frame+'</div>',frame.slice(0,-2),frame+' extra',CLARIFICATION_OPEN+'{"questions":[],"action":"delete"}'+CLARIFICATION_CLOSE])assert.equal(parseClarificationFrame(input),undefined);
 assert.throws(()=>parseQuestions([{prompt:'Delete the database?',kind:'essential',options:['Yes','No'],recommended:0}]));
 assert.throws(()=>parseQuestions([{prompt:'Publish now?',kind:'preference',options:['Yes','No'],recommended:0}]));
 assert.throws(()=>parseQuestions([{prompt:'<img>',kind:'essential'}]));
 assert.throws(()=>parseQuestions([{prompt:'What is your API key?',kind:'essential'}]));
 assert.throws(()=>parseQuestions([{prompt:'Choose',kind:'essential',options:['One','One']}]));
 assert.equal(recommendedAnswers(questions),undefined);
 assert.deepEqual(recommendedAnswers([questions[0]]),['HTML']);
});
test('stream capture buffers only initial possible frame; partial/invalid frame inert, normal text immediate',()=>{
 const capture=new ClarificationCapture(true);
 for(const c of frame)assert.equal(capture.push(c),'');
 assert.deepEqual(capture.finish(true),{text:'',questions});
 const ordinary=new ClarificationCapture(true);
 assert.equal(ordinary.push('Hello'),'Hello');assert.equal(ordinary.push(frame),frame);
 assert.equal(ordinary.finish(true).questions,undefined);
 const truncated=new ClarificationCapture(true);truncated.push(frame);
 assert.deepEqual(truncated.finish(false),{text:frame,questions:undefined});
 const invalid=new ClarificationCapture(true);invalid.push(frame+'x');
 assert.equal(invalid.finish(true).text,frame+'x');
});
test('answers and rounds bounded, exact prior questions, no secret fields, no implicit default for required',()=>{
 assert.deepEqual(parseAnswers(questions,[' HTML ','My customers']),['HTML','My customers']);
 assert.throws(()=>parseAnswers(questions,['HTML','']));
 assert.throws(()=>parseAnswers(questions,['HTML','sk-or-v1-'+'x'.repeat(64)]));
 assert.throws(()=>parseRounds([{questions,answers:['HTML','Customers']},{questions} ],true));
 assert.throws(()=>parseRounds([{questions},{questions}],true));
 assert.throws(()=>parseRounds([{questions},{questions},{questions}],true));
 assert.deepEqual(parseRounds([{questions,dismissed:true}],true),[{questions,dismissed:true}]);
 assert.throws(()=>parseRounds([{questions,dismissed:true}]));
 assert.match(clarificationInstruction(2),/Do not emit a clarification frame/);
});
test('both selected provider paths return structured clarification, no marker deltas; explicit Google consent retained',async()=>{
 const base={messages:[{role:'user',content:'Make a document'}],stream:true,clarify:true};
 const seen:any[]=[],events:ChatEvent[]=[];
 const transport=async(url:RequestInfo|URL,init?:RequestInit)=>{
  const body=JSON.parse(String(init?.body));seen.push(body);
  const google=String(url).includes('googleapis');
  const chunks=[frame.slice(0,14),frame.slice(14)];
  const data=google?[...chunks.map(text=>({candidates:[{content:{parts:[{text}]}}]})),{candidates:[{finishReason:'STOP'}]}]:
   [...chunks.map(content=>({choices:[{delta:{content},finish_reason:null}]})),{choices:[{finish_reason:'stop'}]},'[DONE]'];
  return new Response(data.map(x=>'data: '+(typeof x==='string'?x:JSON.stringify(x))+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
 };
 for(const req of [{...base,provider:'openrouter',modelId:'example/free:free'},{...base,provider:'google',modelId:'gemini-example',allowGoogle:true}]){
  const result=await runCompletion(validateChat(req,new Set(['gemini-example'])),'fixture',new AbortController().signal,e=>events.push(e),transport as typeof fetch);
  assert.equal(result.reply,'');assert.deepEqual(result.clarification,questions);assert.equal(result.truncated,false);
 }
 assert.ok(!events.some(e=>e.type==='delta'));
 assert.match(seen[0].messages[0].content,/reasonable, reversible assumptions/);
 assert.match(seen[1].systemInstruction.parts[0].text,/clarification/);
});
test('same original task, partial answer and skill plus approved answers on continuation; answer metadata remains user-level',()=>{
 const skill={title:'Skill /audit',text:'# Audit\nInspect layout.',kind:'skill' as const};
 const original={role:'user' as const,content:'Make a document'};
 const metadata={provider:'openrouter',modelId:'openrouter/free',routing:'auto',autoTask:'writing',clarify:true,clarificationAnswers:[{questions,answers:['HTML','Customers']}],context:[skill]};
 const request=validateChat({...metadata,messages:rollingChatHistory([original],'Existing partial content',metadata)},new Set());
 const payload=withContext(request);
 assert.equal(payload[0].content,original.content);assert.equal(payload[1].content,'Existing partial content');
 assert.match(payload.at(-1)!.content,/User-approved clarification answers/);assert.match(payload.at(-1)!.content,/Customers/);assert.match(payload.at(-1)!.content,/Inspect layout/);
 assert.ok(payload.every(m=>m.role==='user'||m.role==='assistant'));
 assert.throws(()=>validateChat({...metadata,clarify:false,messages:[original]},new Set()));
});
test('encrypted history persists pending or accepted rounds, validates strict assistant-only metadata, no cross-account decryption',()=>{
 const snapshot={title:'Document',modelId:'openrouter/free',systemPrompt:'',messages:[{id:'u_a',role:'user',content:'Make a document',provider:'openrouter',modelId:'openrouter/free'},{id:'a_a',role:'assistant',content:'Prior partial',clarification:[{questions}]}]};
 const valid=normalizeSnapshot(snapshot);const key=randomBytes(32).toString('base64');
 const cipher=sealConversation(JSON.stringify(valid),'alice','chat',1,'snapshot',key);
 assert.ok(!cipher.includes('Prior partial'));assert.deepEqual(normalizeSnapshot(JSON.parse(openConversation(cipher,'alice','chat',1,'snapshot',key))),valid);
 assert.throws(()=>openConversation(cipher,'bob','chat',1,'snapshot',key));
 assert.throws(()=>normalizeSnapshot({...snapshot,messages:[{...snapshot.messages[0],clarification:[{questions}]}]}));
 assert.deepEqual(normalizeSnapshot({...snapshot,messages:[snapshot.messages[0],{...snapshot.messages[1],clarification:[{questions,answers:['HTML','Customers']}]}]}).messages[1].clarification,[{questions,answers:['HTML','Customers']}]);
});
test('repeat/third clarification refused by provider; malformed terminal frame is only inert text',async()=>{
 const transport=async()=>Response.json({choices:[{message:{content:frame},finish_reason:'stop'}]});
 const req={provider:'openrouter',modelId:'example/free:free',messages:[{role:'user',content:'Test'}],clarify:true,clarificationAnswers:[{questions,answers:['HTML','Customers']}]};
 await assert.rejects(runCompletion(validateChat(req,new Set()),'fixture',new AbortController().signal,()=>{},transport as typeof fetch),/repeated a question/);
 const bad=frame+' trailing';
 const completed=await runCompletion(validateChat({...req,clarificationAnswers:[]},new Set()),'fixture',new AbortController().signal,()=>{},(async()=>Response.json({choices:[{message:{content:bad},finish_reason:'stop'}]})) as typeof fetch);
 assert.equal(completed.reply,bad);assert.equal(completed.clarification,undefined);
});
