'use client';
import {useEffect,useRef,useState} from 'react';
import {listLocalProjects,saveLocalProject,loadLocalProject,deleteLocalProject,getLocalRecovery,saveLocalRecovery,loadLocalRecovery,clearLocalRecovery,type LocalProjectSummary,type SavedProject} from '@/lib/manual-editor/storage';
import type {Project} from '@/lib/manual-editor/timeline';
import type {LocalAsset} from '@/lib/manual-editor/media';
import styles from './manual-editor.module.css';

type Props={accountId:string|null;project:Project;assets:LocalAsset[];disabled:boolean;active:boolean;onRestore:(saved:SavedProject)=>void;onBusy:(busy:boolean)=>void;onAutoBusy:(busy:boolean)=>void};
export default function ManualProjectLibrary({accountId,project,assets,disabled,active,onRestore,onBusy,onAutoBusy}:Props){
 const [slots,setSlots]=useState<LocalProjectSummary[]>([]),[selected,setSelected]=useState<LocalProjectSummary|null>(null),[recovery,setRecovery]=useState<LocalProjectSummary|null>(null),[ready,setReady]=useState(false),[resolved,setResolved]=useState(false),[working,setWorking]=useState(false),[status,setStatus]=useState('Checking device storage…'),[error,setError]=useState(''),[autoTick,setAutoTick]=useState(0);
 const mounted=useRef(false),workingRef=useRef(false),auto=useRef(false),revision=useRef<number|null>(null),last=useRef<{project:Project;assets:LocalAsset[]}|null>(null),mountedScope=useRef(accountId);
 const media=()=>assets.map(a=>({meta:a.meta,blob:a.blob}));
 const failure=(e:unknown)=>e instanceof Error?e.message:'Device project storage unavailable.';
 useEffect(()=>{mounted.current=true;mountedScope.current=accountId;setReady(false);setResolved(false);setSelected(null);setSlots([]);setRecovery(null);setError('');setStatus('Checking device storage…');revision.current=null;last.current=null;
  let cancelled=false;Promise.all([listLocalProjects(accountId),getLocalRecovery(accountId)]).then(([s,r])=>{if(cancelled)return;setSlots(s);setRecovery(r);revision.current=r?.revision??null;setResolved(!r);setReady(true);setStatus(r?'Recover or discard the earlier draft before autosaving.':'Autosave is ready for local edits.')}).catch(e=>{if(!cancelled)setError(failure(e))});return()=>{cancelled=true;mounted.current=false};
 },[accountId]);
 useEffect(()=>{if(!ready||!resolved||disabled||!active||working||!assets.length||!project.clips.length||last.current?.project===project&&last.current.assets===assets)return;
  const scope=accountId;let stale=false;const timer=setTimeout(async()=>{if(workingRef.current||auto.current)return;auto.current=true;onAutoBusy(true);setStatus('Saving recovery draft…');
   try{const value=await saveLocalRecovery(scope,project,media(),revision.current);if(mounted.current&&mountedScope.current===scope){revision.current=value.revision;last.current={project,assets};setRecovery(value);setStatus('Draft autosaved on this device.');setError('')}}
   catch(e){if(mounted.current&&mountedScope.current===scope){setError(failure(e));setStatus('Autosave paused. Your current edit remains open.');setResolved(false)}}finally{auto.current=false;if(mounted.current&&mountedScope.current===scope){onAutoBusy(false);setAutoTick(x=>x+1)}}
  },1600);
  return()=>{stale=true;clearTimeout(timer)}
 },[ready,resolved,disabled,active,working,project,assets,accountId,recovery?.revision,autoTick]);
 async function action(kind:'new'|'update'|'open'|'delete'|'recover'|'discard'|'refresh',slot?:LocalProjectSummary){
  if(disabled||workingRef.current||auto.current||!ready)return;
  if((kind==='open'||kind==='recover')&&assets.length&&!window.confirm('Replace the open timeline with this device-local project?'))return;
  if(kind==='update'&&selected&&!window.confirm('Overwrite saved project '+selected.name+' with the currently open timeline '+project.name+'?'))return;
  if(kind==='delete'&&!window.confirm('Delete this saved project slot? Your current open edit is unchanged.'))return;
  if(kind==='discard'&&!window.confirm('Discard this recovery draft? Explicit saved projects remain unchanged.'))return;
  const scope=accountId;workingRef.current=true;setWorking(true);onBusy(true);setError('');
  try{
   if(kind==='new'||kind==='update'){const result=await saveLocalProject(scope,project,media(),kind==='update'&&selected?{id:selected.id,expectedRevision:selected.revision}:undefined);if(mounted.current&&mountedScope.current===scope){setSelected(result);setStatus('Project saved in device library.')}}
   else if(kind==='open'&&slot){const result=await loadLocalProject(scope,slot.id);if(!result)throw Error('This slot no longer exists.');if(mounted.current&&mountedScope.current===scope){onRestore(result);setSelected(result.summary);setStatus('Saved project opened.')}}
   else if(kind==='delete'&&slot){await deleteLocalProject(scope,slot.id,slot.revision);if(mounted.current&&mountedScope.current===scope&&selected?.id===slot.id)setSelected(null)}
   else if(kind==='recover'){const result=await loadLocalRecovery(scope);if(!result)throw Error('Recovery is no longer available.');if(mounted.current&&mountedScope.current===scope){onRestore(result);setSelected(null);revision.current=result.summary.revision;setRecovery(result.summary);setResolved(true);setStatus('Recovery draft restored. Save as a project to keep it.')}}
   else if(kind==='discard'&&recovery){await clearLocalRecovery(scope,recovery.revision);if(mounted.current&&mountedScope.current===scope){revision.current=null;setRecovery(null);last.current=null;setResolved(true);setStatus('Recovery discarded.')}}
   else if(kind==='refresh'){const next=await getLocalRecovery(scope);if(mounted.current&&mountedScope.current===scope){revision.current=next?.revision??null;setRecovery(next);setResolved(!next);setStatus(next?'Earlier recovery requires review.':'Autosave is ready.')}}
   const list=await listLocalProjects(scope);if(mounted.current&&mountedScope.current===scope)setSlots(list)
  }catch(e){if(mounted.current&&mountedScope.current===scope)setError(failure(e))}
  finally{workingRef.current=false;if(mounted.current&&mountedScope.current===scope){setWorking(false);onBusy(false)}}
 }
 const busy=disabled||working||auto.current||!ready;
 return <details className={styles.details} open={recovery&&!resolved||undefined}><summary>Device project library · {slots.length}/6 projects {recovery&&!resolved?' · Recovery requires review':error?' · Storage issue':ready?' · Autosave ready':''}</summary><p aria-live="polite" aria-label="Device recovery status">{status}</p>{error&&<p aria-live="polite">{error}</p>}{!ready?<p>Device project storage is loading or unavailable.</p>:<><div className={styles.actions}><button disabled={busy||!project.clips.length||slots.length>=6} onClick={()=>void action('new')}>Save new project</button>{selected&&<button disabled={busy||!project.clips.length} onClick={()=>void action('update')}>Update {selected.name}</button>}<button disabled={busy} onClick={()=>void action('refresh')}>Refresh library</button></div>
 {recovery&&!resolved&&<div className={styles.captionRow}><span>Recover {recovery.name}</span><button disabled={busy} onClick={()=>void action('recover')}>Restore draft</button><button disabled={busy} onClick={()=>void action('discard')}>Discard draft</button></div>}
 {slots.map(s=><div key={s.id} className={styles.captionRow}><span>{s.name} · {new Date(s.updatedAt).toLocaleString()} · {s.assetCount} media</span><button disabled={busy} onClick={()=>void action('open',s)}>Open</button><button disabled={busy} onClick={()=>void action('delete',s)}>Delete</button></div>)}
 <p className={styles.micro}>Device only. Six explicit saved projects and one recovery draft. Browser storage limits apply. Download finished videos separately.</p></>}</details>
}
