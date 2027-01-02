import {validateStoredAssets,type StoredAsset} from './media';
import {duplicateProjectName} from './media-bin';
import {ALL_MEDIA_MIMES,newId,projectDuration,validateAssetMetadata,validateProject,type Aspect,type AssetMetadata,type Project} from './timeline';

const DATABASE='megan-manual-editor-local-v1',STORE='projects';
const SLOT_STORE='projectSlots',REF_STORE='sourceRefs',BLOB_STORE='sourceBlobs';
type LocalRecord={scope:string;version:1;project:Project;assets:StoredAsset[]};
export type SavedProject={project:Project;assets:StoredAsset[]};
function scopeKey(scope:string|null):string{
 if(scope===null)return 'guest';
 if(typeof scope!=='string'||!scope.trim()||scope.length>160||!/^[-A-Za-z0-9_.:@]+$/.test(scope))throw Error('Invalid local project account scope.');
 return 'account:'+scope;
}
function connect():Promise<IDBDatabase>{
 if(typeof indexedDB==='undefined')return Promise.reject(Error('Local project storage is unavailable in this browser.'));
 return new Promise((resolve,reject)=>{
  let settled=false;
  const request=indexedDB.open(DATABASE,2);
  request.onupgradeneeded=()=>{
   const db=request.result;
   if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:'scope'});
   for(const [name,key] of [[SLOT_STORE,'id'],[REF_STORE,'key'],[BLOB_STORE,'key']]){
    if(!db.objectStoreNames.contains(name))db.createObjectStore(name,{keyPath:['scope',key]}).createIndex('scope','scope');
   }
  };
  request.onerror=()=>{if(!settled){settled=true;reject(Error('Could not open device-local project storage.'));}};
  request.onblocked=()=>{if(!settled){settled=true;reject(Error('Another browser tab is blocking local project storage. Close it and retry.'));}};
  request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();if(settled){db.close();return;}settled=true;resolve(db);};
 });
}
async function transact<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const db=await connect();
 try{
  return await new Promise<T>((resolve,reject)=>{
   let transaction:IDBTransaction;
   try{transaction=db.transaction(STORE,mode);}catch{reject(Error('Could not access device-local project storage.'));return;}
   let value:T;
   transaction.oncomplete=()=>resolve(value);
   transaction.onerror=()=>reject(Error(transaction.error?.name==='QuotaExceededError'?'Device storage quota is full. Clear a local project or free browser space.':'Could not write or read the local project.'));
   transaction.onabort=()=>reject(Error(transaction.error?.name==='QuotaExceededError'?'Device storage quota is full. Clear a local project or free browser space.':'Local project storage operation was cancelled.'));
   try{
    const request=run(transaction.objectStore(STORE));
    request.onsuccess=()=>{value=request.result;};
    request.onerror=()=>reject(Error(request.error?.name==='QuotaExceededError'?'Device storage quota is full. Clear a local project or free browser space.':'Could not access the local project.'));
   }catch(e){try{transaction.abort()}catch{/* already completed */}reject(e);}
  });
 }finally{db.close();}
}
/** Explicit Save only. Project metadata + local Blobs; never stores object URLs, provider credentials or chat history. */
export async function saveProject(scope:string|null,project:Project,assets:readonly StoredAsset[]):Promise<void>{
 const key=scopeKey(scope),media=validateStoredAssets(assets);
 const safe=validateProject(project,media.map(a=>a.meta));
 const record:LocalRecord={scope:key,version:1,project:safe,assets:media};
 await transact('readwrite',store=>store.put(record));
}
/** Explicit Load, isolated key namespace. No automatic cross-account reads. */
export async function loadProject(scope:string|null):Promise<SavedProject|null>{
 const key=scopeKey(scope),raw:unknown=await transact('readonly',store=>store.get(key));
 if(raw===undefined)return null;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Saved project is invalid. Clear it to create a fresh local project.');
 const record=raw as Record<string,unknown>;
 if(Object.keys(record).length!==4||record.scope!==key||record.version!==1||!Object.hasOwn(record,'project')||!Object.hasOwn(record,'assets'))throw Error('Saved project scope or format is invalid.');
 const assets=validateStoredAssets(record.assets),project=validateProject(record.project,assets.map(a=>a.meta));
 return {project,assets};
}
/** Removes only the manually selected scope's saved local copy. */
export async function clearProject(scope:string|null):Promise<void>{
 const key=scopeKey(scope);
 await transact('readwrite',store=>store.delete(key));
}

