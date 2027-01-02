import {createHmac} from 'node:crypto';
import {secret} from './crypto';
import {ConnectorError} from './protocol';
import {json} from './fetch';
import {tokenValue} from './oauth';
import type {CredentialVersion} from './store';

const base='https://www.googleapis.com/drive/v3/files';
const mime='application/vnd.google-apps.folder';
const folderName='Megan';
const markerKey='meganAccountV1';
const fields='id,name,mimeType,trashed,ownedByMe,shared,isAppAuthorized,appProperties,capabilities(canAddChildren)';
type FolderState={id:string;state:'pending'|'ready'};
export type DriveFolderStore={
 read:()=>Promise<CredentialVersion|null>;
 replace:(expected:CredentialVersion,value:unknown)=>Promise<CredentialVersion|null>;
};
export function validDriveId(id:unknown):id is string{return typeof id==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(id)}
// HMAC prevents putting raw Megan account identifiers into Drive metadata.
// appProperties are private to the requesting OAuth app. Drive's credentials
// and owner/capability checks independently restrict the Google-side account.
export function driveFolderMarker(account:string){
 return createHmac('sha256',Buffer.from(secret(),'base64')).update('megan-drive-folder-v1\0').update(account).digest('hex');
}
function scopeState(value:unknown):FolderState|undefined{
 const v=value as {driveFolder?:unknown};
 const folder=v.driveFolder;
 if(folder===undefined)return undefined;
 const f=folder as FolderState;
 if(!f||!validDriveId(f.id)||(f.state!=='pending'&&f.state!=='ready'))throw new ConnectorError(409,'The Megan Drive destination could not be verified. Reconnect Drive Save.');
 return f;
}
function safeFolder(value:unknown,marker:string,expected?:string):string{
 const f=value as any;
 if(!f||!validDriveId(f.id)||(expected&&f.id!==expected)||f.appProperties?.[markerKey]!==marker||f.mimeType!==mime||f.isAppAuthorized!==true||f.ownedByMe!==true)
  throw new ConnectorError(409,'The Megan Drive destination could not be verified. No selected file was uploaded.');
 if(f.trashed!==false||f.name!==folderName||f.shared!==false||f.capabilities?.canAddChildren!==true)
  throw new ConnectorError(409,'The Megan folder was removed, renamed, shared, or no longer allows uploads. Restore a private writable Megan folder before saving again.');
 return f.id;
}
function request(token:string,transport:typeof fetch){
 return (url:URL|string,init:RequestInit={})=>json(url,{...init,headers:{Authorization:'Bearer '+token,Accept:'application/json',...(init.headers||{})}},transport);
}
function getUrl(id:string){
 const u=new URL(base+'/'+id);u.searchParams.set('fields',fields);return u;
}
function queryUrl(marker:string){
 // No arbitrary user text reaches this query. Marker is fixed-width lower-case hex.
 if(!/^[a-f0-9]{64}$/.test(marker))throw new ConnectorError(409,'The Megan Drive destination could not be verified.');
 const u=new URL(base);u.search=new URLSearchParams({q:"mimeType = '"+mime+"' and appProperties has { key='"+markerKey+"' and value='"+marker+"' }",spaces:'drive',corpora:'user',pageSize:'2',fields:'kind,nextPageToken,incompleteSearch,files('+fields+')'}).toString();return u;
}
/** Called only after explicit Save. Reserve a pre-generated ID before issuing
 * a folder create, so concurrent/uncertain creates never generate duplicates
 * for the same grant. A confirmed removed/shared folder fails closed. */
export async function resolveDriveFolder(account:string,token:string,initial:CredentialVersion,store:DriveFolderStore,transport:typeof fetch=fetch){
 if(!tokenValue(initial.value))throw new ConnectorError(409,'Connect Google Drive Save first.');
 const grant=initial.value.refresh,marker=driveFolderMarker(account),call=request(token,transport);
 let snapshot:CredentialVersion|null=initial;
 for(let attempt=0;attempt<4;attempt++){
  // Compare the original grant after a racing account change/reconnection,
  // not only the app account ID; never send to a replacement credential.
  if(!snapshot||!tokenValue(snapshot.value)||snapshot.value.refresh!==grant)throw new ConnectorError(409,'Google Drive Save connection changed. Reopen the export.');
  const value=snapshot.value;
  let folder=scopeState(value);
  if(!folder){
   const body=await call(queryUrl(marker));
   const files=body?.files??[];
   if(body?.kind!=='drive#fileList'||!Array.isArray(files)||body.incompleteSearch===true||body.nextPageToken||files.length>1)
    throw new ConnectorError(409,'Megan’s Drive folder is ambiguous or could not be verified. No selected file was uploaded.');
   if(files.length===1)folder={id:safeFolder(files[0],marker),state:'ready'};
   else{
    const generated=await call(base+'/generateIds?count=1&space=drive&type=files&fields=ids');
    if(!Array.isArray(generated?.ids)||generated.ids.length!==1||!validDriveId(generated.ids[0]))throw new ConnectorError(502,'Google Drive could not reserve a folder. Try again.');
    folder={id:generated.ids[0],state:'pending'};
   }
   // Save reservation before first write. Losing a CAS race must reread and
   // use the winner's reserved ID; never attempt creation with a losing ID.
   const next=await store.replace(snapshot,{...value,driveFolder:folder});
   if(!next){snapshot=await store.read();continue}
   snapshot=next;
  }
  let existing:unknown;
  try{existing=await call(getUrl(folder.id));}
  catch(e){
   if(!(e instanceof ConnectorError)||e.providerStatus!==404)throw e;
   if(folder.state==='ready')throw new ConnectorError(409,'Your Megan folder is missing or inaccessible. Restore it in Drive or reconnect Drive Save after checking it. No selected file was uploaded.');
   // The reserved ID is safe to use repeatedly even if Google accepted a
   // prior request whose response was lost. A 409 means no duplicate created.
   const u=new URL(base);u.search=new URLSearchParams({fields,ignoreDefaultVisibility:'true'}).toString();
   try{existing=await call(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:folder.id,name:folderName,mimeType:mime,parents:['root'],appProperties:{[markerKey]:marker}})});}
   catch(e){
    if(e instanceof ConnectorError&&e.providerStatus===409)existing=await call(getUrl(folder.id));
    else if(e instanceof ConnectorError&&e.rejectedByProvider)throw e;
    else throw new ConnectorError(503,'Megan’s folder creation could not be confirmed. No selected file was uploaded. The same reserved folder will be checked on your next explicit save.');
   }
  }
  const id=safeFolder(existing,marker,folder.id);
  if(folder.state==='pending'){
   const next=await store.replace(snapshot,{...value,driveFolder:{id,state:'ready'}});
   if(!next){snapshot=await store.read();continue}
   snapshot=next;
  }
  // Check grant/row version once more after the provider call. If another
  // request completed an identical reservation, it is fine to re-read it.
  const current=await store.read();
  if(current?.version!==snapshot.version){snapshot=current;continue}
  return id;
 }
 throw new ConnectorError(409,'Drive Save changed while preparing the Megan folder. Reopen the export.');
}
