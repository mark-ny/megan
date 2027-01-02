import test from 'node:test';import assert from 'node:assert/strict';
import {createAssetHandler} from '../src/lib/openverse/http';
import {parseOpenverseResults} from '../src/lib/openverse/search';
import {issuePreviewCapability,verifyPreviewCapability,retrievePreview,createPreviewLimiter,MAX_PREVIEW_BYTES} from '../src/lib/openverse/transfer';
import {fetchAsset,mediaDescriptor} from '../src/lib/openverse/client-media';
import {prepareAssetForEditor} from '../src/lib/openverse/saved-assets';
const query={kind:'audio' as const,query:'turbo',license:'cc0' as const},owner='fixture-owner';
const bytes=new Uint8Array([73,68,51,4,0,0,0,0,0,0,16,35]);
const license='https://creativecommons.org/publicdomain/zero/1.0/';
const liveMetadata=[
 ['6c0ddbc4-380d-4afb-aae7-4f609c63b306','MB trac 1400 turbo running idle','jmagiera',440508,350569,20619,'engine'],
 ['c28d9c87-8845-40af-bdce-8b0c72904895','S39-09 Turbo bike running at constant speed.wav','craigsmith',675357,2524442,3172,'VEHICLE'],
 ['17e219a4-600a-4a2d-a2b2-37412ac4e23d','WRX - Exhaust sounds','ulose2piranha',273334,4168822,35207,'engine'],
] as const;
const raw=liveMetadata.map(([id,title,creator,sound,recordist,duration,tag])=>({id,title,creator,source:'freesound',license:'cc0',license_version:'1.0',license_url:license,foreign_landing_url:`https://freesound.org/people/${creator}/sounds/${sound}`,category:null,mature:false,duration,tags:[{name:tag}],url:`https://cdn.freesound.org/previews/${Math.floor(sound/1000)}/${sound}_${recordist}-hq.mp3`,filetype:'mp3'}));
const assets=parseOpenverseResults({results:raw},query),asset=assets[0],desc=mediaDescriptor(asset.downloadUrl,'audio-preview')!;
process.env.MEGAN_KEY_ENCRYPTION_KEY=Buffer.alloc(32,123).toString('base64');
const validResponse=()=>new Response(bytes,{headers:{'Content-Type':'audio/mpeg','Content-Length':String(bytes.length)}});

