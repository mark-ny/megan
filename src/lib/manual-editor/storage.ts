import {validateStoredAssets,type StoredAsset} from './media';
import {validateProject,type Project} from './timeline';

const DATABASE='megan-manual-editor-local-v1',STORE='projects';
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
  const request=indexedDB.open(DATABASE,1);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE,{keyPath:'scope'});};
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
