import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {seal,unseal} from '../src/lib/connectors/crypto';
import {startGoogle,checkState,exchange,accessToken} from '../src/lib/connectors/oauth';
import {readItems} from '../src/lib/connectors/adapters';
import {discoverMcp} from '../src/lib/connectors/mcp';
import {scopes,validPAT,queryValue} from '../src/lib/connectors/protocol';
const key=Buffer.alloc(32,7).toString('base64');
process.env.MEGAN_KEY_ENCRYPTION_KEY=key;
process.env.MEGAN_PUBLIC_ORIGIN='https://megan.example';
process.env.MEGAN_GOOGLE_CONNECTOR_CLIENT_ID='fake-client';
process.env.MEGAN_GOOGLE_CONNECTOR_CLIENT_SECRET='fake-secret';
const response=(v:unknown)=>Response.json(v);
test('credential encryption binds account and connector, tampering denied',()=>{
 const x=seal({token:'test secret'},'a','github',key);assert.ok(!x.includes('secret'));assert.deepEqual(unseal(x,'a','github',key),{token:'test secret'});
 assert.throws(()=>unseal(x,'b','github',key));assert.throws(()=>unseal(x,'a','gmail',key));assert.throws(()=>unseal(x.replace(/^./,'!'),'a','github',key));
 assert.equal(validPAT('ghp_'+ 'x'.repeat(30)),false);assert.equal(validPAT('github_pat_'+ 'x'.repeat(30)),true);
});
test('Google OAuth uses narrowly scoped PKCE, owner bound expiring state, no secret in URL',()=>{
 const t=1000,{url,cookie}=startGoogle('a','google-drive',t),u=new URL(url);
 assert.equal(u.origin,'https://accounts.google.com');assert.equal(u.searchParams.get('scope'),scopes['google-drive']);assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.equal(u.searchParams.get('include_granted_scopes'),'false');assert.equal(u.searchParams.get('redirect_uri'),'https://megan.example/api/connectors/oauth/callback');assert.ok(!url.includes('fake-secret'));
 assert.equal(checkState(cookie,'a',u.searchParams.get('state')!,t).connector,'google-drive');assert.throws(()=>checkState(cookie,'b',u.searchParams.get('state')!,t));assert.throws(()=>checkState(cookie,'a','bad',t));assert.throws(()=>checkState(cookie,'a',u.searchParams.get('state')!,t+600001));
});
test('OAuth token exchange rejects expanded scope; refresh stays fixed host',async()=>{
 const x=startGoogle('account','gmail'),s=checkState(x.cookie,'account',new URL(x.url).searchParams.get('state')!);
 const make=(scope:string)=>async (u:any,init:any)=>{assert.equal(String(u),'https://oauth2.googleapis.com/token');assert.equal(init.redirect,'error');assert.equal(init.body.get('grant_type'),'authorization_code');assert.equal(init.body.get('code_verifier'),s.verifier);return response({scope,token_type:'Bearer',access_token:'access',refresh_token:'refresh',expires_in:3600})};
 await assert.rejects(exchange('code',s,make(scopes.gmail+' extra') as typeof fetch));
 const t=await exchange('code',s,make(scopes.gmail) as typeof fetch);assert.equal(t.refresh,'refresh');
 assert.equal(await accessToken({...t,expires:0},'gmail',(async(u:any,i:any)=>{assert.equal(String(u),'https://oauth2.googleapis.com/token');assert.equal(i.body.get('refresh_token'),'refresh');return response({access_token:'refreshed',scope:scopes.gmail})}) as typeof fetch),'refreshed');
});
test('Drive names only and escaping, GitHub metadata only, fixed HTTPS hosts',async()=>{
 const result=await readItems('google-drive','token',"foo' or trashed=true",(async(u:any,i:any)=>{assert.equal(u.hostname,'www.googleapis.com');assert.equal(u.pathname,'/drive/v3/files');assert.match(u.searchParams.get('q'),/foo\\' or trashed=true/);assert.equal(i.method,'GET');assert.equal(i.redirect,'error');return response({files:[{id:'abc',name:'Doc',mimeType:'text/plain',secret:'do not expose'}]})}) as typeof fetch);
 assert.equal(result[0].title,'Doc');assert.ok(!JSON.stringify(result).includes('secret'));assert.throws(()=>queryValue('x'.repeat(201)));
 const repos=await readItems('github','token','docs',(async(u:any,i:any)=>{assert.equal(u.hostname,'api.github.com');assert.equal(u.pathname,'/user/repos');assert.equal(i.method,'GET');return response([{full_name:'a/docs',description:'read',private:true},{full_name:'a/other'}])}) as typeof fetch);assert.equal(repos.length,1);assert.equal(repos[0].source,'https://github.com/a/docs');
});
test('Gmail uses metadata-only details and bounded result count; calendar excludes attendees',async()=>{
 const r=await readItems('gmail','token','hi',(async(u:any)=>{assert.equal(u.hostname,'gmail.googleapis.com');if(u.pathname.endsWith('/messages')){assert.equal(u.searchParams.get('maxResults'),'5');return response({messages:[{id:'good'},{id:'../../evil'}]})}assert.equal(u.searchParams.get('format'),'metadata');return response({payload:{headers:[{name:'Subject',value:'Hi'}],body:{data:'private body'}},snippet:'Preview'})}) as typeof fetch);
 assert.equal(r.length,1);assert.ok(!JSON.stringify(r).includes('private body'));
 const c=await readItems('google-calendar','token','',(async(u:any)=>{assert.equal(u.pathname,'/calendar/v3/calendars/primary/events');assert.ok(!u.searchParams.get('fields').includes('attendees'));return response({items:[{summary:'Event',start:{date:'2026-12-31'},attendees:[{email:'private'}]}]})}) as typeof fetch);assert.ok(!JSON.stringify(c).includes('private'));
});
test('MCP registry uses only exact host, negotiated session, read-only list',async()=>{
 const calls:string[]=[];const f=(async(u:any,i:any)=>{assert.equal(String(u),'https://developers.openai.com/mcp');assert.equal(i.redirect,'error');const b=JSON.parse(i.body);calls.push(b.method);if(b.method==='initialize')return new Response(JSON.stringify({jsonrpc:'2.0',id:1,result:{protocolVersion:'2025-03-26',capabilities:{tools:{}}}}),{headers:{'Content-Type':'application/json','Mcp-Session-Id':'test-session'}});assert.equal(i.headers['Mcp-Session-Id'],'test-session');if(b.method==='notifications/initialized')return new Response(null,{status:202});return new Response('data: '+JSON.stringify({jsonrpc:'2.0',id:2,result:{tools:[{name:'search',description:'read only'}]}})+'\n\n',{headers:{'Content-Type':'text/event-stream'}})}) as typeof fetch;
 await assert.rejects(discoverMcp('http://169.254.169.254',f));assert.equal(calls.length,0);assert.equal((await discoverMcp('openai-docs',f))[0].name,'search');assert.deepEqual(calls,['initialize','notifications/initialized','tools/list']);
});
test('migration forced owner RLS and API never returns stored credential',()=>{
 const migration=readFileSync('migrations/008_account_connectors.sql','utf8');assert.match(migration,/FORCE ROW LEVEL SECURITY/);assert.match(migration,/account_id::text=current_setting\('megan.account_id',true\)/);
 const route=readFileSync('src/app/api/connectors/route.ts','utf8');assert.match(route,/sameOrigin\(req,true\)/);assert.match(route,/if\(!account\)/);assert.match(route,/const items=await readItems/);
});

test('MCP approved call validates exact public query, schema, provider URL and text response',async()=>{
 const {callDocsMcp,docsInput}=await import('../src/lib/connectors/mcp');
 for(const url of ['http://developers.openai.com/path','https://developers.openai.com.evil.test/docs','https://developers.openai.com@169.254.169.254/docs','https://developers.openai.com:444/docs','https://developers.openai.com/docs?url=http://localhost','https://developers.openai.com/%2f%2fsecret'])assert.throws(()=>docsInput('fetch_openai_doc',url));
 assert.throws(()=>docsInput('write_file','secret'));assert.throws(()=>docsInput('search_openai_docs','sk-or-v1-'+'x'.repeat(40)));
 const calls:any[]=[];
 const f=(async(u:any,i:any)=>{assert.equal(String(u),'https://developers.openai.com/mcp');assert.equal(i.redirect,'error');const b=JSON.parse(i.body);calls.push(b);if(b.method==='initialize')return response({jsonrpc:'2.0',id:1,result:{protocolVersion:'2025-03-26',capabilities:{tools:{}}}});if(b.method==='notifications/initialized')return new Response(null,{status:202});if(b.method==='tools/list')return response({jsonrpc:'2.0',id:2,result:{tools:[{name:'search_openai_docs',inputSchema:{type:'object',properties:{query:{type:'string'},limit:{type:'integer'}},required:['query']}}]}});assert.equal(b.method,'tools/call');assert.deepEqual(b.params,{name:'search_openai_docs',arguments:{query:'streaming',limit:3}});return response({jsonrpc:'2.0',id:3,result:{content:[{type:'text',text:'Documentation excerpt'},{type:'image',data:'discard'}]}})}) as typeof fetch;
 const r=await callDocsMcp('openai-docs','search_openai_docs','streaming',f);assert.equal(r.text,'Documentation excerpt');assert.equal(calls.length,4);await assert.rejects(callDocsMcp('openai-docs','fetch_openai_doc','https://developers.openai.com/api/docs',f));assert.equal(calls.length,7);
});
