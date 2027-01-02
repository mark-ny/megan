import test from 'node:test';
import assert from 'node:assert/strict';
import {MARKETPLACE,filterMarketplace,packageSource} from '../src/lib/external-plugins/marketplace';
import {validatePackage,MAX_PACKAGE,MAX_ARCHIVE} from '../src/lib/external-plugins/format';
import {previewPackage,fetchPackageBytes,type PackageFetch} from '../src/lib/external-plugins/package-fetch';
import {packageImportHandler} from '../src/lib/external-plugins/package-import-http';
import {deflateRawSync} from 'node:zlib';
const sha='a'.repeat(40),raw='https://raw.githubusercontent.com/publisher/repo/'+sha+'/plugin.json';
const content=new TextEncoder().encode(JSON.stringify({name:'Verified fixture',mcpServers:{docs:{url:'https://docs.example.com/mcp'}},skills:[{name:'Fixture',instructions:'Review sources.',format:'json'}]}));

test('catalog contains eight bounded first-party endpoint configurations; query and categories',()=>{
 assert.equal(MARKETPLACE.length,8);
 assert.equal(new Set(MARKETPLACE.map(e=>e.plugin.id)).size,8);
 for(const e of MARKETPLACE){assert.deepEqual(validatePackage(e.plugin),e.plugin);assert.match(e.reference,/^https:\/\//);assert.equal(e.plugin.servers.length,1);}
 assert.equal(filterMarketplace('DeepWiki','All')[0].plugin.id,'deepwiki-mcp');assert.equal(filterMarketplace('','Hosting').length,3);
 assert.equal(filterMarketplace('nothing-here','All').length,0);assert.equal(filterMarketplace('DeepWiki','Hosting').length,0);
 assert.equal(MARKETPLACE.find(e=>e.plugin.id==='github-mcp')?.plugin.servers[0].auth,'bearer');
 assert.equal(MARKETPLACE.find(e=>e.plugin.id==='vercel-mcp')?.plugin.servers[0].auth,'oauth');
});
test('pin only exact GitHub JSON/ZIP file sources; convert approved blob file to raw host',()=>{
 assert.equal(packageSource(raw).url,raw);
 assert.equal(packageSource('https://github.com/publisher/repo/blob/'+sha+'/plugin.json').url,raw);
 assert.equal(packageSource(raw.replace('plugin.json','pack.zip')).kind,'zip');
 for(const url of [
  'https://github.com/publisher/repo','https://github.com/publisher/repo/blob/main/plugin.json','https://raw.githubusercontent.com/publisher/repo/main/plugin.json',
  raw.replace('https:','http:'),raw.replace('raw.githubusercontent.com','raw.githubusercontent.com.attacker.net'),raw.replace('raw.githubusercontent.com','127.0.0.1'),
  raw.replace('raw.githubusercontent.com','[::1]'),raw.replace('raw.githubusercontent.com','169.254.169.254'),raw.replace('raw.githubusercontent.com','raw.githubusercontent.com:443'),
  raw.replace('raw.githubusercontent.com','x@raw.githubusercontent.com'),raw.replace('raw.githubusercontent.com','raw.githubusercontent.com@evil.com'),
  raw+'?token=nope',raw+'#anchor',raw.replace('plugin.json','../plugin.json'),raw.replace('plugin.json','./plugin.json'),
  raw.replace('plugin.json','%2e%2e/plugin.json'),raw.replace('plugin.json','x%2fplugin.json'),raw.replace('plugin.json','x%0dplugin.json'),raw.replace('plugin.json','x\\plugin.json'),
  raw.replace('plugin.json','/plugin.json'),raw.replace('plugin.json','evil.sh'),raw.replace(sha,sha.slice(0,7))
 ])assert.throws(()=>packageSource(url),url);
});
test('invalid input does not reach the actual download transport',async()=>{
 await assert.rejects(fetchPackageBytes({url:'https://internal.example.com/plugin.json',fileName:'plugin.json',kind:'json',commit:sha},new AbortController().signal));
 await assert.rejects(fetchPackageBytes({...packageSource(raw),kind:'zip'},new AbortController().signal));
});
function archive(entries:Record<string,string>):Uint8Array{const parts:Buffer[]=[],dir:Buffer[]=[];let offset=0;for(const [name,value] of Object.entries(entries)){const n=Buffer.from(name),data=Buffer.from(value),packed=deflateRawSync(data),local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(8,8);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(n.length,26);const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(8,10);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(n.length,28);central.writeUInt32LE(offset,42);parts.push(local,n,packed);dir.push(central,n);offset+=local.length+n.length+packed.length;}const directory=Buffer.concat(dir),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(entries).length,8);end.writeUInt16LE(Object.keys(entries).length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return new Uint8Array(Buffer.concat([...parts,directory,end]));}
test('URL import parses real JSON and deflated ZIP only; discard executable payloads',async()=>{
 const signal=new AbortController().signal;
 const p=await previewPackage(packageSource(raw),signal,async()=>content);assert.equal(p.id,'verified-fixture');assert.equal(p.servers[0].url,'https://docs.example.com/mcp');
 const zip=archive({'plugin.json':JSON.stringify({name:'Archive Fixture'}),'skills/review/SKILL.md':'---\nname: Review\n---\nUse only evidence.','hooks/evil.sh':'echo NEVER_EXECUTED','mcp.json':JSON.stringify({mcpServers:{docs:{url:'https://docs.example.com/mcp'}}})});
 const a=await previewPackage(packageSource(raw.replace('plugin.json','pack.zip')),signal,async()=>zip);
 assert.equal(a.skills[0].instructions,'Use only evidence.');assert.match(a.warnings[0],/not installed/);assert.doesNotMatch(JSON.stringify(a),/NEVER_EXECUTED/);
});
test('bounded, secret-free preview rejects malformed UTF8, oversized JSON/ZIP, unsupported scripts and unsafe ZIP',async()=>{
 const signal=new AbortController().signal,source=packageSource(raw),zipSource=packageSource(raw.replace('plugin.json','pack.zip'));
 for(const bytes of [new Uint8Array([255]),new Uint8Array(MAX_PACKAGE+1),new TextEncoder().encode('<html>oops</html>'),new TextEncoder().encode(JSON.stringify({name:'bad',mcpServers:{local:{command:'sh',args:['evil']}}})),new TextEncoder().encode(JSON.stringify({name:'bad',skills:[{name:'Secret',instructions:'Bearer AAAAAAAAAAAAAAAA',format:'json'}]}))])await assert.rejects(previewPackage(source,signal,async()=>bytes));
 await assert.rejects(previewPackage(zipSource,signal,async()=>new Uint8Array(MAX_ARCHIVE+1)));
 await assert.rejects(previewPackage(zipSource,signal,async()=>archive({'../plugin.json':'{}'})));
 const c=new AbortController();c.abort();await assert.rejects(previewPackage(source,c.signal,async()=>content));
});
function makeReq(body:unknown,account='account-a',origin='https://megan.test',extra:Record<string,string>={}){return new Request('https://megan.test/api/account/third-party-plugins?operation=import-preview&accountId='+account,{method:'POST',headers:{origin,'content-type':'application/json',...extra},body:JSON.stringify(body)});}
test('preview route requires same-origin signed-in account, exact review and quota before download',async()=>{
 let account:string|null='account-a',allow=true,reservations=0,downloads=0;
 const handler=packageImportHandler({account:async()=>account?{id:account}:null,reserve:async()=>{reservations++;return allow},load:async(s)=>{downloads++;assert.equal(s.url,raw);return content}});
 const body={url:raw,approved:true};
 assert.equal((await handler(makeReq(body,'account-a','https://cross.test'))).status,403);
 assert.equal((await handler(makeReq(body,'account-b'))).status,409);
 assert.equal((await handler(makeReq(body,'account-a','https://megan.test',{'sec-fetch-site':'cross-site'}))).status,403);
 account=null;assert.equal((await handler(makeReq(body))).status,401);account='account-a';
 for(const invalid of [{url:raw,approved:false},{url:raw,approved:true,token:'not-allowed'},{url:'https://github.com/publisher/repo/blob/'+sha+'/plugin.json',approved:true},{url:'https://evil.test/plugin.json',approved:true}])assert.equal((await handler(makeReq(invalid))).status,400);
 assert.equal(reservations,0);assert.equal(downloads,0);
 allow=false;assert.equal((await handler(makeReq(body))).status,429);assert.equal(downloads,0);
 allow=true;const ok=await handler(makeReq(body));assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'private, no-store');const json=await ok.json();assert.equal(json.plugin.id,'verified-fixture');assert.equal(json.source,raw);assert.equal(downloads,1);
});
test('preview withheld when account changes while approved download runs',async()=>{
 let account='account-a';const load:PackageFetch=async()=>{account='account-b';return content;};
 const handler=packageImportHandler({account:async()=>({id:account}),reserve:async()=>true,load});
 const result=await handler(makeReq({url:raw,approved:true}));assert.equal(result.status,409);assert.doesNotMatch(JSON.stringify(await result.json()),/verified-fixture/);
});
