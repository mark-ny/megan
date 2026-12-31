'use client';
import { useEffect, useRef, useState } from 'react';
import DurableAgentsPanel from './DurableAgentsPanel';
import { Bot, CheckCircle2, Circle, Code2, Download, Loader2, Megaphone, Palette, Play, Search, ShieldCheck, StopCircle, Workflow, XCircle } from 'lucide-react';
import {
  cancel, decideApproval, dependencyContext, dispatch, LIMITS, localArtifact, makePlan, resolve, restoreSession, start,
  type Artifact, type Job, type AgentTask, type RunMode, type Role
} from '@/lib/agents/engine';

const STORAGE_KEY='megan-agents-v1';
const roleIcons={research:Search,coding:Code2,marketing:Megaphone,creative:Palette,review:ShieldCheck};
const roleLabels:Record<Role,string>={research:'Research',coding:'Coding',marketing:'Marketing',creative:'Creative',review:'Review'};
const statusLabels:Record<string,string>={
  ready:'Ready to run',running:'Running', 'awaiting-approval':'Approval needed',completed:'Drafts complete',failed:'Stopped with issues',cancelled:'Cancelled',
  pending:'Queued',succeeded:'Draft ready',blocked:'Blocked',rejected:'Declined'
};
const box='rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5';
const button='inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed';
const primary=button+' border-transparent bg-[var(--accent)] text-[var(--accent-ink)]';
const secondary=button+' border-[var(--line)] bg-[var(--surface)] text-[var(--text)]';
const inputClass='mt-2 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--muted)]';

function TaskCard({task,job,onDecision}:{task:AgentTask;job:Job;onDecision:(id:string,approve:boolean)=>void}) {
  const Icon=roleIcons[task.role];
  return (
    <article className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 sm:p-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"><Icon size={20}/></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-[var(--muted)]">{roleLabels[task.role]}</span><span className="rounded-full border border-[var(--line)] px-2 py-0.5 text-xs text-[var(--muted)]">{statusLabels[task.status]||task.status}</span></div>
          <h4 className="mt-1 text-sm font-semibold">{task.title}</h4>
          <p className="mt-1 break-words text-xs text-[var(--muted)]">{task.dependsOn.length?'After: '+task.dependsOn.map(id=>job.tasks.find(t=>t.id===id)?.title||id).join(', '):'Can begin immediately'}</p>
        </div>
        <span className={task.status==='succeeded'?'text-[var(--accent)]':'text-[var(--muted)]'} aria-hidden="true">
          {task.status==='running'?<Loader2 size={19} className="animate-spin motion-reduce:animate-none"/>:task.status==='succeeded'?<CheckCircle2 size={19}/>:['failed','cancelled','rejected','blocked'].includes(task.status)?<XCircle size={19}/>:<Circle size={18}/>}
        </span>
      </div>
      {task.status==='awaiting-approval'&&<div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3">
        <p className="text-sm font-semibold">Before this external action</p>
        <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">Goal: {job.goal}. Approval records permission to prepare only. No connector can send, publish, deploy, spend, or schedule this task.</p>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>onDecision(task.id,true)} className={primary}>Approve preparation</button><button type="button" onClick={()=>onDecision(task.id,false)} className={secondary}>Decline</button></div>
      </div>}
      {task.error&&<p role="status" className="mt-3 break-words text-xs text-[var(--muted)]">{task.error}</p>}
      {task.artifact&&<details className="mt-3 border-t border-[var(--line)] pt-3">
        <summary className="cursor-pointer text-sm font-semibold">View {task.artifact.kind==='approval-record'?'approval record':task.artifact.kind==='model-draft'?'model draft':'planning artifact'}</summary>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">{task.artifact.text}</p>
        <div className="mt-3 text-xs text-[var(--muted)]"><strong>Evidence and provenance</strong><ul className="mt-1 list-inside list-disc space-y-1">{task.artifact.evidence.map((e,i)=><li key={i}>{e.label}</li>)}</ul></div>
      </details>}
    </article>
  );
}

