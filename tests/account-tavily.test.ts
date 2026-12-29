import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {encryptProviderKey,decryptProviderKey,validProviderKey} from '../src/lib/accounts/crypto';
import {saveAccountKeys} from '../src/lib/accounts/vault';
import {createConnectionsHandler} from '../src/lib/accounts/connections-http';
import {createSearchHandler} from '../src/lib/web-search/http';
import {ChatError,validateChat} from '../src/lib/intelligence/protocol';
import {validSearchKey} from '../src/lib/web-search/sources';
const key='tvly-fixture_search_key_123456789',other='tvly-another_test_account_key_1234';
const query='Official public documentation';
const origin='https://megan.example';
const req=(body:unknown,url='/api/web/search',requestOrigin=origin)=>new Request(origin+url,{method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json'},body:JSON.stringify(body)});
test('Tavily uses same provider-bound AEAD, does not become a chat model',()=>{
 const secret=randomBytes(32).toString('base64');
 assert.equal(validProviderKey('tavily',key),true);assert.equal(validSearchKey(key),true);
 assert.equal(validProviderKey('tavily',' '+key),false);assert.equal(validProviderKey('google',key),false);assert.equal(validProviderKey('openrouter',key),false);
 const a=encryptProviderKey(key,'alice','tavily',secret),b=encryptProviderKey(key,'alice','tavily',secret);
 assert.notEqual(a,b);assert.ok(!a.includes(key));assert.equal(decryptProviderKey(a,'alice','tavily',secret),key);
 assert.throws(()=>decryptProviderKey(a,'bob','tavily',secret));assert.throws(()=>decryptProviderKey(a,'alice','google',secret));
 assert.throws(()=>validateChat({provider:'tavily',modelId:'example/free:free',messages:[{role:'user',content:'Hi'}]},new Set()));
});
test('store rejects missing consent before any database access',async()=>{
 await assert.rejects(saveAccountKeys('fixture',{tavily:key}),e=>e instanceof ChatError&&e.status===400);
});
function fixture(){
 let account:string|null='alice',writes=0,lookups=0,searches=0,priv=false,owner=false;
 const saved=new Map<string,{tavily?:string;openrouter?:string;google?:string}>();
 const records:{key:string;query:string}[]=[];
 const status=(id:string)=>({tavily:!!saved.get(id)?.tavily,openrouter:!!saved.get(id)?.openrouter,google:!!saved.get(id)?.google});
 const connections=createConnectionsHandler({
  currentAccount:async()=>account?{id:account}:null,
  saveAccountKeys:async(id,keys,confirmed)=>{
   writes++;assert.equal(id,account);
   if(typeof keys.tavily==='string')assert.equal(confirmed,true);
   const next={...saved.get(id)};
   for(const [provider,value] of Object.entries(keys))if(value===null)delete next[provider as keyof typeof next];else if(value)next[provider as keyof typeof next]=value;
   saved.set(id,next);return status(id);
  },
 });
 const search=createSearchHandler({
  workspaceAuthorized:async()=>owner,workspaceIsPrivate:()=>priv,
  getStoredSearchKey:async(id)=>{lookups++;if(!account||account!==id)throw new ChatError(401,'Your sign-in changed.');return saved.get(id)?.tavily},
  webSearch:async(k,q)=>{searches++;records.push({key:k,query:q});return {query:q,checkedAt:new Date(0).toISOString(),sources:[{id:1,title:'Official page',url:'https://example.com/',excerpt:'Public text'}]}},
 });
 return {connections,search,setAccount:(id:string|null)=>account=id,setPrivate:(enabled:boolean,authorized:boolean)=>{priv=enabled;owner=authorized},writes:()=>writes,lookups:()=>lookups,searches:()=>searches,records};
}
test('Connections only persists newly supplied Tavily key with explicit plan assertion; clear separately',async()=>{
 const f=fixture(),url='/api/account/connections';
 assert.equal((await f.connections(req({accountId:'alice',tavily:key},url))).status,400);
 assert.equal((await f.connections(req({accountId:'alice',tavily:key,tavilyFreePlanConfirmed:false},url))).status,400);
 assert.equal((await f.connections(req({accountId:'alice',tavily:null,tavilyFreePlanConfirmed:true},url))).status,400);
 assert.equal((await f.connections(req({accountId:'bob',tavily:key,tavilyFreePlanConfirmed:true},url))).status,409);
 assert.equal((await f.connections(req({accountId:'alice',tavily:key,tavilyFreePlanConfirmed:true},url,'https://evil.example'))).status,403);
 assert.equal((await f.connections(req({accountId:'alice',tavily:key,tavilyFreePlanConfirmed:true,unknown:'danger'},url))).status,400);
 assert.equal(f.writes(),0);
 const response=await f.connections(req({accountId:'alice',tavily:key,tavilyFreePlanConfirmed:true,openrouter:'sk-or-v1-'+'a'.repeat(64)},url));
 assert.equal(response.status,200);assert.match(response.headers.get('Cache-Control')!,/private, no-store/);
 const raw=await response.text();assert.ok(!raw.includes(key));assert.deepEqual(JSON.parse(raw),{keys:{openrouter:true,google:false,tavily:true}});
 assert.deepEqual(await (await f.connections(req({accountId:'alice',google:'AIza'+'x'.repeat(35)},url))).json(),{keys:{openrouter:true,google:true,tavily:true}});
 assert.deepEqual(await (await f.connections(req({accountId:'alice',tavily:null},url))).json(),{keys:{openrouter:true,google:true,tavily:false}});
 assert.equal(f.writes(),3);
 f.setAccount(null);assert.equal((await f.connections(req({accountId:'alice',tavily:key,tavilyFreePlanConfirmed:true},url))).status,401);
 assert.equal(f.writes(),3);
});
test('stored and session search request modes are exclusive, verified, consent-gated, query-only and private',async()=>{
 const f=fixture();
 const save=(id:string,k:string)=>f.connections(req({accountId:id,tavily:k,tavilyFreePlanConfirmed:true},'/api/account/connections'));
 assert.equal((await f.search(req({query,accountId:'alice'}))).status,401);assert.equal(f.searches(),0);
 await save('alice',key);
 const r=await f.search(req({query,accountId:'alice'}));assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control')!,/private, no-store/);assert.ok(r.headers.get('Vary')!.includes('Cookie'));
 assert.ok(!(await r.text()).includes(key));assert.deepEqual(f.records,[{key,query}]);
 const lookupBefore=f.lookups();
 for(const payload of [{query,accountId:'alice',key},{query,accountId:'alice',freePlanConfirmed:true},{query,accountId:'alice',messages:['private content']},{query:query+' '+key,accountId:'alice'},{query,key},{query,key,freePlanConfirmed:true,context:'private'}]){
  assert.equal((await f.search(req(payload))).status,400);
 }
 assert.equal(f.lookups(),lookupBefore);assert.equal(f.searches(),1);
 f.setAccount('bob');assert.equal((await f.search(req({query,accountId:'alice'}))).status,401);
 assert.equal((await f.search(req({query,accountId:'bob'}))).status,401);
 await save('bob',other);assert.equal((await f.search(req({query,accountId:'bob'}))).status,200);assert.deepEqual(f.records.at(-1),{key:other,query});
 f.setAccount(null);assert.equal((await f.search(req({query,accountId:'bob'}))).status,401);
 assert.equal((await f.search(req({query,key,freePlanConfirmed:true}))).status,200);
 assert.equal((await f.search(req({query,key,freePlanConfirmed:true},'/api/web/search','https://evil.example'))).status,403);
 f.setPrivate(true,false);assert.equal((await f.search(req({query,key,freePlanConfirmed:true}))).status,401);assert.equal(f.searches(),3);
});
test('migration additive separate consent-checked table, forced RLS, scoped vault queries',()=>{
 const ddl=readFileSync(new URL('../migrations/004_account_tavily.sql',import.meta.url),'utf8');
 const vault=readFileSync(new URL('../src/lib/accounts/vault.ts',import.meta.url),'utf8');
 assert.match(ddl,/CREATE TABLE IF NOT EXISTS megan_private\.tavily_keys/);
 assert.match(ddl,/free_plan_confirmed BOOLEAN NOT NULL CHECK\(free_plan_confirmed IS TRUE\)/);
 assert.match(ddl,/FORCE ROW LEVEL SECURITY/);
 assert.match(ddl,/USING \(account_id::text=current_setting\('megan.account_id',true\)\)/);
 assert.match(ddl,/WITH CHECK \(account_id::text=current_setting\('megan.account_id',true\)\)/);
 assert.doesNotMatch(ddl,/ALTER TABLE megan_private\.provider_keys/);
 assert.match(vault,/SELECT ciphertext FROM megan_private\.tavily_keys WHERE account_id=\$\{account\.id\}::uuid AND free_plan_confirmed IS TRUE/);
 assert.match(vault,/encryptProviderKey\(keys\.tavily,accountId,'tavily',secret\(\)\)/);
});