/** Separate opt-in project library. The v1 explicit save stays readable and is never
 * implicitly migrated, overwritten or deleted. Media bytes are shared only within
 * an account scope, and are retained while any slot/recovery references them. */
export const MAX_SAVED_LOCAL_PROJECTS=6;
export const MAX_LOCAL_LIBRARY_MEDIA_BYTES=500*1024*1024;
const RECOVERY_ID='recovery';
export type LocalProjectSummary={id:string;name:string;updatedAt:number;revision:number;assetCount:number;mediaBytes:number;durationMs:number;aspect:Aspect;kind:'project'|'recovery'};
type MediaPointer={meta:AssetMetadata;key:string};
type Slot={scope:string;id:string;kind:LocalProjectSummary['kind'];version:1;updatedAt:number;revision:number;project:Project;assets:MediaPointer[]};
type SourceReference={scope:string;key:string;size:number;count:number};
type SourceBlob={scope:string;key:string;blob:Blob};
export type LocalProjectLoad=SavedProject&{summary:LocalProjectSummary};
const hashes=new WeakMap<Blob,Promise<string>>();
function fail(message:string):never{throw Error(message)}
function projectId(id:string):string{if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))return fail('Invalid saved project identifier.');return id;}
function revision(n:number):number{if(!Number.isSafeInteger(n)||n<1)return fail('Invalid saved project revision.');return n;}
function slotSummary(slot:Slot):LocalProjectSummary{return {id:slot.id,kind:slot.kind,name:slot.project.name,updatedAt:slot.updatedAt,revision:slot.revision,assetCount:slot.assets.length,mediaBytes:slot.assets.reduce((n,a)=>n+a.meta.size,0),durationMs:projectDuration(slot.project),aspect:slot.project.aspect};}
function sourceKeyValid(key:unknown):key is string{
 return typeof key==='string'&&/^[a-f0-9]{64}:/.test(key)&&(ALL_MEDIA_MIMES as readonly string[]).includes(key.slice(65));
}
function pointerKeyValid(key:unknown,meta:AssetMetadata):key is string{return sourceKeyValid(key)&&key.endsWith(':'+meta.mime);}
function validSlot(raw:unknown,scope:string):Slot{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('Saved project is invalid.');
 const s=raw as Slot;
 if(s.scope!==scope||s.version!==1||(s.kind!=='project'&&s.kind!=='recovery')||!Number.isFinite(s.updatedAt)||!Array.isArray(s.assets))return fail('Saved project scope or format is invalid.');
 if(s.kind==='project')projectId(s.id);else if(s.id!==RECOVERY_ID)return fail('Invalid recovery identifier.');
 revision(s.revision);
 const assets=s.assets.map(a=>{if(!a||typeof a!=='object')return fail('Saved source reference is invalid.');const meta=validateAssetMetadata(a.meta);if(!pointerKeyValid(a.key,meta))return fail('Saved source reference is invalid.');return {meta,key:a.key};});
 const project=validateProject(s.project,assets.map(a=>a.meta));
 return {...s,project,assets};
}
function validRef(raw:unknown,scope:string):SourceReference{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('Local media index is invalid.');
 const ref=raw as SourceReference;
 if(ref.scope!==scope||!sourceKeyValid(ref.key)||!Number.isSafeInteger(ref.size)||ref.size<1||!Number.isSafeInteger(ref.count)||ref.count<1)return fail('Local media index is invalid.');
 return ref;
}
function checksum(blob:Blob):Promise<string>{
 const prior=hashes.get(blob);if(prior)return prior;
 // Hash each immutable Blob only once per session, one asset at a time. Do not
 // read bytes at all when an existing editor only changes timeline metadata.
 const pending=(async()=>{if(!globalThis.crypto?.subtle)throw Error('This browser cannot verify local media storage.');return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');})();
 hashes.set(blob,pending);pending.catch(()=>{if(hashes.get(blob)===pending)hashes.delete(blob)});return pending;
}
async function prepare(project:Project,source:readonly StoredAsset[]):Promise<{project:Project;assets:MediaPointer[];blobs:Map<string,Blob>}>{
 const media=validateStoredAssets(source),safe=validateProject(project,media.map(a=>a.meta));
 const assets:MediaPointer[]=[],blobs=new Map<string,Blob>();
 for(const a of media){const key=(await checksum(a.blob))+':'+a.meta.mime;assets.push({meta:a.meta,key});blobs.set(key,a.blob);}
 return {project:safe,assets,blobs};
}
function req<T>(r:IDBRequest<T>):Promise<T>{return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error('Could not access the device project library.'));});}
function idbError(e:unknown):Error{return e instanceof Error&&e.name==='QuotaExceededError'?Error('Device storage quota is full. Delete a saved local project or free browser space.'):e instanceof Error?e:Error('Could not access the device project library.');}
async function libraryTransaction<T>(stores:readonly string[],mode:IDBTransactionMode,run:(tx:IDBTransaction)=>Promise<T>):Promise<T>{
 const db=await connect();try{
  const tx=db.transaction([...stores],mode);let result:T;
  const done=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(idbError(tx.error));tx.onabort=()=>reject(idbError(tx.error??Error('Local project storage operation was cancelled.')));});
  // Observe rejection immediately even if the run is still waiting on an IDB request.
  void done.catch(()=>{});
  try{result=await run(tx);}catch(e){try{tx.abort();}catch{/* already ended */}await done.catch(()=>{});throw idbError(e);}
  await done;return result;
 }finally{db.close();}
}
function uniquePointers(assets:readonly MediaPointer[]):Map<string,number>{const out=new Map<string,number>();for(const a of assets){const n=out.get(a.key);if(n!==undefined&&n!==a.meta.size)return fail('Local media references conflict.');out.set(a.key,a.meta.size);}return out;}
function expectRevision(old:Slot|undefined,expected:number|null){if((old?.revision??null)!==expected)fail('This device project changed in another editor or tab. Reload it before saving.');}
/** One transaction for slot, reference-count and source bytes changes. Existing
 * snapshots never become partially written and no prior version is evicted to
 * make room. Quota and revision conflicts leave the last good snapshot intact. */
