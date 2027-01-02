/** Explicit device-only, owner-scoped one-draft storage. No public sync. */
import {LOCAL_IMAGE_MAX_BYTES,validateImageEdit,type ImageEdit} from './local-edit';
export type LocalImageDraft={name:string;blob:Blob;edit:ImageEdit};
const DB='megan-local-image-edit-v1',STORE='drafts';
const key=(owner:string|null)=>owner===null?'guest':'account:'+owner;
function database():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB,1);
  request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(Error('Device image storage is unavailable.'));
  request.onblocked=()=>reject(Error('Close another Megan tab and retry device storage.'));
 });
}
function validated(input:unknown):LocalImageDraft{
 if(!input||typeof input!=='object')throw Error('Invalid saved local image.');
 const v=input as LocalImageDraft;
 if(!(v.blob instanceof Blob)||v.blob.size<1||v.blob.size>LOCAL_IMAGE_MAX_BYTES||!['image/png','image/jpeg','image/webp'].includes(v.blob.type)||typeof v.name!=='string')throw Error('Invalid saved local image bytes.');
 return {name:v.name.slice(0,120),blob:v.blob,edit:validateImageEdit(v.edit)};
}
async function operation<T>(owner:string|null,mode:IDBTransactionMode,call:(store:IDBObjectStore,id:string)=>IDBRequest<T>):Promise<T>{
 const db=await database();
 try{return await new Promise<T>((resolve,reject)=>{
  const tx=db.transaction(STORE,mode),request=call(tx.objectStore(STORE),key(owner));
  tx.oncomplete=()=>resolve(request.result);
  tx.onerror=tx.onabort=()=>reject(Error('Device image storage failed. Your original is unchanged.'));
 })}finally{db.close()}
}
export async function saveLocalImageDraft(owner:string|null,draft:LocalImageDraft){await operation(owner,'readwrite',(s,k)=>s.put(validated(draft),k));}
export async function loadLocalImageDraft(owner:string|null):Promise<LocalImageDraft|null>{
 const data=await operation(owner,'readonly',(s,k)=>s.get(k));return data===undefined?null:validated(data);
}
export async function clearLocalImageDraft(owner:string|null){await operation(owner,'readwrite',(s,k)=>s.delete(k))}