export default function AgentsPanel(props:{sessionPersistence?:boolean;accountId?:string;storedModelKey?:boolean;active?:boolean}={}){
 return props.accountId?<DurableAgentsPanel key={props.accountId} accountId={props.accountId} storedModelKey={props.storedModelKey} active={props.active}/>:<SessionAgentsPanel {...props}/>;
}
function SessionAgentsPanel({sessionPersistence=true,accountId}:{sessionPersistence?:boolean;accountId?:string}={}){
  const [goal,setGoal]=useState(''),[context,setContext]=useState(''),[mode,setMode]=useState<RunMode>('local');
  const [gate,setGate]=useState(false),[apiKey,setApiKey]=useState('');
  const [job,setJob]=useState<Job|null>(null),[notice,setNotice]=useState('');
  const latest=useRef<Job|null>(null),active=useRef<AbortController|null>(null);
  const mounted=useRef(false);
  const persistence=useRef(sessionPersistence);
  function put(next:Job|null){
    latest.current=next;
    if(mounted.current) setJob(next);
    try{if(persistence.current){if(next)sessionStorage.setItem(STORAGE_KEY,JSON.stringify(next));else sessionStorage.removeItem(STORAGE_KEY)}}catch{/* private browsing */}
  }
  useEffect(()=>{
    mounted.current=true;
    try {
      const restored=persistence.current&&!latest.current?restoreSession(sessionStorage.getItem(STORAGE_KEY)):null;
      if(restored){
        latest.current=restored;setJob(restored);setGoal(restored.goal);setContext(restored.context);setMode(restored.mode);
        if(restored.status==='cancelled') setNotice('Interrupted or cancelled runs do not restart automatically. Create a new plan to continue.');
      }
    }catch{/* blocked storage */}
    return ()=>{mounted.current=false;active.current?.abort();active.current=null;if(persistence.current&&(latest.current?.status==='running'||latest.current?.status==='awaiting-approval')){try{sessionStorage.setItem(STORAGE_KEY,JSON.stringify(cancel(latest.current)))}catch{/* no storage */}}};
  },[]);
  useEffect(()=>{
    persistence.current=sessionPersistence;
    if(!sessionPersistence||latest.current)return;
    try {
      const restored=restoreSession(sessionStorage.getItem(STORAGE_KEY));
      if(restored){latest.current=restored;setJob(restored);setGoal(restored.goal);setContext(restored.context);setMode(restored.mode)}
    }catch{/* blocked storage */}
  },[sessionPersistence]);
  function createPlan(){
    if(active.current) return;
    try{
      put(makePlan({goal,context,mode,includeApproval:gate}));setNotice('Plan created. Review the tasks before starting.');
    }catch(e){setNotice(e instanceof Error?e.message:'Unable to create plan.');}
  }
  async function execute(task:AgentTask,snapshot:Job,signal:AbortSignal,key:string):Promise<Artifact>{
    if(signal.aborted)throw new Error('Task cancelled.');
    if(task.requiresApproval||snapshot.mode==='local') return localArtifact(task,snapshot);
    const remaining=snapshot.budget.durationMs-(Date.now()-(snapshot.startedAt??Date.now()));
    if(remaining<=0) throw new Error('Run time budget exhausted.');
    const taskSignal=AbortSignal.any([signal,AbortSignal.timeout(Math.min(25000,remaining))]);
    const response=await fetch('/api/agents/draft',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({role:task.role,goal:snapshot.goal,context:snapshot.context,dependencies:dependencyContext(snapshot,task),apiKey:key,accountId}),signal:taskSignal
    });
    const data=await response.json().catch(()=>null);
    if(!response.ok||typeof data?.text!=='string')throw new Error(typeof data?.error==='string'?data.error:'Unable to obtain a model draft.');
    return {title:task.title,kind:'model-draft',text:data.text,evidence:[
      {kind:'user-input',label:'Goal and context supplied by you'},
      ...task.dependsOn.map(id=>({kind:'dependency-output' as const,label:snapshot.tasks.find(t=>t.id===id)?.title||id})),
      {kind:'model-draft',label:'OpenRouter free-model draft; not independently verified'}
    ]};
  }
  async function run(from:Job){
    if(active.current || !['ready','running','awaiting-approval'].includes(from.status)) return;
    const key=apiKey.trim();
    if(from.mode==='model'&&!accountId&&!/^sk-or-v1-[A-Za-z0-9_-]{24,200}$/.test(key)){
      setNotice('Enter your own OpenRouter API key for this run, or create a local-only plan.');return;
    }
    const controller=new AbortController();active.current=controller;
    put(from.status==='ready'?start(from):from);setNotice('');
    try {
      while(active.current===controller && !controller.signal.aborted){
        const current=latest.current!;
        const dispatched=dispatch(current);put(dispatched.job);
        if(!dispatched.tasks.length)break;
        // Yield to let the browser display Running and allow immediate cancellation.
        await new Promise(r=>setTimeout(r,100));
        if(controller.signal.aborted||active.current!==controller)break;
        const snapshot=dispatched.job;
        await Promise.all(dispatched.tasks.map(async task=>{
          let output:Artifact|Error;
          try{output=await execute(task,snapshot,controller.signal,key)}
          catch(e){output=e instanceof Error?e:new Error('Task failed.')}
          if(controller.signal.aborted||active.current!==controller||latest.current?.id!==snapshot.id)return;
          put(resolve(latest.current,task.id,output));
        }));
        if(!latest.current||['completed','failed','cancelled'].includes(latest.current.status))break;
      }
      if(!controller.signal.aborted && mounted.current && latest.current){
        setNotice(latest.current.status==='completed'?'Drafts ready for your review. No external action was executed.':latest.current.status==='awaiting-approval'?'Run paused for your decision.':latest.current.status==='failed'?'Run stopped. Review failed or blocked tasks below.':'Run paused.');
      }
    }finally{if(active.current===controller)active.current=null}
  }
  function stop(){
    active.current?.abort();active.current=null;
    if(latest.current)put(cancel(latest.current));setNotice('Run cancelled. Completed drafts are retained; no new tasks will start.');
  }
  function onDecision(id:string,approve:boolean){
    if(!latest.current||active.current)return;
    const next=decideApproval(latest.current,id,approve);put(next);
    if(approve)void run(next);else setNotice('External action declined. Nothing was sent or executed.');
  }
  function exportDrafts(){
    if(!job)return;
    const lines=['Megan task run', 'Goal: '+job.goal,'Status: '+job.status,'Mode: '+job.mode,'External execution: disabled','',...job.tasks.map(t=>[t.title+' ('+t.status+')',t.artifact?.text||t.error||'No artifact yet',...(t.artifact?.evidence.map(e=>'- '+e.label)||[])].join('\n'))];
    const url=URL.createObjectURL(new Blob([lines.join('\n\n')],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='megan-agent-drafts.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const busy=job?.status==='running';
  const awaiting=job?.status==='awaiting-approval';
  return <section aria-labelledby="agents-title" className="mx-auto w-full max-w-5xl space-y-5 px-3 py-4 sm:px-5">
    <header className="flex items-start gap-3">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"><Workflow size={25}/></div>
      <div><p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">Agent workspace</p><h2 id="agents-title" className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">One goal. Specialist drafts.</h2><p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--muted)]">Plan a bounded team workflow, review its work and approve any proposed external action. Local planning requires no AI key; model-assisted drafts use your own free-model key.</p></div>
    </header>
    <div className={box}>
      <label htmlFor="agent-goal" className="text-sm font-semibold">What should the team work on?</label>
      <textarea id="agent-goal" className={inputClass} rows={3} value={goal} onChange={e=>setGoal(e.target.value)} maxLength={LIMITS.maxGoal} disabled={busy||awaiting} placeholder="e.g. Plan a website redesign for a local service business"/>
      <label htmlFor="agent-context" className="mt-4 block text-sm font-semibold">Context <span className="font-normal text-[var(--muted)]">(optional)</span></label>
      <textarea id="agent-context" className={inputClass} rows={3} value={context} onChange={e=>setContext(e.target.value)} maxLength={LIMITS.maxContext} disabled={busy||awaiting} placeholder="Relevant facts, constraints and sources you have already verified. Do not paste secrets."/>
      <fieldset className="mt-4"><legend className="text-sm font-semibold">Run mode</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {(['local','model'] as const).map(m=><label key={m} className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-sm"><input type="radio" name="agent-mode" value={m} checked={mode===m} onChange={()=>setMode(m)} disabled={busy||awaiting} className="mt-1 accent-[var(--accent)]"/><span><strong>{m==='local'?'Local planning':'Free-model drafts'}</strong><span className="mt-1 block text-xs text-[var(--muted)]">{m==='local'?'Deterministic planning artifacts; no internet or AI calls.':'Up to eight bounded steps; supplied context goes to OpenRouter free-model routing. Drafts are unverified.'}</span></span></label>)}
        </div>
      </fieldset>
      {mode==='model'&&<div className="mt-4"><label htmlFor="agent-key" className="text-sm font-semibold">Your OpenRouter API key {accountId&&<span>(saved account key available)</span>}</label><input id="agent-key" type="password" autoComplete="off" value={apiKey} onChange={e=>setApiKey(e.target.value)} disabled={busy} className={inputClass} placeholder="sk-or-v1-…"/><p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">Your key is held in memory only and sent to OpenRouter through Megan when you start. No shared key, no paid-model fallback. Free provider limits still apply.</p></div>}
      <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={gate} onChange={e=>setGate(e.target.checked)} disabled={busy||awaiting} className="mt-1 accent-[var(--accent)]"/> Include explicit review of a proposed external action</label>
      <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={createPlan} disabled={!goal.trim()||busy||awaiting} className={primary}><Bot size={17}/> Create team plan</button>{job?.status==='ready'&&<button type="button" onClick={()=>void run(job)} className={secondary}><Play size={16}/> Run reviewed plan</button>}{(busy||awaiting)&&<button type="button" onClick={stop} className={secondary}><StopCircle size={17}/> Cancel run</button>}</div>
      {notice&&<p role="status" aria-live="polite" className="mt-3 text-xs leading-relaxed text-[var(--muted)]">{notice}</p>}
    </div>
    {job&&<div className={box}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold text-[var(--muted)]">Current plan</p><h3 className="mt-1 break-words text-lg font-semibold">{job.goal}</h3><p className="mt-1 text-xs text-[var(--muted)]">{statusLabels[job.status]} · {job.usedSteps}/{job.budget.steps} steps · Up to {job.budget.concurrency} concurrent tasks · Manual only</p></div><button type="button" onClick={exportDrafts} className={secondary}><Download size={16}/> Export drafts</button></div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-[var(--surface)]" role="progressbar" aria-label="Completed tasks" aria-valuemin={0} aria-valuemax={job.tasks.length} aria-valuenow={job.tasks.filter(t=>t.status==='succeeded').length}><div className="h-full rounded-full bg-[var(--accent)]" style={{width:((job.tasks.filter(t=>t.status==='succeeded').length/job.tasks.length)*100)+'%'}}/></div>
      <div className="mt-5 space-y-3">{job.tasks.map(t=><TaskCard key={t.id} task={t} job={job} onDecision={onDecision}/>)}</div>
    </div>}
    <footer className="flex items-start gap-2 text-xs leading-relaxed text-[var(--muted)]"><ShieldCheck className="mt-0.5 shrink-0" size={16}/><span>This workspace keeps one task run in {sessionPersistence?'your browser tab session':'page memory only'}. It cannot continue after the page is closed, execute code, browse the internet, send messages or modify third-party systems. Model drafts may be incorrect. Review every deliverable before use.</span></footer>
  </section>;
}