async function writeSlot(scope:string,id:string,kind:Slot['kind'],project:Project,source:readonly StoredAsset[],expected:number|null):Promise<LocalProjectSummary>{
 const next=await prepare(project,source);
 return libraryTransaction([SLOT_STORE,REF_STORE,BLOB_STORE],'readwrite',async tx=>{
  const slots=tx.objectStore(SLOT_STORE),refs=tx.objectStore(REF_STORE),blobs=tx.objectStore(BLOB_STORE);
  const raw=await req<unknown>(slots.get([scope,id])),old=raw===undefined?undefined:validSlot(raw,scope);expectRevision(old,expected);
  if(old?.kind!==undefined&&old.kind!==kind)return fail('Saved project kind conflicts.');
  if(old&&JSON.stringify(old.project)===JSON.stringify(next.project)&&JSON.stringify(old.assets)===JSON.stringify(next.assets))return slotSummary(old);
  if(!old&&kind==='project'){
   const scopeSlots=(await req<unknown[]>(slots.index('scope').getAll(scope))).map(s=>validSlot(s,scope));
   if(scopeSlots.filter(x=>x.kind==='project').length>=MAX_SAVED_LOCAL_PROJECTS)return fail('The device library has six saved projects. Delete a project before adding another.');
  }
  const before=uniquePointers(old?.assets??[]),after=uniquePointers(next.assets),indexed=(await req<unknown[]>(refs.index('scope').getAll(scope))).map(r=>validRef(r,scope));
  const index=new Map(indexed.map(r=>[r.key,r]));let total=indexed.reduce((n,r)=>n+r.size,0);
  for(const key of before.keys()){
   const ref=index.get(key);if(!ref||ref.size!==before.get(key))return fail('Saved project media index is incomplete.');
   if(!after.has(key)&&ref.count===1)total-=ref.size;
  }
  for(const [key,size] of after){const ref=index.get(key);if(ref&&ref.size!==size)return fail('Saved project media index conflicts.');if(!ref)total+=size;}
  if(total>MAX_LOCAL_LIBRARY_MEDIA_BYTES)return fail('The local project library has reached its 500 MiB source-media budget. Delete a saved project or recovery snapshot to free space.');
  for(const key of before.keys())if(!after.has(key)){
   const ref=index.get(key)!;
   if(ref.count===1){await req(refs.delete([scope,key]));await req(blobs.delete([scope,key]));}
   else await req(refs.put({...ref,count:ref.count-1}));
  }
  for(const [key,size] of after)if(!before.has(key)){
   const ref=index.get(key);
   if(ref)await req(refs.put({...ref,count:ref.count+1}));
   else {await req(blobs.add({scope,key,blob:next.blobs.get(key)!} satisfies SourceBlob));await req(refs.add({scope,key,size,count:1} satisfies SourceReference));}
  }
  const slot:Slot={scope,id,kind,version:1,revision:(old?.revision??0)+1,updatedAt:Date.now(),project:next.project,assets:next.assets};
  await req(slots.put(slot));return slotSummary(slot);
 });
}
async function readSlot(scope:string,id:string):Promise<LocalProjectLoad|null>{
 return libraryTransaction([SLOT_STORE,BLOB_STORE],'readonly',async tx=>{
  const raw=await req<unknown>(tx.objectStore(SLOT_STORE).get([scope,id]));if(raw===undefined)return null;
  const slot=validSlot(raw,scope),assets:StoredAsset[]=[],cache=new Map<string,Blob>();
  for(const pointer of slot.assets){let blob=cache.get(pointer.key);
   if(!blob){const record=await req<SourceBlob|undefined>(tx.objectStore(BLOB_STORE).get([scope,pointer.key]));if(!record||record.scope!==scope||record.key!==pointer.key||!(record.blob instanceof Blob))return fail('A saved local media file is missing.');blob=record.blob;cache.set(pointer.key,blob);}
   assets.push({meta:pointer.meta,blob});
  }
  return {summary:slotSummary(slot),project:slot.project,assets:validateStoredAssets(assets)};
 });
}
async function deleteSlot(scope:string,id:string,expected:number):Promise<void>{
 return libraryTransaction([SLOT_STORE,REF_STORE,BLOB_STORE],'readwrite',async tx=>{
  const slots=tx.objectStore(SLOT_STORE),refs=tx.objectStore(REF_STORE),blobs=tx.objectStore(BLOB_STORE),raw=await req<unknown>(slots.get([scope,id]));
  const slot=raw===undefined?undefined:validSlot(raw,scope);expectRevision(slot,expected);if(!slot)return;
  for(const [key,size] of uniquePointers(slot.assets)){
   const ref=validRef(await req(refs.get([scope,key])),scope);if(ref.key!==key||ref.size!==size)return fail('Saved project media index is incomplete.');
   if(ref.count===1){await req(refs.delete([scope,key]));await req(blobs.delete([scope,key]));}else await req(refs.put({...ref,count:ref.count-1}));
  }
  await req(slots.delete([scope,id]));
 });
}
export async function listLocalProjects(scope:string|null):Promise<LocalProjectSummary[]>{
 const key=scopeKey(scope);return libraryTransaction([SLOT_STORE],'readonly',async tx=>(await req<unknown[]>(tx.objectStore(SLOT_STORE).index('scope').getAll(key))).map(s=>validSlot(s,key)).filter(s=>s.kind==='project').map(slotSummary).sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id)));
}
/** Omit options to create; updating requires exact observed revision. */
export async function saveLocalProject(scope:string|null,project:Project,assets:readonly StoredAsset[],options?:{id:string;expectedRevision:number}):Promise<LocalProjectSummary>{
 return writeSlot(scopeKey(scope),options?projectId(options.id):newId(),'project',project,assets,options?revision(options.expectedRevision):null);
}
/** Duplicate the exact saved revision, not the editor's unsaved working state.
 * The new snapshot shares immutable content-addressed bytes within its existing
 * scope. Ref counts and the independent slot are committed together, without
 * rehashing or rewriting media. All errors leave the original and recovery intact. */
