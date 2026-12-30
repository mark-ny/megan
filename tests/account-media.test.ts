import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {cloudflareCredential,parseCloudflareCredential} from '../src/lib/accounts/key-format';
import {encryptProviderKey,decryptProviderKey} from '../src/lib/accounts/crypto';
import {createConnectionsHandler} from '../src/lib/accounts/connections-http';
import {createCloudflareImageHandler} from '../src/lib/image-studio/cloudflare-http';
import {generateCloudflareImage} from '../src/lib/image-studio/cloudflare';
import {ChatError,validateChat} from '../src/lib/intelligence/protocol';
const secret=randomBytes(32).toString('base64');
const credentialA={accountId:'a'.repeat(32),apiToken:'synthetic_token_'+ 'X'.repeat(20)};
const credentialB={accountId:'b'.repeat(32),apiToken:'synthetic_token_'+ 'Y'.repeat(20)};
const origin='https://megan.example';
const req=(body:unknown,url='/api/image/cloudflare',requestOrigin=origin)=>new Request(origin+url,{method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json'},body:JSON.stringify(body)});
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ8sAAAAASUVORK5CYII=';
const consent={prompt:'A blue dot',confirmFreePlan:true,confirmRemainingAllowance:true};
test('Cloudflare composite validates, encrypts account plus token and is not a chat provider',()=>{
 const normalized=cloudflareCredential(credentialA)!;
 assert.deepEqual(parseCloudflareCredential(normalized),credentialA);
 for(const invalid of [{...credentialA,accountId:'https://evil.test/'},{...credentialA,apiToken:'bad token'},{...credentialA,extra:true},null])assert.equal(cloudflareCredential(invalid),undefined);
 const ciphertext=encryptProviderKey(normalized,'alice','cloudflare',secret);
 assert.ok(!ciphertext.includes(credentialA.apiToken)&&!ciphertext.includes(credentialA.accountId));
 assert.deepEqual(parseCloudflareCredential(decryptProviderKey(ciphertext,'alice','cloudflare',secret)),credentialA);
 assert.throws(()=>decryptProviderKey(ciphertext,'bob','cloudflare',secret));
 assert.throws(()=>decryptProviderKey(ciphertext,'alice','openrouter',secret));
 assert.throws(()=>validateChat({provider:'cloudflare',modelId:'example/free:free',messages:[{role:'user',content:'Hi'}]},new Set()));
});
function fixture(){
 let account:string|null='alice',writes=0,lookups=0,posts=0;
 const saved=new Map<string,string>();
 const records:{accountId:string;token:string}[]=[];
 const connections=createConnectionsHandler({
  currentAccount:async()=>account?{id:account}:null,
  saveAccountKeys:async(id,keys)=>{
   writes++;assert.equal(id,account);
   if(keys.cloudflare===null)saved.delete(id);
   if(typeof keys.cloudflare==='string')saved.set(id,encryptProviderKey(keys.cloudflare,id,'cloudflare',secret));
   return {openrouter:true,google:false,tavily:false,cloudflare:saved.has(id)};
  }
 });
 const transport=(async(input:RequestInfo|URL,init?:RequestInit)=>{
  posts++;const m=String(input).match(/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/([a-f0-9]{32})\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
  assert.ok(m);assert.equal(init?.redirect,'error');
  assert.deepEqual(JSON.parse(String(init?.body)),{prompt:'A blue dot',steps:4});
  const header=new Headers(init?.headers);records.push({accountId:m[1],token:header.get('authorization')!.slice(7)});
  return Response.json({success:true,result:{image:png}});
 }) as typeof fetch;
 const image=createCloudflareImageHandler({resolveSavedCredential:async(id)=>{
  lookups++;if(account!==id||!account)throw new ChatError(401,'Your sign-in changed.');
  const encrypted=saved.get(id);
  return encrypted&&decryptProviderKey(encrypted,id,'cloudflare',secret);
 },generate:generateCloudflareImage,transport});
 return {connections,image,setAccount:(id:string|null)=>account=id,writes:()=>writes,lookups:()=>lookups,posts:()=>posts,records};
}
test('save once: no provider calls, no key returned, exact owner and fresh consent on subsequent media request',async()=>{
 const f=fixture(),save=(id:string,value:unknown)=>f.connections(req({accountId:id,cloudflare:value},'/api/account/connections'));
 assert.equal((await save('alice',credentialA)).status,200);
 assert.equal(f.posts(),0);
 assert.equal((await save('alice',credentialA).then(r=>r.text())).includes(credentialA.apiToken),false);
 assert.equal((await save('alice',credentialA).then(r=>r.text())).includes(credentialA.accountId),false);
 const liveShape={...consent,useSavedKey:true,accountId:'alice'};
 const before=f.lookups();
 for(const p of [{...liveShape,confirmFreePlan:false},{...liveShape,confirmRemainingAllowance:false},{...liveShape,apiToken:credentialA.apiToken},{...liveShape,unknown:'data'}])assert.ok((await f.image(req(p))).status>=400);
 assert.equal(f.lookups(),before);assert.equal(f.posts(),0);
 const received=await f.image(req(liveShape));assert.equal(received.status,200);assert.equal(received.headers.get('Content-Type'),'image/png');assert.match(received.headers.get('Cache-Control')!,/no-store/);
 assert.deepEqual(f.records,[{accountId:credentialA.accountId,token:credentialA.apiToken}]);
 f.setAccount('bob');assert.equal((await f.image(req(liveShape))).status,401);assert.equal((await f.image(req({...liveShape,accountId:'bob'}))).status,401);
 assert.equal((await save('alice',credentialB)).status,409);
 assert.equal((await save('bob',credentialB)).status,200);
 assert.equal((await f.image(req({...liveShape,accountId:'bob'}))).status,200);
 assert.deepEqual(f.records.at(-1),{accountId:credentialB.accountId,token:credentialB.apiToken});
 assert.equal((await save('bob',null)).status,200);
 assert.equal((await f.image(req({...liveShape,accountId:'bob'}))).status,401);
 f.setAccount(null);assert.equal((await save('alice',credentialA)).status,401);assert.equal((await f.image(req(liveShape))).status,401);
 assert.equal((await f.image(req({...consent,useSavedKey:false,...credentialA}))).status,200); // guest session-only
 assert.equal((await f.image(req({...consent,useSavedKey:false,...credentialA},'/api/image/cloudflare','https://evil.example'))).status,403);
 assert.equal(f.posts(),3);
});
test('migration isolates media credentials without altering old keys',()=>{
 const ddl=readFileSync(new URL('../migrations/005_account_media.sql',import.meta.url),'utf8');
 assert.match(ddl,/FORCE ROW LEVEL SECURITY/);
 assert.match(ddl,/WITH CHECK \(account_id::text=current_setting\('megan.account_id',true\)\)/);
 assert.doesNotMatch(ddl,/ALTER TABLE megan_private\.provider_keys/);
 assert.doesNotMatch(ddl,/api_token|cloudflare_account_id/);
});
