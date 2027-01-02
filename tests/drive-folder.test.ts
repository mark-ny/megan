import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {driveFolderMarker,resolveDriveFolder,type DriveFolderStore} from '../src/lib/connectors/drive-folder';
import {createDriveFile,driveSaveHandler,testDriveSaveAccess} from '../src/lib/connectors/drive-save';
import {type CredentialVersion} from '../src/lib/connectors/store';
import {ConnectorError} from '../src/lib/connectors/protocol';
const account="owner-'\\opaque";
const cred={access:'private-access',refresh:'private-refresh',expires:Date.now()+3600000};
Object.assign(process.env,{MEGAN_KEY_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64'),MEGAN_PUBLIC_ORIGIN:'https://megan.example',MEGAN_GOOGLE_CONNECTOR_CLIENT_ID:'fixture',MEGAN_GOOGLE_CONNECTOR_CLIENT_SECRET:'fixture'});
function vault(value:unknown=cred){
 let revision=0,snapshot:CredentialVersion|null={value,version:'version-0'};
 const store:DriveFolderStore={read:async()=>snapshot,replace:async(expected,next)=>{
  if(snapshot?.version!==expected.version)return null;
  snapshot={value:next,version:'version-'+(++revision)};return snapshot;
 }};
 return {store,current:()=>snapshot,change:(next:unknown)=>{snapshot={value:next,version:'version-'+(++revision)}}};
}
function provider(){
 const files=new Map<string,any>(),calls:{method:string;path:string;query:string;data?:any}[]=[];
 const mode={loseCreate:false,denyUpload:false,denyFolder:false,delayList:false,hideFolderRead:false};
 let ids=0;
 const result=(id:string,marker:string,extra={}):any=>({id,name:'Megan',mimeType:'application/vnd.google-apps.folder',trashed:false,ownedByMe:true,shared:false,isAppAuthorized:true,appProperties:{meganAccountV1:marker},capabilities:{canAddChildren:true},...extra});
 const transport:typeof fetch=async(input,init)=>{
  const url=new URL(String(input)),method=init?.method||'GET',path=url.pathname;
  assert.equal(url.origin,'https://www.googleapis.com');assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer private-access');
  assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');
  const call:{method:string;path:string;query:string;data?:any}={method,path,query:url.search};calls.push(call);
  if(path==='/drive/v3/files/generateIds'){
   assert.equal(method,'GET');assert.equal(url.searchParams.get('count'),'1');return Response.json({ids:['reserved-'+(++ids)]});
  }
  if(path==='/drive/v3/files'&&method==='GET'){
   if(url.searchParams.get('fields')==='kind')return Response.json({kind:'drive#fileList'});
   const query=url.searchParams.get('q')!;const match=query.match(/value='([a-f0-9]{64})'/)!;
   assert.ok(match);assert.doesNotMatch(query,/owner|opaque|private-access|private-refresh/);assert.equal(url.searchParams.get('pageSize'),'2');
   if(mode.delayList)await new Promise(r=>setTimeout(r,15));
   return Response.json({kind:'drive#fileList',files:[...files.values()].filter(x=>x.appProperties?.meganAccountV1===match[1])});
  }
  if(path==='/drive/v3/files'&&method==='POST'){
   const meta=JSON.parse(String(init?.body));call.data=meta;
   assert.deepEqual(meta.parents,['root']);assert.equal(meta.name,'Megan');assert.equal(url.searchParams.get('ignoreDefaultVisibility'),'true');
   if(mode.denyFolder)return Response.json({error:{errors:[{reason:'accessNotConfigured'}],message:'PRIVATE_PROVIDER_DETAILS'}},{status:403});
   if(files.has(meta.id))return Response.json({error:{message:'PRIVATE_CONFLICT'}},{status:409});
   const f=result(meta.id,meta.appProperties.meganAccountV1);files.set(meta.id,f);
   if(mode.loseCreate){mode.loseCreate=false;throw Error('PRIVATE_NETWORK_ERROR')}
   return Response.json(f);
  }
  if(path.startsWith('/drive/v3/files/')){
   const id=path.slice('/drive/v3/files/'.length);assert.equal(method,'GET');
   if(mode.hideFolderRead){mode.hideFolderRead=false;return Response.json({error:{message:'not yet visible'}},{status:404})}
   const f=files.get(id);return f?Response.json(f):Response.json({error:{message:'PRIVATE_MISSING'}},{status:404});
  }
  if(path==='/upload/drive/v3/files'){
   const text=await (init?.body as Blob).text();const meta=JSON.parse(text.split('\r\n\r\n')[1].split('\r\n--')[0]);call.data=meta;
   assert.equal(method,'POST');assert.equal(meta.parents.length,1);assert.ok(files.has(meta.parents[0]));assert.ok(!meta.appProperties);
   if(mode.denyUpload)return Response.json({error:{errors:[{reason:'storageQuotaExceeded'}]}},{status:403});
   return Response.json({id:'selected-file',name:meta.name,mimeType:meta.mimeType,parents:meta.parents});
  }
  throw Error('unexpected endpoint '+path);
 };
 return {files,calls,mode,result,transport};
}
function request(options:Record<string,string>={}){
 return new Request('https://megan.example/api/connectors/drive-save',{method:'POST',headers:{origin:'https://megan.example','content-type':'text/plain','x-megan-account':account,'x-megan-drive-save':'approved','x-megan-filename':'fixture.txt',...options},body:'exact selected file'});
}
function handler(v:ReturnType<typeof vault>,p:ReturnType<typeof provider>){
 return driveSaveHandler({currentAccount:async()=>({id:account}),readCredential:async(id)=>{assert.equal(id,account);return v.store.read()},getAccess:async(c)=>{assert.equal(c.refresh,cred.refresh);return c.access},resolveFolder:(id,token,snapshot)=>resolveDriveFolder(id,token,snapshot,v.store,p.transport),createFile:(t,n,m,b,id)=>createDriveFile(t,n,m,b,id,p.transport)});
}
test('first approved save creates dedicated folder then selected file; next save uses same parent; independent same-name folder untouched',async()=>{
 const v=vault(),p=provider();
 p.files.set('unrelated',{...p.result('unrelated',driveFolderMarker('different account')),name:'Megan'});
 const run=handler(v,p);
 assert.equal((await run(request({'x-megan-drive-save':'not-approved'}))).status,403);assert.equal(p.calls.length,0);
 assert.equal((await run(request({'x-megan-account':'another'}))).status,401);assert.equal(p.calls.length,0);
 for(let i=0;i<2;i++){const res=await run(request());assert.equal(res.status,200);assert.doesNotMatch(await res.text(),/reserved-|private-access|private-refresh|version-/)}
 assert.equal(p.calls.filter(c=>c.path==='/drive/v3/files'&&c.method==='POST').length,1);
 assert.ok(p.calls.filter(c=>c.path==='/upload/drive/v3/files').every(c=>c.data.parents[0]==='reserved-1'));
 assert.equal(p.files.size,2);assert.equal((v.current()?.value as any).driveFolder.state,'ready');
});
test('a same Google account reconnect discovers only the matching private marker and reuses folder; distinct account cannot match',async()=>{
 const v=vault(),p=provider();
 const marker=driveFolderMarker(account);
 assert.notEqual(marker,driveFolderMarker('other'));
 assert.match(marker,/^[a-f0-9]{64}$/);
 p.files.set('old-folder',p.result('old-folder',marker));
 const r=await handler(v,p)(request());assert.equal(r.status,200);assert.equal((v.current()?.value as any).driveFolder.id,'old-folder');
 assert.equal(p.calls.filter(c=>c.method==='POST'&&c.path==='/drive/v3/files').length,0);
 assert.equal(p.calls.filter(c=>c.path.includes('generateIds')).length,0);
});
test('uncertain folder creation preserves reservation; explicit retry checks same ID and does not duplicate',async()=>{
 const v=vault(),p=provider();p.mode.loseCreate=true;
 const run=handler(v,p);const first=await run(request());assert.equal(first.status,503);const body=await first.json();
 assert.equal(body.outcome,'rejected');assert.equal(body.folderReady,false);assert.match(body.error,/same reserved folder/);assert.doesNotMatch(JSON.stringify(body),/private|reserved-1/i);
 assert.equal(p.calls.filter(c=>c.path==='/upload/drive/v3/files').length,0);
 assert.equal((v.current()?.value as any).driveFolder.state,'pending');
 // Simulate initial read 404 despite successful earlier create; retry same
 // reserved ID produces Google 409, then re-read validates the one folder.
 p.mode.hideFolderRead=true;
 assert.equal((await run(request())).status,200);assert.equal(p.files.size,1);
 assert.equal(p.calls.filter(c=>c.path.includes('generateIds')).length,1);
 assert.ok(p.calls.filter(c=>c.path==='/drive/v3/files'&&c.method==='POST').every(c=>c.data.id==='reserved-1'));
});
test('concurrent explicit saves use the single CAS winner reservation; both use same verified parent',async()=>{
 const v=vault(),p=provider();p.mode.delayList=true;
 const run=handler(v,p);const [a,b]=await Promise.all([run(request()),run(request())]);
 assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(p.files.size,1);
 const uploads=p.calls.filter(c=>c.path==='/upload/drive/v3/files');assert.equal(uploads.length,2);
 assert.equal(uploads[0].data.parents[0],uploads[1].data.parents[0]);
});
test('permission denied, ambiguous/trashed/shared/foreign/missing destination block upload, never make another folder',async()=>{
 for(const issue of ['multiple','trashed','shared','foreign','renamed','blocked','missing'] as const){
  const marker=driveFolderMarker(account),p=provider();
  const v=vault(issue==='missing'||issue==='foreign'?{...cred,driveFolder:{id:'old',state:'ready'}}:cred);
  if(issue!=='missing')p.files.set('old',p.result('old',issue==='foreign'?driveFolderMarker('other'):marker,{
   ...(issue==='trashed'?{trashed:true}:issue==='shared'?{shared:true}:issue==='renamed'?{name:'Other'}:issue==='blocked'?{capabilities:{canAddChildren:false}}:{})
  }));
  if(issue==='multiple')p.files.set('another',p.result('another',marker));
  const res=await handler(v,p)(request());assert.equal(res.status,409,issue);assert.equal((await res.json()).outcome,'rejected');
  assert.equal(p.calls.filter(c=>c.method==='POST').length,0,issue);
 }
 const p=provider(),v=vault();p.mode.denyFolder=true;
 const r=await handler(v,p)(request());assert.equal(r.status,403);const out=await r.json();assert.match(out.error,/API is disabled/);assert.equal(out.outcome,'rejected');assert.equal(out.folderReady,false);assert.doesNotMatch(JSON.stringify(out),/PRIVATE_PROVIDER_DETAILS/);
 assert.equal(p.calls.filter(c=>c.path==='/upload/drive/v3/files').length,0);
 p.mode.denyFolder=false;p.mode.denyUpload=true;
 const uploadDenied=await handler(v,p)(request());assert.equal(uploadDenied.status,403);
 const refusal=await uploadDenied.json();assert.equal(refusal.folderReady,true);assert.equal(refusal.outcome,'rejected');assert.match(refusal.error,/storage or file creation limit/);
 assert.equal(p.files.size,1);
});
test('racing grant replacement fails closed; Test connection makes only a no-upload GET',async()=>{
 const v=vault(),p=provider();
 const initial=(await v.store.read())!;
 v.change({...cred,refresh:'new-grant'});
 const grantStore:DriveFolderStore={read:v.store.read,replace:async()=>null};
 await assert.rejects(resolveDriveFolder(account,cred.access,initial,grantStore,p.transport),/connection changed/);
 assert.equal(p.calls.filter(c=>c.method==='POST').length,0);
 const read=await testDriveSaveAccess(cred.access,p.transport);assert.deepEqual(read,{tested:true});assert.equal(p.calls.at(-1)?.query,'?pageSize=1&fields=kind');
 const source=readFileSync('src/lib/connectors/store.ts','utf8');
 assert.match(source,/account_id=\${account}::uuid AND connector='google-drive-save' AND ciphertext=\${expected.version}/);
 const route=readFileSync('src/app/api/connectors/drive-save/route.ts','utf8');assert.match(route,/resolveFolder:.*resolveDriveFolder/);
});
