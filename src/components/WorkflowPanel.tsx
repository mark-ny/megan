'use client';
import {useEffect,useRef,useState,useCallback} from 'react';
import {useVisiblePolling} from './useVisiblePolling';
import {CalendarClock,Play,Pause,Trash2,RefreshCw,CheckCircle2} from 'lucide-react';
import type {Workflow,Cadence} from '@/lib/automation/workflows';
const btn='inline-flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm disabled:opacity-50 disabled:cursor-not-allowed';
const input='w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-sm mt-1';
type List={workflows:Workflow[];schedulerReady:boolean;maxWorkflows:number;maxOccurrences:number};
export default function WorkflowPanel({accountId,storedModelKey,onInspect,active:panelActive=true}:{accountId:string;storedModelKey?:boolean;onInspect?:(runId:string)=>void;active?:boolean}){
 const [list,setList]=useState<List|null>(null),[goal,setGoal]=useState(''),[context,setContext]=useState(''),[mode,setMode]=useState<'local'|'model'>('local'),[cadence,setCadence]=useState<Cadence>('daily'),[start,setStart]=useState(''),[maxRuns,setMaxRuns]=useState(7),[enabled,setEnabled]=useState(true),[consent,setConsent]=useState(false),[approval,setApproval]=useState(false),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const mounted=useRef(false),requestId=useRef(''),latest=useRef(accountId);latest.current=accountId;
 const endpoint='/api/account/workflows?accountId='+encodeURIComponent(accountId);
 const req=useCallback(async(body?:object)=>{
  const r=await fetch(endpoint,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await r.json();if(!r.ok)throw Error(typeof data.error==='string'?data.error:'Workflow workspace unavailable.');return data;
 },[endpoint]);
 const reload=useCallback(async(notify=true)=>{
  try{const data=await req();if(!data||!Array.isArray(data.workflows)||typeof data.schedulerReady!=='boolean'||data.workflows.some((w:Workflow)=>!w||typeof w.id!=='string'||!w.snapshot||!Array.isArray(w.snapshot.history)))throw Error('Workflow service returned an invalid response; saved agent runs are still available. Refresh workflows to retry.');if(mounted.current&&latest.current===accountId)setList(data);return data as List}
  catch(e){if(notify&&mounted.current&&latest.current===accountId)setError(e instanceof Error?e.message:'Workflow list unavailable.');return null}
 },[req,accountId]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[reload]);
 useVisiblePolling(panelActive,7000,reload);
 function change(){requestId.current=''}
 async function create(){
  if(busy||!list||!goal.trim())return;
  if(mode==='model'&&!consent){setError('Confirm free-model data processing.');return}
  const date=start?new Date(start).getTime():Date.now()+5000;
  const id=requestId.current||crypto.randomUUID();requestId.current=id;
  setBusy('create');setError('');
  try{await req({action:'create',id,goal,context,mode,cadence,startAt:date,maxRuns:cadence==='once'?1:maxRuns,enabled:enabled&&list.schedulerReady&&!(mode==='model'&&storedModelKey===false),includeApproval:approval,modelConsent:mode==='model'&&consent});if(mounted.current){requestId.current='';setGoal('');setContext('');await reload()}}
  catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Could not save workflow. Refresh before retrying.')}
  finally{if(mounted.current)setBusy('')}
 }
 async function action(row:Workflow,act:'enable'|'pause'|'run-now'|'delete'){
  if(busy&&act!=='pause')return;
  if(act==='delete'&&!confirm('Delete this paused workflow? Past runs remain in Agents.'))return;
  if(row.snapshot.mode==='model'&&['enable','run-now'].includes(act)){
   if(storedModelKey===false){setError('Saved OpenRouter key is required. Open Connections.');return}
   if(!confirm(act==='enable'?'Allow this workflow to send its goal, context, and prior drafts to OpenRouter on scheduled runs for 30 days, using free models only?':'Allow this run to send its goal, context and prior drafts to OpenRouter using free models only?'))return;
  }
  if(act!=='pause')setBusy(row.id);setError('');
  try{
   const data=await reload(false),fresh=data?.workflows.find(x=>x.id===row.id);
   if(!fresh)throw Error('Workflow changed. Refresh.');
   await req({action:act,id:row.id,expectedRevision:fresh.revision,modelConsent:row.snapshot.mode==='model'&&['enable','run-now'].includes(act)});
   await reload();
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Workflow operation interrupted.')}
  finally{if(mounted.current&&act!=='pause')setBusy('')}
 }
 return <section aria-label="Scheduled tasks and autonomous workflows" className="rounded-2xl border border-[var(--line)] p-4 space-y-4">
  <header className="space-y-2"><h3 className="font-semibold flex gap-2 items-center"><CalendarClock size={18}/> Scheduled tasks & autonomous workflows</h3>
   <p className="text-xs text-[var(--muted)]">Recurring specialist drafts use durable checkpoints. No autonomous publishing, messages, purchases, deployment or arbitrary code execution.</p>
   {list?.schedulerReady?<p className="text-xs text-[var(--muted)]">Background scheduler configured. It checks due tasks once daily, approximately 05:00–05:59 UTC. This is a best-effort window, not an exact alarm. Long model runs can span several daily checks.</p>:<p role="status" className="text-xs text-[var(--muted)]">{list?'Background scheduler is not configured. Save paused workflows and use Run now.':'Checking scheduler availability…'}</p>}
  </header>
  <div className="space-y-3">
   <label className="block text-sm">Workflow goal<textarea className={input} value={goal} onChange={e=>{setGoal(e.target.value);change()}} maxLength={1200} rows={2} placeholder="Prepare a weekly campaign plan, review an idea…"/></label>
   <label className="block text-sm">Workflow context<textarea className={input} value={context} onChange={e=>{setContext(e.target.value);change()}} maxLength={4000} rows={2} placeholder="Relevant user-provided facts. No secrets."/></label>
   <label className="block text-sm">Workflow mode<select className={input} value={mode} onChange={e=>{setMode(e.target.value as 'model'|'local');setConsent(false);change()}}><option value="local">Local planning (no provider calls)</option><option value="model">Free-model drafts (saved OpenRouter key)</option></select></label>
   {mode==='model'&&<><label className="text-xs flex gap-2 text-[var(--muted)]"><input type="checkbox" checked={consent} onChange={e=>{setConsent(e.target.checked);change()}}/> Authorize sending this workflow goal, context and prior drafts to OpenRouter, free-model only, for at most 30 days. Revoke by pausing. No paid fallback.</label>{storedModelKey===false&&<p className="text-xs text-[var(--muted)]">Save an OpenRouter key in Connections before enabling.</p>}</>}
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="block text-sm">Repeat<select className={input} value={cadence} onChange={e=>{setCadence(e.target.value as Cadence);change()}}><option value="once">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
    <label className="block text-sm">Earliest start (local time)<input type="datetime-local" className={input} value={start} onChange={e=>{setStart(e.target.value);change()}}/></label>
   </div>
   {cadence!=='once'&&<label className="block text-sm">Total occurrences (1–14)<input type="number" min={1} max={14} value={maxRuns} className={input} onChange={e=>{setMaxRuns(Number(e.target.value));change()}}/></label>}
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={approval} onChange={e=>{setApproval(e.target.checked);change()}}/> Pause for review of proposed actions before recording approval</label>
   <label className="flex gap-2 text-sm"><input type="checkbox" disabled={!list?.schedulerReady||mode==='model'&&storedModelKey===false} checked={Boolean(list?.schedulerReady&&enabled&&!(mode==='model'&&storedModelKey===false))} onChange={e=>{setEnabled(e.target.checked);change()}}/> Enable recurring background runs</label>
   <button type="button" className={btn} onClick={()=>void create()} disabled={!!busy||!list||!goal.trim()||mode==='model'&&!consent}>Save workflow</button>
   <button type="button" className={btn} onClick={()=>void reload()}><RefreshCw size={15}/> Refresh workflows</button>
   {error&&<p role="alert" className="text-xs text-[var(--muted)]">{error}</p>}
  </div>
  <div className="space-y-3">
   {!list?.workflows.length&&list&&<p className="text-xs text-[var(--muted)]">No scheduled workflows yet.</p>}
   {list?.workflows.map(row=>{
    const s=row.snapshot,active=(row.leaseUntil??0)>Date.now(),complete=!s.activeRun&&s.usedRuns>=s.maxRuns;
    return <article key={row.id} className="rounded-xl border border-[var(--line)] p-3 space-y-2">
     <h4 className="text-sm font-semibold break-words">{s.goal}</h4>
     <p className="text-xs text-[var(--muted)]">{s.enabled?'Enabled':complete?'Finished':'Paused'} · {s.cadence} · {s.mode==='local'?'Local':'Free-model'} · {s.usedRuns}/{s.maxRuns} occurrences {active?' · Executing':''}</p>
     {s.nextDue!==null&&s.enabled&&<p className="text-xs">Next eligible: {new Date(s.nextDue).toLocaleString()}</p>}
     {s.mode==='model'&&s.consentUntil&&<p className="text-xs text-[var(--muted)]">Standing processing consent expires {new Date(s.consentUntil).toLocaleString()}</p>}
     {s.notice&&<p role="status" className="text-xs text-[var(--muted)] break-words">{s.notice}</p>}
     <div className="flex gap-2 flex-wrap">
      {!complete&&<button type="button" className={btn} disabled={!!busy||active} onClick={()=>void action(row,'run-now')}><Play size={15}/> Run now / continue</button>}
      {s.enabled?<button type="button" className={btn} onClick={()=>void action(row,'pause')}><Pause size={15}/> Pause workflow</button>:!complete&&<button type="button" className={btn} disabled={!list.schedulerReady||active||!!busy} onClick={()=>void action(row,'enable')}><CheckCircle2 size={15}/> Enable workflow</button>}
      {!s.enabled&&<button type="button" className={btn} disabled={active||!!busy} onClick={()=>void action(row,'delete')}><Trash2 size={15}/> Delete workflow</button>}
     </div>
     {s.history.length>0&&<details><summary className="text-xs cursor-pointer">Activity and checkpoints ({s.history.length})</summary><ul className="mt-2 space-y-2">{s.history.map((event,i)=><li key={event.at+'-'+i} className="text-xs break-words">{new Date(event.at).toLocaleString()} · {event.status} · {event.note} {event.runId&&onInspect&&<button type="button" className="underline" onClick={()=>onInspect(event.runId)}>Inspect run</button>}</li>)}</ul></details>}
    </article>
   })}
  </div>
  <p className="text-xs text-[var(--muted)]">Up to 10 workflows/account and 14 occurrences each. Missed intervals are skipped; no billing fallback. Pause revokes future dispatch; an already submitted bounded request may still finish. Completed drafts stay in Agents.</p>
 </section>;
}
