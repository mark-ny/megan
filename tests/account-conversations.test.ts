import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {normalizeSnapshot,parseSave,parseDelete,snapshotBytes,MAX_CONVERSATION_BYTES,type ConversationSnapshot,type ConversationSummary} from '../src/lib/conversations/format';
import {sealConversation,openConversation} from '../src/lib/conversations/crypto';
import {createConversationHandlers} from '../src/lib/conversations/http';
import {ChatError} from '../src/lib/intelligence/protocol';
const snapshot:ConversationSnapshot={title:'Private conversation',modelId:'openrouter/free',systemPrompt:'Be helpful.',messages:[
 {id:'u_first',role:'user',content:'Build me a site'},
 {id:'a_long',role:'assistant',content:'Example text. '.repeat(8500),provider:'openrouter',modelId:'example/model:free',modelName:'Example',latency:45.2,interruption:'Stopped',truncated:true},
]};
const summary=(id:string,s:ConversationSnapshot,revision:number):ConversationSummary=>({id,title:s.title,modelId:s.modelId,messageCount:s.messages.length,revision,updatedAt:new Date(0).toISOString()});
test('long, partial, interrupted conversation snapshots round-trip exactly',()=>{
 assert.ok(snapshot.messages[1].content.length>60_000);
 assert.deepEqual(parseSave({...snapshot,expectedRevision:1}),{expectedRevision:1,snapshot});
 assert.ok(snapshotBytes(snapshot)<MAX_CONVERSATION_BYTES);
 assert.equal(parseDelete({expectedRevision:2}),2);
});
test('invalid metadata, duplicate messages, unknown fields and text size fail without truncating',()=>{
 for(const x of [
  {...snapshot,apiKey:'fixture'},
  {...snapshot,messages:[{...snapshot.messages[0],secret:'fixture'}]},
  {...snapshot,messages:[snapshot.messages[0],snapshot.messages[0]]},
  {...snapshot,messages:[{...snapshot.messages[0],role:'system'}]},
  {...snapshot,messages:[{...snapshot.messages[0],latency:-1}]},
  {...snapshot,messages:[{...snapshot.messages[0],content:'sk-or-v1-'+'x'.repeat(64)}]},
 ])assert.throws(()=>normalizeSnapshot(x),e=>e instanceof ChatError&&e.status===400);
 assert.throws(()=>normalizeSnapshot({...snapshot,messages:[{id:'u_a',role:'user',content:'漢'.repeat(550_000)}]}),e=>e instanceof ChatError&&e.status===413);
 assert.throws(()=>parseSave({...snapshot,expectedRevision:-1}),ChatError);
 assert.throws(()=>parseDelete({expectedRevision:0,apiKey:'fixture'}),ChatError);
});
test('authenticated encryption separates summary, snapshot, account, revision and conversation',()=>{
 const secret=randomBytes(32).toString('base64'),plaintext=JSON.stringify(snapshot);
 const a=sealConversation(plaintext,'alice','one',2,'snapshot',secret);
 const b=sealConversation(plaintext,'alice','one',2,'snapshot',secret);
 assert.notEqual(a,b);assert.ok(!a.includes('Private conversation'));
 assert.equal(openConversation(a,'alice','one',2,'snapshot',secret),plaintext);
 for(const [owner,id,revision,kind] of [['bob','one',2,'snapshot'],['alice','two',2,'snapshot'],['alice','one',3,'snapshot'],['alice','one',2,'summary']] as const){
  assert.throws(()=>openConversation(a,owner,id,revision,kind,secret));
 }
 const parts=a.split('.');parts[2]=Buffer.alloc(16,5).toString('base64');
 assert.throws(()=>openConversation(parts.join('.'),'alice','one',2,'snapshot',secret));
});
function fixture(){
 let owner:string|null='alice',calls=0;
 const rows=new Map<string,{revision:number;data:ConversationSnapshot|null}>();
 const h=createConversationHandlers({
  currentAccount:async()=>owner?{id:owner}:null,
  listConversations:async account=>{calls++;return [...rows].filter(([k,r])=>k.startsWith(account+':')&&r.data).map(([k,r])=>summary(k.split(':')[1],r.data!,r.revision))},
  readConversation:async(account,id)=>{calls++;const r=rows.get(account+':'+id);return r?.data?{conversation:summary(id,r.data,r.revision),messages:r.data.messages,systemPrompt:r.data.systemPrompt}:null},
  saveConversation:async(account,id,expected,data)=>{
   calls++;const key=account+':'+id,old=rows.get(key);
   if(old?old.revision!==expected||!old.data:expected!==0)throw new ChatError(409,'Conflict');
   rows.set(key,{revision:expected+1,data});return summary(id,data,expected+1);
  },
  deleteConversation:async(account,id,expected)=>{
   calls++;const key=account+':'+id,old=rows.get(key);
   if(old?old.revision!==expected||!old.data:expected!==0)throw new ChatError(409,'Conflict');
   rows.set(key,{revision:expected+1,data:null});return expected+1;
  },
 });
 return {h,calls:()=>calls,owner:(id:string|null)=>{owner=id}};
}
const req=(method:string,account='alice',body?:unknown,origin='https://site.test')=>new Request('https://site.test/api/account/conversations/one?accountId='+account,{method,headers:{...(origin?{Origin:origin}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
test('API verified session + identity guard, origin, no store, and rejected unknown fields before storage',async()=>{
 const f=fixture();
 assert.equal((await f.h.list(req('GET','bob'))).status,409);
 assert.equal((await f.h.save(req('PUT','alice',{...snapshot,expectedRevision:0},'https://attacker.test'),'one')).status,403);
 assert.equal((await f.h.save(req('PUT','alice',{...snapshot,expectedRevision:0},''),'one')).status,403);
 assert.equal((await f.h.save(req('PUT','alice',{...snapshot,expectedRevision:0,apiKey:'fixture'}),'one')).status,400);
 assert.equal((await f.h.remove(req('DELETE','alice',{expectedRevision:1}),'../bad')).status,400);
 f.owner(null);const guest=await f.h.list(req('GET'));assert.equal(guest.status,401);assert.match(guest.headers.get('cache-control')!,/private, no-store/);
 assert.equal(f.calls(),0);
});
test('API snapshot create, update, read, owner separation, stale save/delete and tombstone contract',async()=>{
 const f=fixture();
 const saved=await f.h.save(req('PUT','alice',{...snapshot,expectedRevision:0}),'one');
 assert.equal(saved.status,201);assert.equal((await saved.json()).conversation.revision,1);
 const reading=await f.h.read(req('GET'),'one');assert.deepEqual((await reading.json()).messages,snapshot.messages);
 f.owner('bob');assert.equal((await f.h.read(req('GET','bob'),'one')).status,404);assert.deepEqual(await (await f.h.list(req('GET','bob'))).json(),{conversations:[]});
 f.owner('alice');
 assert.equal((await f.h.save(req('PUT','alice',{...snapshot,expectedRevision:1,title:'Changed'}),'one')).status,200);
 assert.equal((await f.h.save(req('PUT','alice',{...snapshot,expectedRevision:1}),'one')).status,409);
 assert.equal((await f.h.remove(req('DELETE','alice',{expectedRevision:1}),'one')).status,409);
 assert.deepEqual(await (await f.h.remove(req('DELETE','alice',{expectedRevision:2}),'one')).json(),{deleted:true,revision:3});
 assert.equal((await f.h.read(req('GET'),'one')).status,404);
 assert.equal((await f.h.save(req('PUT','alice',{...snapshot,expectedRevision:0}),'one')).status,409);
 assert.deepEqual(await (await f.h.list(req('GET'))).json(),{conversations:[]});
});
test('migration policy and storage source enforce owner-bound forced RLS, CAS writes and persistent tombstones',()=>{
 const ddl=readFileSync(new URL('../migrations/003_account_conversations.sql',import.meta.url),'utf8');
 const source=readFileSync(new URL('../src/lib/conversations/store.ts',import.meta.url),'utf8');
 assert.match(ddl,/FORCE ROW LEVEL SECURITY/);
 assert.match(ddl,/USING \(account_id::text=current_setting\('megan.account_id',true\)\)/);
 assert.match(ddl,/WITH CHECK \(account_id::text=current_setting\('megan.account_id',true\)\)/);
 assert.match(ddl,/GRANT SELECT, INSERT, UPDATE ON megan_private\.conversations TO megan_vault_runtime/);
 assert.doesNotMatch(ddl,/GRANT[^;]*DELETE[^;]*ON megan_private\.conversations/);
 assert.match(source,/pg_advisory_xact_lock/);
 assert.match(source,/revision=\$\{expectedRevision\} AND deleted_at IS NULL/);
 assert.match(source,/ON CONFLICT\s*\(account_id,id\) DO NOTHING/);
 assert.match(source,/summary_ciphertext=NULL,snapshot_ciphertext=NULL,storage_bytes=0/);
 assert.doesNotMatch(source,/DELETE FROM/);
});