export async function duplicateLocalProject(scope:string|null,id:string,expectedRevision:number):Promise<LocalProjectSummary>{
 const key=scopeKey(scope),sourceId=projectId(id),expected=revision(expectedRevision),targetId=newId();
 return libraryTransaction([SLOT_STORE,REF_STORE,BLOB_STORE],'readwrite',async tx=>{
  const slots=tx.objectStore(SLOT_STORE),refs=tx.objectStore(REF_STORE),blobs=tx.objectStore(BLOB_STORE);
  const raw=await req<unknown>(slots.get([key,sourceId])),source=raw===undefined?undefined:validSlot(raw,key);
  expectRevision(source,expected);
  if(!source||source.kind!=='project')return fail('Saved project is unavailable. Refresh the library.');
  const siblings=(await req<unknown[]>(slots.index('scope').getAll(key))).map(s=>validSlot(s,key)).filter(s=>s.kind==='project');
  if(siblings.length>=MAX_SAVED_LOCAL_PROJECTS)return fail('The device library has six saved projects. Delete a project before adding another.');
  if(await req(slots.get([key,targetId]))!==undefined)return fail('Could not create a unique saved project. Try again.');
  const name=duplicateProjectName(source.project.name,siblings.map(s=>s.project.name));
  const project=validateProject({...source.project,name},source.assets.map(a=>a.meta));
  // Validate every pointer before increasing references. Loading Blob handles
  // here checks size/type and existence without allocating a decoded byte copy.
  const checked:StoredAsset[]=[],cache=new Map<string,Blob>();
  for(const pointer of source.assets){
   let blob=cache.get(pointer.key);
   if(!blob){const record=await req<SourceBlob|undefined>(blobs.get([key,pointer.key]));
    if(!record||record.scope!==key||record.key!==pointer.key||!(record.blob instanceof Blob))return fail('A saved local media file is missing.');
    blob=record.blob;cache.set(pointer.key,blob);
   }
   checked.push({meta:pointer.meta,blob});
  }
  validateStoredAssets(checked);
  for(const [pointerKey,size] of uniquePointers(source.assets)){
   const ref=validRef(await req(refs.get([key,pointerKey])),key);
   if(ref.key!==pointerKey||ref.size!==size||!Number.isSafeInteger(ref.count+1))return fail('Saved project media index is incomplete.');
   await req(refs.put({...ref,count:ref.count+1}));
  }
  const copy:Slot={scope:key,id:targetId,kind:'project',version:1,updatedAt:Date.now(),revision:1,project,assets:source.assets};
  await req(slots.add(copy));return slotSummary(copy);
 });
}
export async function loadLocalProject(scope:string|null,id:string):Promise<LocalProjectLoad|null>{return readSlot(scopeKey(scope),projectId(id));}
export async function deleteLocalProject(scope:string|null,id:string,expectedRevision:number):Promise<void>{await deleteSlot(scopeKey(scope),projectId(id),revision(expectedRevision));}
export async function getLocalRecovery(scope:string|null):Promise<LocalProjectSummary|null>{
 const key=scopeKey(scope);return libraryTransaction([SLOT_STORE],'readonly',async tx=>{const value=await req<unknown>(tx.objectStore(SLOT_STORE).get([key,RECOVERY_ID]));return value===undefined?null:slotSummary(validSlot(value,key));});
}
/** Separate recovery snapshot, one per scope. null expected revision only creates;
 * callers debounce after timeline/media edits and serialize saves. */
export async function saveLocalRecovery(scope:string|null,project:Project,assets:readonly StoredAsset[],expectedRevision:number|null):Promise<LocalProjectSummary>{
 return writeSlot(scopeKey(scope),RECOVERY_ID,'recovery',project,assets,expectedRevision===null?null:revision(expectedRevision));
}
export async function loadLocalRecovery(scope:string|null):Promise<LocalProjectLoad|null>{return readSlot(scopeKey(scope),RECOVERY_ID);}
export async function clearLocalRecovery(scope:string|null,expectedRevision:number):Promise<void>{await deleteSlot(scopeKey(scope),RECOVERY_ID,revision(expectedRevision));}
