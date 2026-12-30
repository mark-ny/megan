import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AccountHistoryClient,HistoryRequestError,type HistorySnapshot,type HistorySummary} from '../src/lib/accounts/history-client';
import {normalizeSnapshot,parseSave} from '../src/lib/conversations/format';
import {assertAccountScope} from '../src/lib/intelligence/access';
import {parseWorkspace,type ProjectWorkspace} from '../src/lib/projects/format';
import {searchProjectContext,retrievalAttachments,mergeProjectWorkspaces,projectFileFromDocument} from '../src/lib/projects/retrieval';
import {buildDocument} from '../src/lib/knowledge';
const json=(o:unknown,status=200)=>new Response(JSON.stringify(o),{status,headers:{'Content-Type':'application/json'}});
const snapshot:HistorySnapshot={id:'chat-a',title:'Demo',modelId:'openrouter/free',systemPrompt:'Project instructions',projectId:'project-a',messages:[{id:'u',role:'user',content:'Test',context:[{title:'memory',text:'Approved note'}]},{id:'a',role:'assistant',content:'Partial exact',interruption:'Stopped',checkpoint:{used:[],blocked:[],smart:true}}]};
const {id,...record}=snapshot;
function summary(s:HistorySnapshot,rev:number):HistorySummary{return {id:s.id,title:s.title,modelId:s.modelId,messageCount:s.messages.length,revision:rev,updatedAt:new Date(rev*1000).toISOString(),...(s.projectId?{projectId:s.projectId}:{}),...(s.parentConversationId?{parentConversationId:s.parentConversationId}:{})}}
test('account conversation metadata remains inside validated encrypted snapshot and permits legacy records',()=>{
 assert.deepEqual(normalizeSnapshot(record),record);
 assert.deepEqual(parseSave({...record,expectedRevision:3}).snapshot,record);
 assert.throws(()=>normalizeSnapshot({...record,projectId:'../not-an-id'}));
 assert.throws(()=>normalizeSnapshot({...record,parentConversationId:'credential token'}));
 const {projectId:_,...legacy}=record;assert.deepEqual(normalizeSnapshot(legacy),legacy);
});
test('claimed account evaluated before any session or legacy key route access',async()=>{
 let calls=0;const read=async()=>{calls++;return {id:'b'}};
 await assertAccountScope(undefined,read);assert.equal(calls,0);
 await assertAccountScope('b',read);assert.equal(calls,1);
 await assert.rejects(assertAccountScope('a',read),{status:409});
 await assert.rejects(assertAccountScope('a',async()=>null),{status:401});
});
test('ambiguous commit then network loss reconciles exact revision and latest checkpoint without duplicating saved turns',async()=>{
 let remote:HistorySnapshot|undefined,revision=0,lose=true;
 const f=async(url:string,opts?:RequestInit)=>{
  if(opts?.method==='GET')return json({conversation:summary(remote!,revision),messages:remote!.messages,systemPrompt:remote!.systemPrompt});
  const body=JSON.parse(String(opts!.body));if(body.expectedRevision!==revision)return json({error:'Conflict'},409);
  const {expectedRevision,...payload}=body;remote={id,...payload};revision++;
  if(lose){lose=false;throw Error('Network lost after commit')}
  return json({conversation:summary(remote!,revision)});
 };
 const c=new AccountHistoryClient('a',f as typeof fetch);
 await assert.rejects(c.save(snapshot));assert.equal(c.isUnsaved(id),true);
 const next={...snapshot,messages:[snapshot.messages[0],{...snapshot.messages[1],content:'Partial exact plus newest text'}]};
 await c.save(next);assert.equal(revision,2);assert.equal(remote!.messages[1].content,'Partial exact plus newest text');assert.equal(c.isUnsaved(id),false);
 assert.deepEqual(await c.exportSnapshot(id),next);
});
test('true stale conflict keeps draft and can create an explicit recovered branch without changing remote original',async()=>{
 const server=new Map<string,{s:HistorySnapshot;rev:number}>([[id,{s:{...snapshot,messages:[{id:'u',role:'user',content:'Remote account edit'}]},rev:2}]]);
 const f=async(url:string,opts?:RequestInit)=>{
  const key=decodeURIComponent(url.split('?')[0].split('/').at(-1)!);const existing=server.get(key);
  if(opts?.method==='GET'){if(key==='conversations')return json({conversations:[...server.values()].map(v=>summary(v.s,v.rev))});return json({conversation:summary(existing!.s,existing!.rev),messages:existing!.s.messages,systemPrompt:existing!.s.systemPrompt})}
  const body=JSON.parse(String(opts!.body));if(body.expectedRevision!==(existing?.rev??0))return json({error:'Conflict'},409);
  const {expectedRevision,...payload}=body;const s={id:key,...payload};const rev=expectedRevision+1;server.set(key,{s,rev});return json({conversation:summary(s,rev)});
 };
 const c=new AccountHistoryClient('a',f as typeof fetch);
 await assert.rejects(c.save(snapshot),HistoryRequestError);assert.equal(c.snapshot().conflicts?.includes(id),true);
 assert.deepEqual(c.pendingSnapshot(id),snapshot);
 const branch=await c.forkPending(id);assert.notEqual(branch.id,id);
 assert.equal(branch.parentConversationId,id);assert.equal(branch.projectId,'project-a');
 assert.equal(server.get(id)?.s.messages[0].content,'Remote account edit');assert.equal(server.get(branch.id)?.s.messages[1].content,'Partial exact');
 assert.equal(c.isUnsaved(id),false);
});
const projectA={id:'a',name:'A',instructions:'Use selected facts.',files:[{id:'doc-a',name:'Handbook',text:'unrelated '.repeat(900)+'\nEXACT RARE turbine specification 48 mm'}]};
const projectB={id:'b',name:'B',instructions:'Other project',files:[{id:'doc-b',name:'Private',text:'turbine private project b secret'}]};
const memory={enabled:true,text:'General manual preference',entries:[{id:'ma',label:'Turbine note',text:'Project A turbine note',projectId:'a',updatedAt:1},{id:'mb',label:'Turbine note',text:'Project B turbine note',projectId:'b',updatedAt:2},{id:'mg',label:'Rare turbine',text:'Global turbine preference',updatedAt:3}]};
const workspace:ProjectWorkspace={projects:[projectA,projectB],memory};
test('relevant document search finds late text, scoped memories never cross-project, disabled memory is not retrieved',()=>{
 const data=parseWorkspace(workspace);const hits=searchProjectContext(data,'a','rare turbine',{includeMemory:true});
 assert.ok(hits.some(h=>h.id.startsWith('file:doc-a:')&&h.text.includes('48 mm')));
 assert.ok(hits.some(h=>h.id==='memory:ma'));assert.ok(hits.some(h=>h.id==='memory:mg'));
 assert.ok(!hits.some(h=>h.id==='memory:mb'||h.id.startsWith('file:doc-b')));
 assert.ok(!searchProjectContext(data,undefined,'turbine',{includeMemory:true}).some(h=>h.id==='memory:ma'||h.id==='memory:mb'||h.kind==='document'));
 assert.ok(!searchProjectContext({...data,memory:{...data.memory,enabled:false}},'a','turbine',{includeMemory:true}).some(h=>h.kind==='memory'));
 const foreign=searchProjectContext(data,'b','turbine',{includeMemory:true}).find(h=>h.id==='memory:mb')!;assert.throws(()=>retrievalAttachments(data,'a',[foreign],{instructions:false,legacyMemory:false}));
 const attached=retrievalAttachments(data,'a',hits.filter(h=>h.id==='memory:ma'||h.text.includes('48 mm')),{instructions:true,legacyMemory:false});
 assert.equal(attached.length,3);assert.ok(attached.some(c=>c.text.includes('48 mm')));assert.ok(!JSON.stringify(attached).includes('Project B'));
});
test('project parser rejects duplicate, orphan or invalid location metadata; imported PDF source page location retained',()=>{
 assert.throws(()=>parseWorkspace({...workspace,memory:{...memory,entries:[{...memory.entries[0],projectId:'other'}]}}));
 assert.throws(()=>parseWorkspace({...workspace,memory:{...memory,entries:[memory.entries[0],memory.entries[0]]}}));
 const doc=buildDocument({id:'pdf',sourceId:'pdf',fileName:'manual.pdf',format:'pdf',byteLength:40,pages:[{text:'Page one',page:1},{text:'turbine proof on second page',page:2}],pageCount:2});
 const f=projectFileFromDocument(doc);const data=parseWorkspace({...workspace,projects:[{...projectA,files:[f]},projectB]});
 assert.match(searchProjectContext(data,'a','turbine')[0].location,/page 2/);
 assert.throws(()=>parseWorkspace({...data,projects:[{...projectA,files:[{...f,locations:[{start:0,end:100000,page:1,fromLine:1,toLine:1}]}]},projectB]}));
});
test('three-way workspace merge retains disjoint edits, refuses conflicts and deletion resurrection',()=>{
 const local={...workspace,projects:[{...projectA,name:'Local A'},projectB]};
 const remote={...workspace,projects:[projectA,{...projectB,name:'Remote B'}]};
 const merged=mergeProjectWorkspaces(workspace,local,remote);
 assert.deepEqual(merged.projects.map(p=>p.name),['Local A','Remote B']);
 const conflict={...workspace,projects:[{...projectA,name:'Remote A'},projectB]};assert.throws(()=>mergeProjectWorkspaces(workspace,local,conflict));
 assert.throws(()=>mergeProjectWorkspaces(workspace,local,{...workspace,projects:[projectB],memory:{...memory,entries:memory.entries.filter(m=>m.projectId!=='a')}}));
});
