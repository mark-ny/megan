/** Opt-in, browser-only account-scoped asset storage. No provider calls or uploads. */
import {assetFilename,MAX_MEDIA_BYTES,sourceBoundMedia,validMagic,type MediaDescriptor} from './client-media';
import type {AssetResult,AssetKind,AssetLicense} from './search';

export const MAX_SAVED_ASSETS=60, MAX_SAVED_ASSET_BYTES=150*1024*1024;
const DB='megan-private-assets-local-v1', META='metadata', BYTES='media';
export const SAVED_ASSETS_CHANGED='megan:saved-assets-changed';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const FORMATS:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','audio/mpeg':'mp3','audio/ogg':'ogg','audio/wav':'wav'};
export const SAVED_ASSET_ACCEPT=Object.keys(FORMATS).join(',')+',.jpg,.jpeg,.png,.webp,.mp3,.ogg,.wav';
type Origin='openverse'|'local';
export type SavedAssetMetadata={
 id:string;origin:Origin;kind:AssetKind;title:string;creator:string;source:string;
 sourceUrl?:string;openverseUrl?:string;license:AssetLicense|'user-provided';licenseVersion:string;
 licenseUrl?:string;credit:string;previewOnly:boolean;filename:string;mime:string;size:number;
 digest:string;createdAt:number;durationMs?:number;downloadUrl?:string;
};
type RecordMeta=SavedAssetMetadata&{scope:string;version:1};
type RecordBytes={scope:string;id:string;blob:Blob};
type Fields=Omit<SavedAssetMetadata,'id'|'digest'|'createdAt'|'size'>;
function fail(message:string):never{throw Error(message);}
function scopeKey(accountId:string|null){
 if(accountId===null)return 'guest';
 if(typeof accountId!=='string'||!/^[-A-Za-z0-9_.:@]{1,160}$/.test(accountId))return fail('Invalid device asset account scope.');
 return 'account:'+accountId;
}
function clean(value:unknown,max:number,allowEmpty=false){
 if(typeof value!=='string'||value.length>max||/[\x00-\x1f\x7f]/.test(value)||(!allowEmpty&&!value.trim()))return fail('Invalid saved asset metadata.');
 return value;
}
function licenseURL(license:unknown,version:unknown){
 if(license==='cc0'&&version==='1.0')return 'https://creativecommons.org/publicdomain/zero/1.0/';
 if(license==='pdm'&&version==='1.0')return 'https://creativecommons.org/publicdomain/mark/1.0/';
 if(license==='by'&&typeof version==='string'&&['1.0','2.0','2.5','3.0','4.0'].includes(version))return 'https://creativecommons.org/licenses/by/'+version+'/';
 return undefined;
}
function formatCheck(blob:Blob,mime:string){
 if(blob.type.toLowerCase()!==mime||!FORMATS[mime]||blob.size<=0||blob.size>MAX_MEDIA_BYTES)return fail('Asset type or file size is unsupported (25 MiB per file).');
}
function magic(bytes:Uint8Array,mime:string){
 return mime==='audio/wav'?bytes.length>=12&&String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WAVE':validMagic(bytes,mime);
}
function localName(name:string,mime:string){
 const base=name.replace(/[\/\\\x00-\x1f\x7f]/g,'_').replace(/\.[^.]+$/,'').trim().slice(0,120)||'Imported asset';
 return base+'.'+FORMATS[mime];
}
function remoteFields(result:AssetResult,desc:MediaDescriptor):Fields{
 const kind=result.kind,expectedKind=kind==='audio'?'audio-preview':'image-original';
 if((kind!=='audio'&&kind!=='image')||!UUID.test(result.id)||desc.kind!==expectedKind||result.downloadKind!==expectedKind||desc.url!==result.downloadUrl)return fail('Unsupported saved asset record.');
 const checked=sourceBoundMedia(desc.url,desc.kind,result.source,result.sourceUrl),url=licenseURL(result.license,result.licenseVersion);
 if(!checked||checked.mime!==desc.mime||checked.extension!==desc.extension||!url||url!==result.licenseUrl||result.openverseUrl!=='https://openverse.org/'+kind+'/'+result.id)return fail('Asset source or license metadata is invalid.');
 if(kind==='audio'&&(!Number.isFinite(result.durationMs)||result.durationMs!<=0||result.durationMs!>120000))return fail('Invalid audio preview duration.');
 const title=clean(result.title,180),creator=clean(result.creator,120),source=clean(result.source,60);
 const credit=clean(result.credit,2048);
 return {origin:'openverse',kind,title,creator,source,sourceUrl:result.sourceUrl,openverseUrl:result.openverseUrl,license:result.license,licenseVersion:result.licenseVersion,licenseUrl:url,credit,previewOnly:kind==='audio',filename:assetFilename(result.id,checked),mime:checked.mime,...(kind==='audio'?{durationMs:result.durationMs}:{}),downloadUrl:checked.url};
}
function validateMeta(input:unknown,scope:string):RecordMeta{
 if(!input||typeof input!=='object'||Array.isArray(input))return fail('Stored asset metadata is invalid.');
 const m=input as RecordMeta;
 if(m.scope!==scope||m.version!==1||typeof m.id!=='string'||typeof m.digest!=='string'||!SHA.test(m.digest)||!Number.isSafeInteger(m.size)||m.size<=0||m.size>MAX_MEDIA_BYTES||!Number.isSafeInteger(m.createdAt)||m.createdAt<0||!FORMATS[m.mime]||(m.kind!=='audio'&&m.kind!=='image')||!m.mime.startsWith(m.kind+'/'))return fail('Stored asset metadata is invalid.');
 clean(m.title,180);clean(m.creator,120);clean(m.source,60);clean(m.credit,2048);clean(m.filename,180);
 if(/[\/\\]/.test(m.filename)||!m.filename.endsWith('.'+FORMATS[m.mime]))return fail('Invalid saved filename.');
 if(m.origin==='openverse'){
  const id=m.id.split(':')[2];
  if(m.id!==`remote:${m.kind}:${id}`||!UUID.test(id)||m.previewOnly!==(m.kind==='audio'))return fail('Invalid saved asset identifier.');
  const checked=sourceBoundMedia(m.downloadUrl,m.kind==='audio'?'audio-preview':'image-original',m.source,m.sourceUrl||'');
  if(!checked||checked.mime!==m.mime||m.openverseUrl!=='https://openverse.org/'+m.kind+'/'+id||!licenseURL(m.license,m.licenseVersion)||licenseURL(m.license,m.licenseVersion)!==m.licenseUrl||m.filename!==assetFilename(id,checked))return fail('Stored asset source or license is invalid.');
  if(m.kind==='audio'&&(!Number.isFinite(m.durationMs)||m.durationMs!<=0||m.durationMs!>120000))return fail('Invalid audio preview duration.');
 }else if(m.origin==='local'){
  if(m.id!=='local:'+m.digest+':'+m.mime||m.previewOnly!==false||m.license!=='user-provided'||m.licenseVersion!==''||m.source!=='Local import'||m.sourceUrl!==undefined||m.openverseUrl!==undefined||m.licenseUrl!==undefined||m.downloadUrl!==undefined)return fail('Invalid local asset metadata.');
 }else return fail('Invalid saved asset origin.');
 return m;
}
function publicMeta(record:RecordMeta):SavedAssetMetadata{const {scope,version,...meta}=record;return meta}
function connect():Promise<IDBDatabase>{
 if(typeof indexedDB==='undefined')return Promise.reject(Error('This browser does not support saved asset storage.'));
 return new Promise((resolve,reject)=>{
  let settled=false;const open=indexedDB.open(DB,1);
  open.onupgradeneeded=()=>{for(const name of [META,BYTES])if(!open.result.objectStoreNames.contains(name))open.result.createObjectStore(name,{keyPath:['scope','id']}).createIndex('scope','scope');};
  open.onerror=()=>{settled=true;reject(Error('Could not open the device asset library.'))};
  open.onblocked=()=>{settled=true;reject(Error('Another tab is blocking the asset library. Close it and retry.'))};
  open.onsuccess=()=>{const db=open.result;db.onversionchange=()=>db.close();if(settled){db.close();return}settled=true;resolve(db)};
 });
}
function errorMessage(error:DOMException|null){
 return error?.name==='QuotaExceededError'?'Device storage is full. Remove saved assets or free browser space.':'Device asset storage could not complete. Please retry.';
}
function checkCancelled(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Asset operation cancelled.','AbortError');}
async function transaction<T>(mode:IDBTransactionMode,run:(tx:IDBTransaction,done:(value:T)=>void,abort:(e:unknown)=>void)=>void,signal?:AbortSignal):Promise<T>{
 checkCancelled(signal);const db=await connect();
 try{
  checkCancelled(signal);
  return await new Promise<T>((resolve,reject)=>{
   const tx=db.transaction([META,BYTES],mode);let value:T;let failure:unknown;
   const abort=(e:unknown)=>{failure??=e instanceof DOMException&&e.name==='QuotaExceededError'?Error(errorMessage(e)):e;try{tx.abort()}catch{/* already committed */}};
   const cancel=()=>abort(new DOMException('Asset operation cancelled.','AbortError'));
   const cleanup=()=>signal?.removeEventListener('abort',cancel);
   tx.oncomplete=()=>{cleanup();resolve(value)};
   tx.onabort=()=>{cleanup();reject(failure??Error(errorMessage(tx.error)))};
   tx.onerror=()=>{failure??=Error(errorMessage(tx.error));};
   signal?.addEventListener('abort',cancel,{once:true});
   if(signal?.aborted){cancel();return;}
   try{run(tx,v=>{value=v},abort)}catch(e){abort(e)}
  });
 }finally{db.close()}
}
async function fingerprint(blob:Blob,mime:string,signal?:AbortSignal){
 checkCancelled(signal);formatCheck(blob,mime);
 const header=new Uint8Array(await blob.slice(0,16).arrayBuffer());
 if(!magic(header,mime))return fail('Asset bytes do not match the declared format.');
 checkCancelled(signal);
 if(!globalThis.crypto?.subtle)return fail('Secure browser hashing is unavailable.');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');
 checkCancelled(signal);return digest;
}
function changed(scope:string){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(SAVED_ASSETS_CHANGED,{detail:scope}));}
export function savedAssetScope(accountId:string|null){return scopeKey(accountId)}
async function persist(accountId:string|null,id:string,fields:Fields,blob:Blob,digest:string,signal?:AbortSignal){
 const scope=scopeKey(accountId),record=validateMeta({scope,version:1,id,...fields,size:blob.size,digest,createdAt:Date.now()},scope);
 const result=await transaction<RecordMeta>('readwrite',(tx,done,abort)=>{
  const meta=tx.objectStore(META),bytes=tx.objectStore(BYTES),request=meta.index('scope').getAll(scope);
  request.onsuccess=()=>{try{
   const existing=(request.result as unknown[]).map(row=>validateMeta(row,scope));
   const prior=existing.find(row=>row.id===id);
   if(prior){
    if(prior.digest!==digest||prior.mime!==record.mime||prior.size!==record.size)throw Error('This source changed since you saved it. Remove the old asset explicitly before saving the new file.');
    const probe=bytes.get([scope,id]);probe.onsuccess=()=>{try{
     const b=probe.result as RecordBytes|undefined;if(!b||b.scope!==scope||b.id!==id||!(b.blob instanceof Blob)||b.blob.size!==prior.size||b.blob.type!==prior.mime)throw Error('Saved asset bytes are missing. Remove the old asset and try again.');
     done(prior)
    }catch(e){abort(e)}};
    return;
   }
   const total=existing.reduce((n,m)=>n+m.size,0);
   if(existing.length>=MAX_SAVED_ASSETS||total+record.size>MAX_SAVED_ASSET_BYTES)throw Error('Saved asset library limit reached (60 assets / 150 MiB). Remove an asset, then retry.');
   meta.put(record);bytes.put({scope,id,blob});done(record);
  }catch(e){abort(e)}};
 },signal);
 changed(scope);return publicMeta(result);
}
/** One explicit in-app transfer; validate and fingerprint without writing the
 * saved library or triggering a browser download. The editor owns this File. */
