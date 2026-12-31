'use client';
import {useEffect,useRef,useState,useCallback} from 'react';
import {RefreshCw,Trash2,Image as ImageIcon,Download} from 'lucide-react';
import {type SavedImage,type ImageLibraryIndex,SAVED_IMAGE_MAX_COUNT,SAVED_IMAGE_MAX_TOTAL_BYTES} from '@/lib/image-studio/saved-image-types';
import type {ImageMime} from '@/lib/image-studio/image-file';

const endpoint=(account:string,id?:string)=>'/api/account/images?accountId='+encodeURIComponent(account)+(id?'&id='+encodeURIComponent(id):'');
const errorMessage=async(r:Response)=>{try{const d=await r.json();return typeof d.error==='string'?d.error:'Saved images unavailable.';}catch{return 'Saved images unavailable.'}};
export async function saveGeneratedImage(account:string,image:{id:string;model:string;description:string;blob:Blob}){
 const r=await fetch(endpoint(account,image.id),{method:'POST',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(30_000),headers:{'Content-Type':image.blob.type,'X-Megan-Image-Model':encodeURIComponent(image.model),'X-Megan-Image-Description':encodeURIComponent(image.description)},body:image.blob});
 if(!r.ok)throw Error(await errorMessage(r));
 const data=await r.json() as {image:SavedImage};
 if(data.image?.id!==image.id||data.image.bytes!==image.blob.size||data.image.mime!==image.blob.type)throw Error('Image save could not be confirmed.');
 return data.image;
}
type Props={accountId:string;generation:number;disabled?:boolean;onRestore:(record:SavedImage,blob:Blob)=>void;onDelete:(id:string)=>void};
const button='rounded-xl border border-[var(--line)] px-3 py-2 text-xs inline-flex items-center gap-2 disabled:opacity-50';
const extension=(mime:ImageMime)=>mime==='image/jpeg'?'jpg':mime.slice(6);
export default function GeneratedImageLibrary({accountId,generation,disabled=false,onRestore,onDelete}:Props){
 const [images,setImages]=useState<SavedImage[]>([]),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState(false);
 const [loading,setLoading]=useState(false);
 const mounted=useRef(false),latest=useRef(accountId),listRequest=useRef<AbortController|null>(null);latest.current=accountId;
 const current=()=>mounted.current&&latest.current===accountId;
 const reload=useCallback(async()=>{
  listRequest.current?.abort();const ctrl=new AbortController();listRequest.current=ctrl;
  setLoading(true);setNotice('');
  try{
   const r=await fetch(endpoint(accountId),{cache:'no-store',signal:ctrl.signal});
   if(!r.ok)throw Error(await errorMessage(r));
   const data=await r.json() as ImageLibraryIndex;
   if(mounted.current&&latest.current===accountId&&!ctrl.signal.aborted)setImages(data.images||[]);
  }catch(e){if(mounted.current&&latest.current===accountId&&!ctrl.signal.aborted)setNotice(e instanceof Error?e.message:'Saved images unavailable.')}
  finally{if(mounted.current&&latest.current===accountId&&!ctrl.signal.aborted)setLoading(false)}
 },[accountId]);
 useEffect(()=>{mounted.current=true;setImages([]);setOpen(false);setNotice('');return()=>{mounted.current=false;listRequest.current?.abort()}},[accountId]);
 useEffect(()=>{if(open)void reload()},[open,generation,reload]);
 async function retrieve(record:SavedImage){
  const r=await fetch(endpoint(accountId,record.id),{cache:'no-store',signal:AbortSignal.timeout(30_000)});
  if(!r.ok)throw Error(await errorMessage(r));
  const blob=await r.blob();
  if(blob.type!==record.mime||blob.size!==record.bytes)throw Error('Saved image integrity check failed.');
  return blob;
 }
 async function restore(record:SavedImage){
  if(busy||disabled)return;setBusy(true);setNotice('');
  try{
   const blob=await retrieve(record);
   if(current()){onRestore(record,blob);setNotice('Opened your previously saved image. No model call.');}
  }catch(e){if(current())setNotice(e instanceof Error?e.message:'Could not open saved image.')}
  finally{if(current())setBusy(false)}
 }
 async function download(record:SavedImage){
  if(busy||disabled)return;setBusy(true);setNotice('');
  try{
   const blob=await retrieve(record);
   if(current()){
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='megan-'+record.id+'.'+extension(record.mime);
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30_000);
   }
  }catch(e){if(current())setNotice(e instanceof Error?e.message:'Could not download saved image.')}
  finally{if(current())setBusy(false)}
 }
 async function remove(record:SavedImage){
  if(busy||disabled||!confirm('Delete this saved image from your account?'))return;
  setBusy(true);setNotice('');
  try{
   const r=await fetch(endpoint(accountId,record.id),{method:'DELETE',cache:'no-store',signal:AbortSignal.timeout(30_000)});
   if(!r.ok)throw Error(await errorMessage(r));
   if(current()){onDelete(record.id);await reload();}
  }catch(e){if(current())setNotice(e instanceof Error?e.message:'Could not delete saved image.')}
  finally{if(current())setBusy(false)}
 }
 return <section className="mt-4 rounded-xl border border-[var(--line)] p-3 space-y-3" aria-label="Saved images">
  <div className="flex flex-wrap items-center gap-2"><button type="button" className={button} onClick={()=>setOpen(!open)} aria-expanded={open}><ImageIcon size={15}/> {open?'Hide saved images':'Saved images'}</button>
   {open&&<button className={button} type="button" disabled={loading||busy} onClick={()=>void reload()}><RefreshCw size={15}/> Refresh</button>}
  </div>
  <p className="text-xs text-[var(--muted)]">Your generated images are saved privately to this account. Open them on any device without generating again. Limit {SAVED_IMAGE_MAX_COUNT} images or {SAVED_IMAGE_MAX_TOTAL_BYTES/1_000_000} MB.</p>
  {open&&<><p className="text-xs text-[var(--muted)]" role="status">{loading?'Loading saved images…':images.length+' saved · '+(images.reduce((sum,img)=>sum+img.bytes,0)/1_000_000).toFixed(2)+' MB used'}</p>
   <ul className="space-y-2">
   {!loading&&!images.length&&<li className="text-xs text-[var(--muted)]">No saved images yet.</li>}
   {images.map(img=><li key={img.id} className="rounded-lg border border-[var(--line)] p-2 break-words"><div className="text-sm">{img.model}</div><p className="text-xs text-[var(--muted)]">{new Date(img.createdAt).toLocaleString()} · {img.width} × {img.height} · {(img.bytes/1_000_000).toFixed(2)} MB</p>
    <div className="flex flex-wrap gap-2 mt-2">
     <button type="button" className={button} disabled={busy||disabled} onClick={()=>void restore(img)}><ImageIcon size={14}/> Open image</button>
     <button type="button" className={button} disabled={busy||disabled} onClick={()=>void download(img)}><Download size={14}/> Download saved image</button>
     <button type="button" className={button} disabled={busy||disabled} onClick={()=>void remove(img)}><Trash2 size={14}/> Delete saved image</button>
    </div>
   </li>)}
   </ul></>}
  {notice&&<p role="status" className="text-xs text-[var(--muted)]">{notice}</p>}
 </section>;
}
