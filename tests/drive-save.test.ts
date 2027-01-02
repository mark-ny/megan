import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDriveFile,driveSaveHandler,testDriveSaveAccess,readDriveBytes,validateDriveName,MAX_DRIVE_IMAGE_BYTES,MAX_DRIVE_TEXT_BYTES} from '../src/lib/connectors/drive-save';
import {scopes} from '../src/lib/connectors/protocol';
import {startGoogle,checkState,exchange,accessToken} from '../src/lib/connectors/oauth';
import {seal,unseal} from '../src/lib/connectors/crypto';

const owner='account-a';
const key=Buffer.alloc(32,8).toString('base64');
Object.assign(process.env,{
 MEGAN_KEY_ENCRYPTION_KEY:key,
 MEGAN_PUBLIC_ORIGIN:'https://megan.example',
 MEGAN_GOOGLE_CONNECTOR_CLIENT_ID:'fake-client',
 MEGAN_GOOGLE_CONNECTOR_CLIENT_SECRET:'fake-client-secret',
});
const cred={access:'fake-access',refresh:'fake-refresh',expires:Date.now()+3600000};
const version={value:cred,version:'fixture-version'};
const parent='fixture-parent';
const resolveFolder=async()=>parent;
const media='image/png';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQI12P4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
function request(options:Record<string,string|undefined>={},body:BodyInit='hello'){
 const headers=new Headers({'origin':'https://megan.example','content-type':'text/markdown','x-megan-account':owner,'x-megan-drive-save':'approved','x-megan-filename':'Megan-answer.md'});
 for(const [k,v] of Object.entries(options)){if(v===undefined)headers.delete(k);else headers.set(k,v)}
 return new Request('https://megan.example/api/connectors/drive-save',{method:'POST',headers,body});
}
test('Drive save uses separate exact scope and encrypted credential; metadata read does not widen',async()=>{
 assert.equal(scopes['google-drive'],'https://www.googleapis.com/auth/drive.metadata.readonly');
 assert.equal(scopes['google-drive-save'],'https://www.googleapis.com/auth/drive.file');
 const o=startGoogle(owner,'google-drive-save'),u=new URL(o.url);
 assert.equal(u.searchParams.get('scope'),scopes['google-drive-save']);assert.equal(u.searchParams.get('include_granted_scopes'),'false');
 const state=checkState(o.cookie,owner,u.searchParams.get('state')!);
 assert.equal(state.connector,'google-drive-save');
 await assert.rejects(exchange('code',state,async()=>Response.json({scope:scopes['google-drive'],token_type:'Bearer',access_token:'token',refresh_token:'rt',expires_in:3600})));
 await assert.rejects(exchange('code',state,async()=>Response.json({scope:scopes['google-drive-save']+' '+scopes['google-drive'],token_type:'Bearer',access_token:'token',refresh_token:'rt',expires_in:3600})));
 const token=await exchange('code',state,async()=>Response.json({scope:scopes['google-drive-save'],token_type:'Bearer',access_token:'token',refresh_token:'rt',expires_in:3600}));
 assert.equal(token.access,'token');
 await assert.rejects(accessToken({...token,expires:0},'google-drive-save',async()=>Response.json({scope:scopes['google-drive'],access_token:'token'})));
 const sealed=seal(cred,owner,'google-drive-save',key);
 assert.deepEqual(unseal(sealed,owner,'google-drive-save',key),cred);
 assert.throws(()=>unseal(sealed,owner,'google-drive',key));assert.throws(()=>unseal(sealed,'account-b','google-drive-save',key));
});
test('Drive save multipart posts exact selected text/binary to fixed provider, no permissions or folder changes',async()=>{
 for (const [name,mime,bytes] of [['Megan-answer.md','text/markdown',Buffer.from('hello — α\n')],['megan-image.png','image/png',png]] as const){
  let calls=0;
  const receipt=await createDriveFile('fixture-token',name,mime,bytes,parent,(async(url,init)=>{
   calls++;const u=new URL(String(url));assert.equal(u.origin,'https://www.googleapis.com');assert.equal(u.pathname,'/upload/drive/v3/files');
   assert.equal(u.searchParams.get('uploadType'),'multipart');assert.equal(u.searchParams.get('ignoreDefaultVisibility'),'true');
   assert.equal(init?.method,'POST');assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');
   const headers=new Headers(init?.headers);assert.equal(headers.get('Authorization'),'Bearer fixture-token');
   const boundary=headers.get('content-type')!.split('boundary=')[1];assert.ok(boundary);
   const body=Buffer.from(await (init?.body as Blob).arrayBuffer());
   const start=Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name,mimeType:mime,parents:[parent]})}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`);
   const end=Buffer.from(`\r\n--${boundary}--\r\n`);
   assert.deepEqual(body,Buffer.concat([start,bytes,end]));
   return Response.json({id:'safe-id',name,mimeType:mime,parents:[parent],secret:'not exposed'});
  }) as typeof fetch);
  assert.equal(calls,1);assert.deepEqual(receipt,{id:'safe-id',name,mimeType:mime,url:'https://drive.google.com/open?id=safe-id'});
 }
 await assert.rejects(createDriveFile('token','file.txt','text/plain',Buffer.from('hello'),parent,async()=>Response.json({id:'../../evil',name:'file.txt',mimeType:'text/plain'})));
});
test('strict file validation: simple names, explicit format, bounded exact bytes/UTF-8, image magic',async()=>{
 for(const x of ['../escape.md','a%2Fb.md','a%0D%0AInjected.md','a.exe','..md','name.md ','name..md'])assert.throws(()=>validateDriveName(x,'text/markdown'));
 assert.equal(validateDriveName(encodeURIComponent('Résumé final.md'),'text/markdown'),'Résumé final.md');
 assert.deepEqual(await readDriveBytes(request({'content-type':media},new Blob([new Uint8Array(png)])),media),png);
 await assert.rejects(readDriveBytes(request({'content-type':media},'https://evil.example/image.png'),media));
 await assert.rejects(readDriveBytes(request({},new Uint8Array([255,254,0])),'text/markdown'));
 await assert.rejects(readDriveBytes(request({'content-type':'application/json'},'not-json'),'application/json'));
 await assert.rejects(readDriveBytes(request({'content-length':String(MAX_DRIVE_TEXT_BYTES+1)}),'text/plain'));
 await assert.rejects(readDriveBytes(request({},'a'.repeat(MAX_DRIVE_TEXT_BYTES+1)),'text/plain'));
 await assert.rejects(readDriveBytes(request({'content-length':String(MAX_DRIVE_IMAGE_BYTES+1)}),media));
 await assert.rejects(readDriveBytes(request({'content-type':media},new Uint8Array(MAX_DRIVE_IMAGE_BYTES+1)),media));
});
test('handler fails closed on cross-origin, account changes, missing approval, no connector, invalid input; scoped explicit save only',async()=>{
 const reads:string[]=[],creates:any[]=[];let account:{id:string}|null={id:owner},connected=true;
 const handler=driveSaveHandler({
  currentAccount:async()=>account,readCredential:async(id)=>{reads.push(id);return connected&&id===owner?version:null;},
  resolveFolder,getAccess:async(token)=>{assert.deepEqual(token,cred);return 'fixture-token';},
  createFile:async(token,name,mime,bytes)=>{creates.push({token,name,mime,text:Buffer.from(bytes).toString('utf8')});return {id:'file-id',name,mimeType:mime,url:'https://drive.google.com/open?id=file-id'}},
 });
 for(const [options,status] of [[{origin:'https://evil.example'},403],[{origin:undefined},403],[{'sec-fetch-site':'cross-site'},403],[{'x-megan-account':'other'},401],[{'x-megan-drive-save':undefined},403],[{'content-type':'application/javascript'},415],[{'x-megan-filename':'..%2Fprivate.md'},400]] as const){
  assert.equal((await handler(request(options))).status,status);
 }
 assert.equal(reads.length,0);
 account=null;assert.equal((await handler(request())).status,401);account={id:owner};
 connected=false;assert.equal((await handler(request())).status,409);
 assert.equal(creates.length,0);connected=true;
 const r=await handler(request({},'exact selected work'));
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(creates,[{token:'fixture-token',name:'Megan-answer.md',mime:'text/markdown',text:'exact selected work'}]);
 assert.equal(reads.every(id=>id===owner),true);
 assert.doesNotMatch(await r.text(),/fixture-token|fake-access|fake-refresh/);
 // A different signed-in account cannot upload using a stale owner view.
 account={id:'account-b'};assert.equal((await handler(request())).status,401);
 assert.equal(creates.length,1);
});
test('no OAuth config, absent Drive permission, and provider error cannot claim save',async()=>{
 let called=0;const handler=driveSaveHandler({currentAccount:async()=>({id:owner}),readCredential:async()=>{called++;return version},resolveFolder,getAccess:async()=>cred.access,createFile:async()=>{throw Error('secret provider response')}});
 const orig=process.env.MEGAN_GOOGLE_CONNECTOR_CLIENT_SECRET;
 delete process.env.MEGAN_GOOGLE_CONNECTOR_CLIENT_SECRET;
 try{assert.equal((await handler(request())).status,503);assert.equal(called,0)}finally{process.env.MEGAN_GOOGLE_CONNECTOR_CLIENT_SECRET=orig}
 const r=await handler(request());assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/secret provider response/);
});
test('Drive scope migration only extends constraint and read tools exclude the write credential',()=>{
 const migration=readFileSync('migrations/016_account_drive_save.sql','utf8');
 assert.match(migration,/CHECK\(connector IN \('google-drive','google-drive-save','gmail','google-calendar','github'\)\)/);
 assert.doesNotMatch(migration,/DROP TABLE|DISABLE ROW LEVEL SECURITY|GRANT /i);
 const route=readFileSync('src/app/api/connectors/route.ts','utf8');
 assert.match(route,/connected:connections.filter\(c=>c!=='google-drive-save'\)/);
 assert.match(route,/if\(b.connector==='google-drive-save'\)throw/);
});

test('Drive provider reasons classify only bounded known Google codes and preserve rejection certainty',async()=>{
 const cases=[
  ['SERVICE_DISABLED','Google Drive API is disabled',403],
  ['accessNotConfigured','Google Drive API is disabled',403],
  ['ACCESS_TOKEN_SCOPE_INSUFFICIENT','Google Drive permission is insufficient',403],
  ['insufficientPermissions','Google Drive permission is insufficient',403],
  ['storageQuotaExceeded','Google Drive storage or file creation limit reached',403],
  ['domainPolicy','Your Google Workspace policy blocks',403],
  ['rateLimitExceeded','Google Drive API quota reached',429],
  ['unknown-secret-reason','Connector access denied',403],
 ] as const;
 for(const [reason,message,status] of cases){
  for(const modern of [true,false]){
   let calls=0;
   const handler=driveSaveHandler({currentAccount:async()=>({id:owner}),readCredential:async()=>version,resolveFolder,getAccess:async()=>cred.access,createFile:(t,n,m,b,p)=>createDriveFile(t,n,m,b,p,async()=>{
    calls++;return Response.json({error:{message:'PROVIDER_SECRET',...(modern?{details:[{'@type':'type.googleapis.com/google.rpc.ErrorInfo',reason,metadata:{consumer:'PRIVATE_PROJECT'}}]}:{errors:[{reason,message:'PRIVATE_VALUE'}]})}},{status:403});
   })});
   const r=await handler(request());assert.equal(r.status,status);
   const out=await r.json();assert.ok(out.error.startsWith(message));assert.equal(out.outcome,'rejected');assert.equal(calls,1);
   assert.doesNotMatch(JSON.stringify(out),/PROVIDER_SECRET|PRIVATE_PROJECT|PRIVATE_VALUE|unknown-secret-reason/);
  }
 }
 for(const response of [
  ()=>Response.json({error:{errors:[{reason:'accessNotConfigured'}],message:'x'.repeat(20_000)}},{status:403}),
  ()=>new Response('PRIVATE_TOKEN',{status:403}),
  ()=>Response.json({error:{errors:[{reason:'accessNotConfigured'}]}},{status:503}),
  ()=>Response.json({id:'missing-file-receipt'},{status:200}),
  ()=>{throw Error('network secret')}
 ]){
  const handler=driveSaveHandler({currentAccount:async()=>({id:owner}),readCredential:async()=>version,resolveFolder,getAccess:async()=>cred.access,createFile:(t,n,m,b,p)=>createDriveFile(t,n,m,b,p,async()=>response())});
  const out=await (await handler(request())).json();assert.doesNotMatch(JSON.stringify(out),/PRIVATE_TOKEN|network secret|accessNotConfigured|x{20}/);
  assert.ok(out.outcome==='unknown'||out.error==='Connector access denied. Reconnect or verify permissions.');
 }
});
test('refresh failure is definite before upload; test Save only uses a bounded metadata GET',async()=>{
 let creates=0;
 const handler=driveSaveHandler({currentAccount:async()=>({id:owner}),readCredential:async()=>version,resolveFolder,getAccess:async()=>accessToken({...cred,expires:0},'google-drive-save',async()=>Response.json({error:'invalid_grant',error_description:'PRIVATE_TOKEN'},{status:400})),createFile:async()=>{creates++;throw Error()}});
 const r=await handler(request());assert.equal(r.status,403);const out=await r.json();assert.equal(out.outcome,'rejected');assert.match(out.error,/expired or was revoked/);assert.doesNotMatch(JSON.stringify(out),/PRIVATE_TOKEN/);assert.equal(creates,0);
 let gets=0;
 const read=await testDriveSaveAccess('fixture-token',async(u,i)=>{gets++;const url=new URL(String(u));assert.equal(url.origin,'https://www.googleapis.com');assert.equal(url.pathname,'/drive/v3/files');assert.equal(url.searchParams.get('pageSize'),'1');assert.equal(url.searchParams.get('fields'),'kind');assert.equal(i?.method,'GET');assert.equal(i?.body,undefined);return Response.json({kind:'drive#fileList',nextPageToken:'private-page',files:[{name:'PRIVATE_FILE'}]})});
 assert.deepEqual(read,{tested:true});assert.equal(gets,1);
});
