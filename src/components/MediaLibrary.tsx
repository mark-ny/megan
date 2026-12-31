'use client';
import {useCallback,useEffect,useState,useRef} from 'react';
import {Save,RefreshCw,Trash2,Play} from 'lucide-react';
import type {MediaReceipt} from '@/lib/automation/media';
type Video=Extract<MediaReceipt,{kind:'video'}>;
type Props={accountId:string;kind:'video'|'image';videoJob?:string;image?:{id:string;model:string;description:string};onRestore?:(job:Video)=>void;disabled?:boolean;restoreDisabled?:boolean};
const button='rounded-xl border border-[var(--line)] px-3 py-2 text-xs inline-flex items-center gap-2 disabled:opacity-50';
export default function MediaLibrary({accountId,kind,videoJob,image,onRestore,disabled=false,restoreDisabled=false}:Props){
 const [records,setRecords]=useState<MediaReceipt[]>([]),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState(false);
 const mounted=useRef(false),latest=useRef(accountId);latest.current=accountId;
 const endpoint='/api/account/media?accountId='+encodeURIComponent(accountId);
 const request=useCallback(async(body?:object)=>{
  const r=await fetch(endpoint,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await r.json();if(!r.ok)throw Error(data.error||'Media library unavailable.');return data;
 },[endpoint]);
 const reload=useCallback(async()=>{
  try{const data=await request();if(mounted.current&&latest.current===accountId)setRecords(data.receipts||[])}catch(e){if(mounted.current&&latest.current===accountId)setNotice(e instanceof Error?e.message:'Media library unavailable.')}
 },[request,accountId]);
 useEffect(()=>{mounted.current=true;setRecords([]);setNotice('');setOpen(false);return()=>{mounted.current=false}},[accountId]);
 async function save(){
  if(busy||disabled||!videoJob&&!image)return;
  setBusy(true);setNotice('');
  try{
   if(kind==='video')await request({action:'save-video',job:videoJob});
   else if(image){
    await request({action:'save-image',...image});
   }
   if(mounted.current&&latest.current===accountId){setNotice('Receipt saved to your account.');setOpen(true);await reload()}
  }catch(e){if(mounted.current&&latest.current===accountId)setNotice(e instanceof Error?e.message:'Unable to save receipt.')}
  finally{if(mounted.current&&latest.current===accountId)setBusy(false)}
 }
 async function remove(id:string){if(busy||!confirm('Delete this saved receipt?'))return;setBusy(true);try{await request({action:'delete',id});await reload()}catch(e){setNotice(e instanceof Error?e.message:'Unable to delete receipt.')}finally{setBusy(false)}}
 return <section className="mt-4 rounded-xl border border-[var(--line)] p-3 space-y-3" aria-label="Account media receipts">
  <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={()=>{setOpen(!open);if(!open)void reload()}}><RefreshCw size={15}/> {open?'Hide':'View'} account receipts</button>{(videoJob||image)&&<button type="button" className={button} disabled={busy||disabled} onClick={()=>void save()}><Save size={15}/> Save receipt</button>}</div>
  <p className="text-xs text-[var(--muted)]">{kind==='video'?'Save a video-job receipt for status recovery on another device using the same saved provider key. This does not submit again. Provider download and expiry limits apply.':'These legacy image receipts contain metadata only and cannot restore image bytes. Open Saved images for actual stored outputs.'}</p>
  {open&&<ul className="space-y-2">
   {!records.filter(r=>r.kind===kind).length&&<li className="text-xs text-[var(--muted)]">No saved receipts in this studio.</li>}
   {records.filter(r=>r.kind===kind).map(r=><li key={r.id} className="rounded-lg border border-[var(--line)] p-2 break-words"><div className="text-sm">{r.model}</div><p className="text-xs text-[var(--muted)]">{new Date(r.createdAt).toLocaleString()} · {r.kind==='image'?'User-recorded metadata: '+r.description:'Estimate $'+r.estimatedCostUsd.toFixed(4)+(r.expiresAt<=Date.now()?' · Receipt expired':'')}</p><div className="flex gap-2 mt-2">
    {r.kind==='video'&&onRestore&&r.expiresAt>Date.now()&&<button type="button" className={button} onClick={()=>onRestore(r)} disabled={busy||disabled||restoreDisabled}><Play size={14}/> Recover status</button>}
    <button type="button" className={button} disabled={busy} onClick={()=>void remove(r.id)}><Trash2 size={14}/> Delete receipt</button>
   </div></li>)}
  </ul>}
  {notice&&<p role="status" className="text-xs text-[var(--muted)]">{notice}</p>}
 </section>;
}
