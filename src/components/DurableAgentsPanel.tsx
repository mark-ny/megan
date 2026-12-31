'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Bot,Play,Pause,Calendar,Trash2,RefreshCw,Download} from 'lucide-react';
import type {Run} from '@/lib/automation/runs';
import {LIMITS} from '@/lib/agents/engine';
import VoiceControls from './VoiceControls';
import WorkflowPanel from './WorkflowPanel';
import AgentCodeSandbox from './AgentCodeSandbox';
import {useVisiblePolling} from './useVisiblePolling';
type State={runs:Run[];schedulerEnabled:boolean;limits:{maxDailyModelSteps:number;maxRuns:number}};
const button='rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm inline-flex gap-2 items-center disabled:opacity-50 disabled:cursor-not-allowed';
const primary='rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] px-3 py-2 text-sm inline-flex gap-2 items-center disabled:opacity-50 disabled:cursor-not-allowed';
const input='w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-sm mt-1';
const terminal=(run:Run)=>['completed','failed','cancelled'].includes(run.snapshot.job.status);
export default function DurableAgentsPanel({accountId,storedModelKey,active:panelActive=true}:{accountId:string;storedModelKey?:boolean;active?:boolean}){
 const [state,setState]=useState<State|null>(null),[goal,setGoal]=useState(''),[context,setContext]=useState(''),[mode,setMode]=useState<'local'|'model'>('local'),[consent,setConsent]=useState(false),[review,setReview]=useState(false),[schedule,setSchedule]=useState(''),[currentId,setCurrentId]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const mounted=useRef(true),running=useRef(''),requestId=useRef(''),currentAccount=useRef(accountId);
 currentAccount.current=accountId;
 const endpoint='/api/account/agent-runs?accountId='+encodeURIComponent(accountId);
 const active=state?.runs.find(r=>r.id===currentId)||state?.runs[0];
 const request=useCallback(async(body?:object)=>{
  const r=await fetch(endpoint,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const d=await r.json();if(!r.ok)throw new Error(typeof d.error==='string'?d.error:'Agent workspace unavailable.');return d;
 },[endpoint]);
 const reload=useCallback(async(showError=true)=>{
  try{
   const data=await request() as State;
   if(mounted.current&&currentAccount.current===accountId)setState(data);
   return data;
  }catch(e){if(mounted.current&&showError&&currentAccount.current===accountId)setError(e instanceof Error?e.message:'Cloud runs unavailable.');return null;}
 },[request,accountId]);
 useEffect(()=>{
  mounted.current=true;setState(null);setGoal('');setContext('');setMode('local');setConsent(false);setReview(false);setSchedule('');setCurrentId('');setBusy('');setError('');running.current='';requestId.current='';
  return()=>{mounted.current=false;running.current='';};
 },[reload]);
 useVisiblePolling(panelActive,5000,reload);
 function replace(run:Run){if(!mounted.current||currentAccount.current!==accountId)return;setState(s=>s?{...s,runs:[run,...s.runs.filter(x=>x.id!==run.id)]}:s);setCurrentId(run.id);}
 async function create(){
  if(!goal.trim()||busy||!state)return;
  if(mode==='model'&&!consent){setError('Confirm sending your supplied context to your model provider.');return;}
  const id=requestId.current||crypto.randomUUID();requestId.current=id;
  setBusy('create');setError('');
  try{
   const time=schedule?new Date(schedule).getTime():null;
   if(schedule&&(!state.schedulerEnabled||mode!=='local'||!Number.isFinite(time)||time!<=Date.now()))throw Error('Choose a future local plan start time.');
   const {run}=await request({action:'create',id,goal:goal.trim(),context,mode,includeApproval:review,dueAt:time});replace(run);requestId.current='';setSchedule('');
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Plan unavailable. Refresh to check before retrying.')}
  finally{if(mounted.current)setBusy('')}
 }
 async function apply(run:Run,action:string,taskId?:string){
  setError('');
  try{
   const fresh=(await reload(false))?.runs.find(x=>x.id===run.id);
   if(!fresh)throw Error('Run no longer exists.');
   const value=await request({action,id:fresh.id,expectedRevision:fresh.revision,...(taskId?{taskId}:{})});
   if(value.run)replace(value.run);else{setCurrentId('');await reload();}
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Run changed, refresh.');await reload(false);}
 }
 async function run(start:Run){
  if(running.current||busy)return;
  if(start.snapshot.job.mode==='model'&&storedModelKey===false){setError('Save your OpenRouter key in Connections before running model drafts.');return;}
  if(start.snapshot.job.mode==='model'&&!consent){setMode('model');setError('Confirm free-model draft processing below before running.');return;}
  running.current=start.id;setBusy('run');setError('');
  let next=start;
  try{
   while(mounted.current&&currentAccount.current===accountId&&running.current===next.id&&!terminal(next)&&next.snapshot.job.status!=='awaiting-approval'){
    const data=await request({action:'advance',id:next.id,expectedRevision:next.revision,...(next.snapshot.job.mode==='model'?{modelConsent:true}:{})});
    if(running.current!==next.id)break;
    const prev=next.revision;next=data.run;replace(next);
    if(next.revision<=prev)break;
    // At most eight steps and no auto retry after a failure/uncertain result.
    if(next.snapshot.job.usedSteps>=LIMITS.maxSteps&&!terminal(next))break;
   }
  }catch(e){if(mounted.current&&running.current===start.id)setError(e instanceof Error?e.message:'Run paused. Refresh before continuing.');}
  finally{if(running.current===start.id)running.current='';if(mounted.current){setBusy('');void reload(false)}}
 }
 function download(value:Run){
  const text=[value.snapshot.job.goal,...value.snapshot.job.tasks.map(t=>t.title+' ('+t.status+')\n'+(t.artifact?.text||t.error||'Pending'))].join('\n\n');
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='megan-agent-drafts.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const hasLease=active?.leaseUntil!=null,leaseActive=hasLease&&active!.leaseUntil!>Date.now();
 const expired=hasLease&&!leaseActive;
 const waiting=active?.snapshot.job.tasks.filter(t=>t.status==='awaiting-approval')||[];
 const retry=active?.snapshot.job.tasks.some(t=>t.error?.startsWith('Interrupted before result'));
 return <section aria-labelledby="durable-agents-title" className="mx-auto w-full max-w-5xl space-y-4 px-3 py-5 sm:px-5">
  <header><p className="text-xs uppercase text-[var(--accent)]">Account workspace / task runner</p><h2 id="durable-agents-title" className="text-xl font-bold mt-2">Persistent agent runs</h2><p className="text-sm text-[var(--muted)] mt-2">Saved across devices. Run now or configure a recurring workflow. Agents prepare drafts, not external actions.</p></header>
  <WorkflowPanel accountId={accountId} storedModelKey={storedModelKey} active={panelActive} onInspect={runId=>{void reload(false).then(()=>setCurrentId(runId))}}/>
  <div className="border border-[var(--line)] rounded-2xl p-4 space-y-3">
    <label className="block text-sm">Goal<textarea className={input} rows={3} maxLength={LIMITS.maxGoal} value={goal} onChange={e=>{setGoal(e.target.value);requestId.current=''}} placeholder="What should the team prepare?"/></label>
    <VoiceControls disabled={!!busy} onTranscript={text=>{setGoal(g=>(g+" "+text).trim().slice(0,LIMITS.maxGoal));requestId.current=''}} textToRead={active?.snapshot.job.tasks.find(t=>t.role==='review')?.artifact?.text}/>
    <label className="block text-sm">Context (optional)<textarea className={input} rows={3} maxLength={LIMITS.maxContext} value={context} onChange={e=>{setContext(e.target.value);requestId.current=''}} placeholder="Relevant facts. Do not paste secrets."/></label>
    <fieldset className="space-y-2"><legend className="text-sm">Run mode</legend><label className="flex gap-2 text-sm"><input type="radio" checked={mode==='local'} onChange={()=>{setMode('local');requestId.current=''}}/> Local deterministic planning (no provider calls)</label>
    <label className="flex gap-2 text-sm"><input type="radio" checked={mode==='model'} onChange={()=>{setMode('model');setSchedule('');requestId.current=''}}/> Free-model specialist drafts (your saved OpenRouter key)</label>{storedModelKey===false&&<p className="text-xs text-[var(--muted)]">Connect OpenRouter in Connections to run model drafts.</p>}</fieldset>
    {mode==='model'&&<label className="text-xs text-[var(--muted)] flex gap-2"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I authorize sending the entered goal, context and prior drafts to OpenRouter. No paid fallback; usage limits and provider terms apply.</label>}
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={review} onChange={e=>{setReview(e.target.checked);requestId.current=''}}/> Include explicit review of a proposed external action (draft preparation only)</label>
    <div className="rounded-xl border border-[var(--line)] p-3"><div className="flex items-center gap-2 text-sm"><Calendar size={16}/> Optional one-time local start</div>
     {state?.schedulerEnabled&&mode==='local'?<><label className="block text-xs mt-2">Start time (your local timezone, next seven days)<input className={input} type="datetime-local" value={schedule} onChange={e=>{setSchedule(e.target.value);requestId.current=''}}/></label><p className="text-xs text-[var(--muted)] mt-1">Each configured scheduler invocation advances at most one due batch. Not a precise alarm or perpetual worker.</p></>:<p className="text-xs text-[var(--muted)] mt-2">{state?.schedulerEnabled?'Scheduled model drafts are disabled; use an explicit manual run.':'Background scheduler is not configured for your account. Manual runs remain available.'}</p>}
    </div>
    <div className="flex flex-wrap gap-2"><button className={primary} type="button" onClick={()=>void create()} disabled={!goal.trim()||!!busy||!state||mode==='model'&&!consent}><Bot size={16}/> {schedule?'Create scheduled plan':'Create saved plan'}</button><button className={button} type="button" onClick={()=>void reload()}><RefreshCw size={16}/> Refresh</button></div>
    <p className="text-xs text-[var(--muted)]">Limits: 30 saved runs · 8 steps/run · 2 parallel steps · 24 reserved free-model steps/account per UTC day.</p>
    {error&&<p role="alert" className="text-sm text-[var(--muted)]">{error}</p>}
  </div>
  {!state&&<p role="status" className="text-sm">Loading saved runs. If unavailable, refresh.</p>}
  {state&&state.runs.length>0&&<div className="space-y-2"><label className="block text-sm">Saved runs<select className={input} value={active?.id||''} onChange={e=>setCurrentId(e.target.value)} disabled={!!busy}>{state.runs.map(r=><option key={r.id} value={r.id}>{r.snapshot.job.goal.slice(0,70)} — {r.snapshot.job.status}</option>)}</select></label></div>}
  {active&&<div className="border border-[var(--line)] rounded-2xl p-4 space-y-3">
   <h3 className="font-semibold break-words">{active.snapshot.job.goal}</h3>
   <p role="status" className="text-xs text-[var(--muted)]">{active.snapshot.job.status} · {active.snapshot.job.usedSteps}/{active.snapshot.job.budget.steps} steps · {active.snapshot.job.tasks.filter(t=>t.status==='succeeded').length}/{active.snapshot.job.tasks.length} drafts ready{leaseActive?' · Batch executing':expired?' · Interrupted lease':''}{active.snapshot.dueAt?' · Scheduled '+new Date(active.snapshot.dueAt).toLocaleString():''}</p>
   <div className="flex flex-wrap gap-2">
    {!terminal(active)&&!hasLease&&!waiting.length&&<button type="button" className={primary} disabled={!!busy} onClick={()=>void run(active)}><Play size={16}/> Run / continue</button>}
    {expired&&<button type="button" className={button} onClick={()=>void apply(active,'recover')}><RefreshCw size={16}/> Recover checkpoint</button>}
    {retry&&!hasLease&&<button type="button" className={button} onClick={()=>void apply(active,'retry')}>Retry interrupted tasks</button>}
    {!terminal(active)&&<button type="button" className={button} onClick={()=>{running.current='';void apply(active,'cancel')}}><Pause size={16}/> Cancel</button>}
    <button type="button" className={button} onClick={()=>download(active)}><Download size={16}/> Export drafts</button>
    {(terminal(active)||active.snapshot.job.status==='ready')&&!hasLease&&<button type="button" className={button} onClick={()=>{if(confirm('Delete this saved run and its drafts?'))void apply(active,'delete')}}><Trash2 size={16}/> Delete</button>}
   </div>
   {waiting.map(t=><div key={t.id} className="rounded-xl border border-[var(--line)] p-3"><p className="text-sm">Review only: {t.title}. Approval records permission to prepare a draft; no send, publish, deploy or spending.</p><div className="flex gap-2 mt-2"><button className={button} onClick={()=>void apply(active,'approve',t.id)}>Approve preparation</button><button className={button} onClick={()=>void apply(active,'decline',t.id)}>Decline</button></div></div>)}
   {active.snapshot.job.tasks.map(task=><details className="rounded-xl border border-[var(--line)] p-3" key={task.id}><summary className="text-sm cursor-pointer">{task.title} — {task.status}</summary><div className="text-xs mt-2 text-[var(--muted)]">{task.dependsOn.length?'After '+task.dependsOn.join(', '):'No prerequisites'}</div>{task.error&&<p className="text-sm mt-2">{task.error}</p>}{task.artifact&&<><pre className="text-sm whitespace-pre-wrap break-words mt-2">{task.artifact.text}</pre><ul className="text-xs text-[var(--muted)] mt-2">{task.artifact.evidence.map((e,i)=><li key={i}>{e.label}</li>)}</ul>{task.role==='coding'&&<AgentCodeSandbox key={task.id+task.artifact.text} draft={task.artifact.text} completed={active.snapshot.job.status==='completed'&&task.status==='succeeded'&&task.artifact.kind==='model-draft'&&task.artifact.text.length<LIMITS.maxResult}/>}</>}</details>)}
  </div>}
  <p className="text-xs text-[var(--muted)]">Closing the tab stops launching new manual batches; server checkpoints remain available. A cancelled in-flight provider request may already have run; late results cannot replace the cancelled state. Free-model drafts remain unverified.</p>
 </section>;
}
