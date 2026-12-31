import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AccountHistoryClient,HistoryRequestError,type HistorySnapshot,type HistorySummary} from '../src/lib/accounts/history-client';
const id='8bb94fb2-26de-4f21-8b8b-5ea2b8992ee2';
const s:HistorySnapshot={id,title:'Roadmap',modelId:'openrouter/free',systemPrompt:'Be clear',messages:[{id:'u1',role:'user',content:'Help'}]};
const summary=(revision:number,messageCount:number):HistorySummary=>({id,title:'Roadmap',modelId:'openrouter/free',messageCount,revision,updatedAt:new Date(revision*1000).toISOString()});
const json=(o:unknown,status=200)=>new Response(JSON.stringify(o),{status,headers:{'Content-Type':'application/json'}});
test('logical saves serialize revision and preserve complete long answer',async()=>{
 let revision=0;const seen:Record<string,unknown>[]=[];
 const client=new AccountHistoryClient('a',(async (url:string,opts?:RequestInit)=>{
  assert.match(url,/accountId=a/);const body=JSON.parse(String(opts?.body));seen.push(body);assert.equal(body.expectedRevision,revision);
  await new Promise(r=>setTimeout(r,10));return json({conversation:summary(++revision,body.messages.length)})
 }) as typeof fetch);
 const first=client.save(s),final=client.save({...s,messages:[...s.messages,{id:'a1',role:'assistant',content:'x'.repeat(120000)}]});
 await first;assert.equal(client.isUnsaved(id),true);await final;
 assert.equal(seen.length,2);assert.equal((seen[1].messages as any[])[1].content.length,120000);
 assert.equal(client.snapshot().items[0].revision,2);assert.equal(client.isUnsaved(id),false);
});
test('stale conflict does not retry or adopt remote list revision',async()=>{
 const seen:number[]=[];
 const client=new AccountHistoryClient('a',(async (url:string,opts?:RequestInit)=>{
  if(opts?.method==='GET'&&url.includes('conversations/'))return json({conversation:summary(2,1),messages:s.messages,systemPrompt:s.systemPrompt});
  if(opts?.method==='GET')return json({conversations:[summary(7,12)]});
  if(opts?.method==='PUT'){seen.push(JSON.parse(String(opts.body)).expectedRevision);return json({error:'Conflict'},409)}
  throw Error('Unexpected');
 }) as typeof fetch);
 await client.read(id);await client.refresh();await assert.rejects(client.save(s),HistoryRequestError);assert.deepEqual(seen,[2]);
 await assert.rejects(client.save(s),HistoryRequestError);assert.deepEqual(seen,[2]);assert.equal(client.isUnsaved(id),true);
 assert.equal(await client.read(id),null); // never overwrites unsynced browser state
});
test('delete waits for save and uses confirmed revision',async()=>{
 let revision=0;const actions:string[]=[];
 const client=new AccountHistoryClient('a',(async (_url:string,opts?:RequestInit)=>{
  const body=JSON.parse(String(opts?.body));assert.equal(body.expectedRevision,revision);actions.push(String(opts?.method));
  if(opts?.method==='PUT'){await new Promise(r=>setTimeout(r,5));return json({conversation:summary(++revision,1)})}
  return json({deleted:true,revision:++revision});
 }) as typeof fetch);
 const saved=client.save(s),removed=client.remove(id);await saved;await removed;
 assert.deepEqual(actions,['PUT','DELETE']);assert.equal(client.snapshot().items.length,0);assert.equal(client.isUnsaved(id),false);
 await assert.rejects(client.save(s)); // client tombstone prevents re-creating the identifier
});
test('deleting a new unsynced conversation sends revision-zero tombstone',async()=>{
 let deleted=false;const client=new AccountHistoryClient('a',(async (_url:string,opts?:RequestInit)=>{
  assert.equal(opts?.method,'DELETE');assert.equal(JSON.parse(String(opts?.body)).expectedRevision,0);deleted=true;
  return json({deleted:true,revision:1});
 }) as typeof fetch);
 await client.remove(id);assert.equal(deleted,true);await assert.rejects(client.save(s));
});

test('simultaneous refreshes share one account-scoped live read, never cached results',async()=>{
 let calls=0;const pending:((r:Response)=>void)[]=[];
 const client=new AccountHistoryClient('a',(async (url:string,opts?:RequestInit)=>{
  assert.match(url,/accountId=a/);assert.equal(opts?.cache,'no-store');calls++;
  return new Promise<Response>(resolve=>pending.push(resolve));
 }) as typeof fetch);
 const initial=client.refresh(),focus=client.refresh(),online=client.refresh();
 assert.equal(initial,focus);assert.equal(focus,online);assert.equal(calls,1);
 assert.equal(client.snapshot().loading,true);
 pending.shift()!(json({conversations:[summary(1,1)]}));await initial;
 assert.equal(client.snapshot().loading,false);assert.equal(client.snapshot().items[0].revision,1);
 const later=client.refresh();assert.equal(calls,2);pending.shift()!(json({conversations:[summary(2,2)]}));await later;
 assert.equal(client.snapshot().items[0].revision,2);
});

test('mutation invalidates in-flight summary deduplication and stale errors',async()=>{
 const pending:((r:Response)=>void)[]=[];
 const client=new AccountHistoryClient('a',(async (_url:string,opts?:RequestInit)=>{
  if(opts?.method==='PUT')return json({conversation:summary(1,1)});
  return new Promise<Response>(resolve=>pending.push(resolve));
 }) as typeof fetch);
 const stale=client.refresh();await client.save(s);
 const fresh=client.refresh();assert.notEqual(stale,fresh);assert.equal(pending.length,2);
 pending[1](json({conversations:[summary(1,1)]}));await fresh;
 pending[0](json({error:'Old request'},500));await stale;
 assert.equal(client.snapshot().items[0].revision,1);assert.equal(client.snapshot().error,'');
});

test('close and reopen cannot let an old in-flight refresh overwrite a newer account read',async()=>{
 const pending:((r:Response)=>void)[]=[];
 const client=new AccountHistoryClient('a',(async ()=>new Promise<Response>(resolve=>pending.push(resolve))) as typeof fetch);
 const old=client.refresh();
 client.close();client.open();
 const fresh=client.refresh();assert.notEqual(old,fresh);assert.equal(pending.length,2);
 pending[1](json({conversations:[summary(2,2)]}));await fresh;
 pending[0](json({conversations:[summary(1,1)]}));await old;
 assert.equal(client.snapshot().items[0].revision,2);
});