test('actual public screenshot metadata parses and preserves exact source/author/credit with synthetic bytes',async()=>{
 assert.equal(assets.length,3);
 for(const [i,a] of assets.entries()){
  const fileDesc=mediaDescriptor(a.downloadUrl,'audio-preview')!;
  const {file,asset:metadata}=await prepareAssetForEditor(owner,a,fileDesc,new Blob([bytes],{type:fileDesc.mime}));
  assert.equal(metadata.durationMs,liveMetadata[i][5]);assert.equal(metadata.credit,a.credit);assert.equal(metadata.creator,liveMetadata[i][2]);assert.equal(metadata.sourceUrl,raw[i].foreign_landing_url);
  assert.equal(file.type,'audio/mpeg');assert.deepEqual(new Uint8Array(await file.arrayBuffer()),bytes);
 }
});
test('signed capability only from sanitized SFX preview; tampering, expiry, other account rejected',()=>{
 const now=1700000000000,token=issuePreviewCapability(owner,asset,now)!;
 assert.ok(token);assert.equal(verifyPreviewCapability(owner,token,now).url,desc.url);
 for(const [account,t,when] of [['different',token,now],[owner,token.slice(0,-43)+'x'.repeat(43),now],[owner,token,now+16*60*1000],[owner,'x',now]] as const)assert.throws(()=>verifyPreviewCapability(account,t,when));
 assert.equal(issuePreviewCapability(owner,{...asset,sourceUrl:'https://freesound.org/people/fixture/sounds/9999'},now),undefined);
 assert.equal(issuePreviewCapability(owner,{...asset,license:'pdm'},now),undefined);
 assert.equal(issuePreviewCapability(owner,{...asset,downloadUrl:'https://evil.test/whatever.mp3'},now),undefined);
 const music=parseOpenverseResults({results:[{...raw[0],title:'music song'}]},query);assert.deepEqual(music,[]);
 const ambiguous=parseOpenverseResults({results:[{...raw[0],title:'sample 1',tags:[]}]},query);assert.equal(issuePreviewCapability(owner,ambiguous[0],now),undefined);
 assert.ok(!Buffer.from(token.split('.')[0],'base64url').toString().includes(owner));
});
test('same-origin handler authenticates, checks expected account, issues capability only on search, enforces budget and no arbitrary URL fetch',async()=>{
 let account:string|null=owner,origin=true,allow=true,calls=0,searches=0;
 const handler=createAssetHandler({account:async()=>account?{id:account,email:'fixture@example.invalid'}:null,checkOrigin:()=>origin,allow:()=>true,search:async()=>{searches++;return {results:assets,remaining:'3'}},allowPreview:()=>allow,preview:(d,s)=>retrievePreview(d,s,async(u,i)=>{calls++;assert.equal(u,desc.url);assert.equal(i?.method,'GET');assert.equal(i?.credentials,'omit');assert.equal(i?.redirect,'error');assert.equal(i?.referrerPolicy,'no-referrer');assert.ok(!new Headers(i?.headers).has('authorization')&&!new Headers(i?.headers).has('cookie'));return validResponse()})});
 const req=(body:unknown)=>new Request('https://megan.test/api/assets/openverse',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://megan.test'},body:JSON.stringify(body)});
 const r=await handler(req(query)),data=await r.json();assert.equal(searches,1);assert.equal(calls,0);
 const token=data.results[0].previewTransferToken;
 const transfer={action:'transfer-preview',expectedAccountId:owner,token};
 account=null;assert.equal((await handler(req(transfer))).status,401);account='other';assert.equal((await handler(req(transfer))).status,409);assert.equal((await handler(req({...transfer,expectedAccountId:'other'}))).status,403);account=owner;
 origin=false;assert.equal((await handler(req(transfer))).status,403);origin=true;
 assert.equal((await handler(req({...transfer,url:'https://evil.test'}))).status,400);assert.equal((await handler(req({...transfer,token:'notvalid'}))).status,400);
 allow=false;assert.equal((await handler(req(transfer))).status,429);assert.equal(calls,0);allow=true;
 const streamed=await handler(req(transfer));assert.equal(streamed.status,200);assert.equal(streamed.headers.get('Cache-Control'),'private, no-store');assert.equal(streamed.headers.get('Content-Type'),'audio/mpeg');assert.deepEqual(new Uint8Array(await streamed.arrayBuffer()),bytes);assert.equal(calls,1);assert.equal(searches,1);
});
test('server refuses explicit provider block, redirects, MIME/signature mismatch, length oversize and bounded unknown stream',async()=>{
 for(const [status,expected] of [[403,403],[401,403],[429,429],[302,502],[404,502]])await assert.rejects(retrievePreview(desc,new AbortController().signal,async()=>new Response(null,{status})),(e:any)=>e.status===expected);
 await assert.rejects(retrievePreview(desc,new AbortController().signal,async()=>new Response(bytes,{headers:{'Content-Type':'text/html'}})),(e:any)=>e.status===415);
 await assert.rejects(retrievePreview(desc,new AbortController().signal,async()=>new Response('fake',{headers:{'Content-Type':'audio/mpeg'}})),(e:any)=>e.status===415);
 await assert.rejects(retrievePreview(desc,new AbortController().signal,async()=>new Response(bytes,{headers:{'Content-Type':'audio/mpeg','Content-Length':String(MAX_PREVIEW_BYTES+1)}})),(e:any)=>e.status===413);
 let cancelled=false;const chunk=new Uint8Array(2*1024*1024);const stream=new ReadableStream({pull(c){c.enqueue(chunk)},cancel(){cancelled=true}});
 await assert.rejects(retrievePreview(desc,new AbortController().signal,async()=>new Response(stream,{headers:{'Content-Type':'audio/mpeg'}})),(e:any)=>e.status===413);assert.ok(cancelled);
 const c=new AbortController();c.abort();let calls=0;await assert.rejects(retrievePreview(desc,c.signal,async()=>{calls++;return validResponse()}));assert.equal(calls,0);
});
test('browser direct remains primary; network/CORS failure only triggers authenticated fallback; definitive failures never retry',async()=>{
 const token=issuePreviewCapability(owner,asset)!,auth={accountId:owner,token},signal=new AbortController().signal;
 let requests=0;await fetchAsset(desc,signal,async()=>{requests++;return validResponse()},auth);assert.equal(requests,1);
 requests=0;const response=await fetchAsset(desc,signal,async(u,i)=>{
  requests++;if(requests===1){assert.equal(u,desc.url);throw new TypeError('Fixture CORS failure')}
  assert.equal(u,'/api/assets/openverse');assert.equal(i?.credentials,'same-origin');assert.equal(i?.redirect,'error');assert.deepEqual(JSON.parse(String(i?.body)),{action:'transfer-preview',expectedAccountId:owner,token});return validResponse();
 },auth);
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes);assert.equal(requests,2);
 for(const r of [new Response(null,{status:403}),new Response(null,{status:429}),new Response('wrong',{headers:{'Content-Type':'audio/mpeg'}}),new Response(bytes,{headers:{'Content-Type':'text/html'}})]){
  requests=0;await assert.rejects(fetchAsset(desc,signal,async()=>{requests++;return r},auth));assert.equal(requests,1);
 }
 const c=new AbortController();requests=0;await assert.rejects(fetchAsset(desc,c.signal,async()=>{requests++;c.abort();throw new TypeError('cancelled')},auth));assert.equal(requests,1);
});
test('warm limiter reserves bounded attempts, cooldown, daily reset',()=>{
 let now=Date.parse('2027-01-02T12:00:00Z');const allow=createPreviewLimiter(()=>now);
 assert.ok(allow(owner));assert.equal(allow(owner),false);
 for(let i=0;i<11;i++){now+=500;assert.ok(allow(owner))}
 now+=500;assert.equal(allow(owner),false);
 for(let i=0;i<24;i++)assert.ok(allow('owner-'+i));assert.equal(allow('new'),false);
 now+=86400000;assert.ok(allow(owner));
});