export async function prepareAssetForEditor(accountId:string,result:AssetResult,desc:MediaDescriptor,blob:Blob,signal?:AbortSignal){
 if(typeof accountId!=='string'||!accountId)return fail('Sign in to use an Openverse asset.');
 const scope=scopeKey(accountId),fields=remoteFields(result,desc),digest=await fingerprint(blob,fields.mime,signal);
 const record=validateMeta({scope,version:1,id:'remote:'+result.kind+':'+result.id,...fields,size:blob.size,digest,createdAt:Date.now()},scope);
 return {asset:publicMeta(record),file:new File([blob],record.filename,{type:record.mime,lastModified:record.createdAt})};
}
/** Explicit source verification is required before the caller downloads and saves. */
export async function saveDownloadedAsset(accountId:string,result:AssetResult,desc:MediaDescriptor,blob:Blob,signal?:AbortSignal){
 if(typeof accountId!=='string'||!accountId)return fail('Sign in to save a downloaded Openverse asset.');
 const fields=remoteFields(result,desc),digest=await fingerprint(blob,fields.mime,signal);
 return persist(accountId,'remote:'+result.kind+':'+result.id,fields,blob,digest,signal);
}
/** Import only bytes selected by the user, after they confirm rights. No remote URLs. */
export async function importSavedAsset(accountId:string|null,file:File,signal?:AbortSignal){
 if(!(file instanceof File))return fail('Choose a supported local audio or image file.');
 const input=file.type.toLowerCase(),ext=file.name.split('.').pop()?.toLowerCase();
 const mime=input==='audio/x-wav'||input==='audio/wave'?'audio/wav':input||({'jpeg':'image/jpeg','jpg':'image/jpeg','png':'image/png','webp':'image/webp','mp3':'audio/mpeg','ogg':'audio/ogg','wav':'audio/wav'} as Record<string,string>)[ext||''];
 if(!mime||!FORMATS[mime])return fail('Choose a supported PNG, JPEG, WebP, MP3, OGG or WAV file.');
 const blob=file.type===mime?file:file.slice(0,file.size,mime),digest=await fingerprint(blob,mime,signal);
 const filename=localName(file.name,mime),kind=mime.startsWith('audio/')?'audio':'image';
 return persist(accountId,'local:'+digest+':'+mime,{origin:'local',kind,title:filename,creator:'User-provided',source:'Local import',license:'user-provided',licenseVersion:'',credit:'User-provided asset. Confirm usage rights and retain the original attribution separately.',previewOnly:false,filename,mime},blob,digest,signal);
}
export async function listSavedAssets(accountId:string|null,signal?:AbortSignal):Promise<SavedAssetMetadata[]>{
 const scope=scopeKey(accountId);
 const records=await transaction<RecordMeta[]>('readonly',(tx,done,abort)=>{
  const req=tx.objectStore(META).index('scope').getAll(scope);
  req.onsuccess=()=>{try{done((req.result as unknown[]).map(m=>validateMeta(m,scope)))}catch(e){abort(e)}};
 },signal);
 return records.sort((a,b)=>b.createdAt-a.createdAt||a.id.localeCompare(b.id)).map(publicMeta);
}
export async function readSavedAsset(accountId:string|null,id:string,signal?:AbortSignal){
 const scope=scopeKey(accountId);
 const pair=await transaction<{record:RecordMeta;blob:Blob}|null>('readonly',(tx,done,abort)=>{
  const request=tx.objectStore(META).get([scope,id]);
  request.onsuccess=()=>{try{
   if(request.result===undefined){done(null);return}
   const record=validateMeta(request.result,scope);
   const get=tx.objectStore(BYTES).get([scope,id]);get.onsuccess=()=>{try{
    const value=get.result as RecordBytes|undefined;if(!value||value.scope!==scope||value.id!==id||!(value.blob instanceof Blob)||value.blob.size!==record.size||value.blob.type!==record.mime)throw Error('Saved asset bytes are missing or invalid.');
    done({record,blob:value.blob})
   }catch(e){abort(e)}};
  }catch(e){abort(e)}};
 },signal);
 if(!pair)return null;
 if(await fingerprint(pair.blob,pair.record.mime,signal)!==pair.record.digest)return fail('Saved asset bytes changed. Remove and download again.');
 return {asset:publicMeta(pair.record),file:new File([pair.blob],pair.record.filename,{type:pair.record.mime,lastModified:pair.record.createdAt})};
}
export async function removeSavedAsset(accountId:string|null,id:string,signal?:AbortSignal){
 const scope=scopeKey(accountId);
 await transaction<void>('readwrite',(tx,done)=>{tx.objectStore(META).delete([scope,id]);tx.objectStore(BYTES).delete([scope,id]);done(undefined)},signal);
 changed(scope);
}
