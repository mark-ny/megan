'use client';
import {WorkspaceToolLink,useWorkspaceToolShell} from '@/components/WorkspaceToolShell';
import {useEffect,useMemo,useRef,useState,memo} from 'react';
import {ArrowUpRight,ArrowRight,BrainCircuit,Scale,Zap,RefreshCw,Square,Copy,Check,ShieldCheck,Clock3,Layers,AlertCircle} from 'lucide-react';
import BrandIcon from './BrandIcon';
import dynamic from 'next/dynamic';
const ChatMarkdown=memo(dynamic(()=>import('./ChatMarkdown'),{ssr:false,loading:()=> <span>Formatting response…</span>}));
import {REASONING_MODES,type ReasoningControl,type ReasoningMode} from '@/lib/intelligence/reasoning';
import {FREE_ROUTER,MAX_REPLY_CHARS,readChatEvents,type Provider} from '@/lib/intelligence/protocol';
import {MAX_PROVIDER_KEY_LENGTH,validProviderKey,providerKeyFormatError} from '@/lib/accounts/key-format';
import './ReasoningStudio.css';

type Model={id:string;name:string;provider:Provider;contextLength:number;source:'live-zero-price'|'documented';controls:Partial<Record<ReasoningMode,ReasoningControl>>};
type Catalog={openrouter:Model[];google:Model[];openrouterVerified:boolean;checkedAt?:string};
type Account={user:{id:string;email:string}|null;keys:{openrouter:boolean;google:boolean}};
type Job={prompt:string;provider:Provider;model:string;mode:ReasoningMode};
const MODES={
  fast:{label:'Fast',hint:'A smaller reasoning allowance for straightforward work.',icon:Zap},
  balanced:{label:'Balanced',hint:'More room to evaluate trade-offs and solve problems.',icon:Scale},
  deep:{label:'Deep',hint:'A larger reasoning allowance for difficult, multi-step tasks.',icon:BrainCircuit},
};
const SYSTEM='Deliver a useful, accurate answer with a concise explanation of the important reasons, assumptions, and checks. Make uncertainty explicit; show calculations or verification steps when useful. Do not reveal hidden chain-of-thought or internal thought traces. Do not claim to browse, run tools, or verify facts you did not verify.';
const EXAMPLES=['Compare two architecture choices and give a recommendation','Find edge cases in a payment retry design','Build a realistic 90-day learning plan'];
const EMPTY:Catalog={openrouter:[],google:[],openrouterVerified:false};

export default function ReasoningStudio(){
  const shell=useWorkspaceToolShell();
  const [catalog,setCatalog]=useState<Catalog>(EMPTY),[catalogBusy,setCatalogBusy]=useState(true);
  const [provider,setProvider]=useState<Provider>('openrouter'),[mode,setMode]=useState<ReasoningMode>('balanced'),[model,setModel]=useState(FREE_ROUTER);
  const [localAccount,setAccount]=useState<Account>({user:null,keys:{openrouter:false,google:false}}),[ownerKeys,setOwnerKeys]=useState({openrouter:false,google:false});
  const account=shell?.account??localAccount;
  const [temporaryKey,setTemporaryKey]=useState(''),[googleConsent,setGoogleConsent]=useState(false),[providerFallback,setProviderFallback]=useState(false);
  const [prompt,setPrompt]=useState(''),[answer,setAnswer]=useState(''),[status,setStatus]=useState<'idle'|'routing'|'working'|'complete'|'partial'|'error'|'stopped'>('idle');
  const [notice,setNotice]=useState(''),[actualModel,setActualModel]=useState(''),[actualControl,setActualControl]=useState(''),[elapsed,setElapsed]=useState(0),[lastJob,setLastJob]=useState<Job|null>(null),[copied,setCopied]=useState(false);
  const [busy,setBusy]=useState(false);const abort=useRef<AbortController|null>(null);
  const draftAnswer=useRef('');
  async function refresh(signal?:AbortSignal){
    setCatalogBusy(true);
    try{
      const response=await fetch('/api/reasoning/models',{cache:'no-store',signal});
      if(!response.ok)throw Error();
      const data=await response.json() as Catalog;
      setCatalog(data);
    }catch{if(!signal?.aborted)setCatalog(EMPTY);}
    finally{if(!signal?.aborted)setCatalogBusy(false);}
  }
  useEffect(()=>{
    const controller=new AbortController();void refresh(controller.signal);
    if(!shell)void fetch('/api/account',{cache:'no-store',signal:controller.signal}).then(r=>r.ok?r.json():null).then(a=>{if(a)setAccount(a)}).catch(()=>{});
    void fetch('/api/health',{cache:'no-store',signal:controller.signal}).then(r=>r.ok?r.json():null).then(h=>{if(h?.serverKeys)setOwnerKeys(h.serverKeys)}).catch(()=>{});
    return()=>{controller.abort();abort.current?.abort();};
  },[]);
  const available=useMemo(()=>catalog[provider].filter(m=>m.controls[mode]),[catalog,provider,mode]);
  const active=available.find(m=>m.id===model);
  const auto=provider==='openrouter'&&model===FREE_ROUTER;
  const eligible=auto?catalog.openrouterVerified&&available.length>0:Boolean(active);
  const hasKey=Boolean(temporaryKey.trim()||account.keys[provider]||ownerKeys[provider]);
  const continuationAllowed=Boolean(lastJob&&answer&&answer.length<MAX_REPLY_CHARS-100&&lastJob.model===model&&lastJob.mode===mode&&lastJob.provider===provider&&lastJob.prompt===prompt.trim()&&['partial','stopped','error'].includes(status));
  useEffect(()=>{
    if(provider==='openrouter'){if(model!==FREE_ROUTER&&!available.some(m=>m.id===model))setModel(FREE_ROUTER);}
    else if(!available.some(m=>m.id===model))setModel(available[0]?.id??'');
  },[provider,mode,available,model]);
  const switchProvider=(value:Provider)=>{setProvider(value);setModel(value==='openrouter'?FREE_ROUTER:'');setTemporaryKey('');setGoogleConsent(false);setProviderFallback(false);};
  async function run(more=false){
    if(abort.current)return;
    setNotice('');
    if(!prompt.trim()||prompt.length>30000||!hasKey||!eligible){setNotice('Choose an available model, connect its key, and enter a prompt.');return;}
    const key=temporaryKey.trim();
    if(key&&!validProviderKey(provider,key)){setNotice(providerKeyFormatError(provider));return;}
    if(provider==='google'&&!googleConsent){setNotice('Confirm Google AI Studio billing and quota before this request.');return;}
    if(more&&!continuationAllowed)return;
    const job={prompt:prompt.trim(),provider,model,mode};
    const controller=new AbortController();abort.current=controller;setBusy(true);
    const started=performance.now();
    let flushTimer:ReturnType<typeof setTimeout>|undefined;
    const previous=more?answer:'';
    draftAnswer.current=previous;if(!more)setAnswer('');
    void import('./ChatMarkdown');
    setActualModel('');setActualControl('');setElapsed(0);setLastJob(job);setStatus('routing');
    // Consent is per generation, including a requested continuation. No background calls.
    const allowedGoogle=provider==='google'&&googleConsent;
    setGoogleConsent(false);
    const messages=more?[
      {role:'user',content:job.prompt},{role:'assistant',content:previous},{role:'user',content:'Continue the unfinished answer from its last point without repeating prior text.'},
    ]:[{role:'user',content:job.prompt}];
    try{
      const response=await fetch('/api/chat',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({provider:job.provider,modelId:job.model,routing:auto?'reasoning':'selected',reasoningMode:job.mode,
          messages,systemPrompt:SYSTEM,stream:true,allowFallback:job.provider==='openrouter'&&providerFallback,
          allowGoogle:allowedGoogle,...(key?{apiKey:key}:account.user&&account.keys[job.provider]?{accountId:account.user.id}:{})}),
        signal:controller.signal,cache:'no-store',
      });
      if(!response.ok){const body=await response.json().catch(()=>({}));throw Error(typeof body.error==='string'?body.error.slice(0,350):'Request rejected. Verify model access and quotas.');}
      let finished=false;
      for await(const event of readChatEvents(response.body)){
        if(event.type==='route'){setActualModel(event.modelId);setActualControl(event.reasoningControl??'Provider default');setStatus('working');}
        else if(event.type==='delta'){
          if(draftAnswer.current.length+event.content.length>MAX_REPLY_CHARS)throw Error('Answer exceeded the combined local output safety limit.');
          const wasEmpty=!draftAnswer.current;
          draftAnswer.current+=event.content;
          if(wasEmpty){setAnswer(draftAnswer.current);setStatus('working');}
          else if(!flushTimer)flushTimer=setTimeout(()=>{flushTimer=undefined;if(!controller.signal.aborted)setAnswer(draftAnswer.current);},draftAnswer.current.length>40000?400:draftAnswer.current.length>10000?160:80);
        }else if(event.type==='error')throw Error(event.error);
        else if(event.type==='done'){finished=true;setActualModel(event.modelId);setStatus(event.truncated?'partial':'complete');if(event.truncated)setNotice('The provider reached its output limit. Continue manually if you need more.');}
      }
      if(!finished)throw Error('The provider stream ended before completion.');
    }catch(error){
      if(controller.signal.aborted){setStatus('stopped');setNotice('Stopped. Any visible text is preserved.');}
      else{setStatus(draftAnswer.current?'partial':'error');setNotice(error instanceof Error?error.message:'Request failed. Try again.');}
    }finally{
      if(flushTimer)clearTimeout(flushTimer);
      setAnswer(draftAnswer.current);abort.current=null;setBusy(false);setElapsed(Math.round((performance.now()-started)/100)/10);
    }
  }
  function clear(){setAnswer('');draftAnswer.current='';setLastJob(null);setActualModel('');setActualControl('');setStatus('idle');setNotice('');setElapsed(0)}
  async function copy(){try{await navigator.clipboard.writeText(answer);setCopied(true);setTimeout(()=>setCopied(false),1400)}catch{setNotice('Clipboard permission unavailable. Select and copy the answer instead.');}}
  const phase=busy?(status==='routing'?'Resolving capability':'Generating answer'):status==='complete'?'Complete':status==='partial'?'Partial answer':status==='stopped'?'Stopped':status==='error'?'Request failed':'Ready';
  return <div className="megan-document reasoning-shell">
    <header className="document-nav"><WorkspaceToolLink className="document-brand" href="/"><BrandIcon/> Megan.</WorkspaceToolLink><div className="reasoning-nav"><WorkspaceToolLink href="/workspace" className="document-cta">Workspace <ArrowUpRight size={16}/></WorkspaceToolLink></div></header>
    <main className="reasoning-main">
      <div className="reasoning-kicker"><span><BrainCircuit size={15}/> INTELLIGENCE / REASONING STUDIO</span><span className="reasoning-badge"><span/> {catalog.openrouterVerified?'LIVE MODEL CATALOG':'CATALOG UNVERIFIED'}</span></div>
      <div className="reasoning-heading"><div><h1>Think beyond<br/>the first answer.</h1><p>Choose a supported reasoning depth and work through difficult questions with a clear answer, key assumptions and useful checks.</p></div><div className="reasoning-heading-note"><Layers size={24}/><span>03 MODES<br/>02 PROVIDERS</span></div></div>
      <div className="reasoning-grid" data-workspace-columns>
        <aside className="reasoning-panel reasoning-controls">
          <div className="reasoning-section-heading"><span>01 / Configure</span><button type="button" className="reasoning-icon" onClick={()=>void refresh()} disabled={catalogBusy||busy} aria-label="Refresh reasoning models"><RefreshCw size={15} className={catalogBusy?'spin':''}/></button></div>
          <fieldset disabled={busy}><legend>Provider</legend><div className="reasoning-provider"><button aria-pressed={provider==='openrouter'} onClick={()=>switchProvider('openrouter')}>OpenRouter <small>Zero-price models</small></button><button aria-pressed={provider==='google'} onClick={()=>switchProvider('google')}>Google AI Studio <small>Quota / billing applies</small></button></div></fieldset>
          <fieldset disabled={busy}><legend>Reasoning depth</legend><div className="reasoning-modes">{REASONING_MODES.map(depth=>{const {label,hint,icon:Icon}=MODES[depth];const supported=catalog[provider].some(m=>m.controls[depth]);return <button key={depth} aria-pressed={mode===depth} onClick={()=>setMode(depth)} disabled={!supported||catalogBusy}><Icon size={19}/><div><strong>{label}</strong><small>{supported?hint:'No verified compatible model currently listed.'}</small></div><span className="reasoning-mode-dot"/></button>})}</div></fieldset>
          <fieldset disabled={busy}><legend>Model</legend>{catalogBusy?<p className="reasoning-small">Checking live capabilities…</p>:<select aria-label="Reasoning model" value={model} onChange={e=>setModel(e.target.value)}>
            {provider==='openrouter'&&<option value={FREE_ROUTER}>Auto · verified compatible model</option>}
            {available.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
            {!available.length&&provider==='google'&&<option value="">No supported model</option>}
          </select>}
          {active?<div className="reasoning-model-meta"><span>{active.controls[mode]?.label}</span><span>{Math.round(active.contextLength/1000).toLocaleString()}K context</span></div>:auto?<p className="reasoning-small">Chooses a currently listed zero-price model with sufficient context and the chosen depth; not a speed or quality ranking.</p>:null}
          {provider==='openrouter'&&!catalog.openrouterVerified&&!catalogBusy&&<p className="reasoning-warning"><AlertCircle size={15}/> Live catalog unavailable. Refresh before using a free reasoning model.</p>}
          {provider==='google'&&<p className="reasoning-small">Modes are based on Google's documentation, not verified account access. Model availability and pricing depend on your project.</p>}</fieldset>
          <fieldset disabled={busy}><legend>Connection</legend>
            {account.keys[provider]||ownerKeys[provider]?<p className="reasoning-connection"><ShieldCheck size={16}/> {account.keys[provider]?'Saved account key':'Private server key'} available</p>:null}
            <label className="reasoning-small" htmlFor="reasoning-key">{account.keys[provider]||ownerKeys[provider]?'Optional temporary override':'Provider API key (session only)'}</label>
            <input type="password" id="reasoning-key" autoComplete="off" spellCheck={false} maxLength={MAX_PROVIDER_KEY_LENGTH} value={temporaryKey} onChange={e=>setTemporaryKey(e.target.value)} placeholder={provider==='openrouter'?'sk-or-v1-…':'AQ. or AIza…'}/>
            {provider==='openrouter'?<label className="reasoning-check"><input type="checkbox" checked={providerFallback} onChange={e=>setProviderFallback(e.target.checked)}/> Allow another free endpoint for the same model</label>:<label className="reasoning-check reasoning-consent"><input type="checkbox" checked={googleConsent} onChange={e=>setGoogleConsent(e.target.checked)}/> I confirm my Google AI Studio quota and billing. This generation may incur charges.</label>}
          </fieldset>
        </aside>
        <section className="reasoning-panel reasoning-work">
          <div className="reasoning-section-heading"><span>02 / Ask</span><button className="reasoning-text-button" onClick={()=>{if(!busy){setPrompt('');clear()}}} disabled={busy}>New question</button></div>
          <label htmlFor="reasoning-prompt" className="reasoning-prompt-label">What should we work through?</label>
          <textarea id="reasoning-prompt" rows={6} value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={30000} placeholder="Explain your goal, constraints, and what a useful answer would look like…" disabled={busy}/>
          {!prompt&&<div className="reasoning-examples">{EXAMPLES.map(example=><button key={example} onClick={()=>setPrompt(example)} disabled={busy}>{example}<ArrowRight size={13}/></button>)}</div>}
          <div className="reasoning-ask-actions"><span><Clock3 size={14}/> Deep mode can take longer</span>{busy?<button className="reasoning-secondary" onClick={()=>abort.current?.abort()}><Square size={14}/> Stop</button>:<button className="document-cta" disabled={!prompt.trim()||!eligible||!hasKey||catalogBusy||(provider==='google'&&!googleConsent)} onClick={()=>void run()}><BrainCircuit size={17}/> Reason through <ArrowUpRight size={16}/></button>}</div>
          <div className="reasoning-answer">
            <div className="reasoning-section-heading"><span>03 / Answer</span><div className="reasoning-answer-status"><span className={busy?'reasoning-status-active':''}>{phase}</span>{elapsed>0&&<span>{elapsed}s</span>}{answer&&<button className="reasoning-icon" onClick={()=>void copy()} aria-label="Copy answer">{copied?<Check size={15}/>:<Copy size={15}/>}</button>}</div></div>
            {actualModel&&<div className="reasoning-routed"><span>{actualModel}</span><span>{actualControl}</span></div>}
            {answer?<div className="reasoning-markdown"><ChatMarkdown content={answer}/></div>:<div className="reasoning-empty"><BrainCircuit size={38}/><strong>{busy?'Working through your question…':'An answer with clarity.'}</strong><p>{busy?'Your provider is preparing a response. You can stop at any time.':'The answer will appear here, with useful explanations rather than private internal thought traces.'}</p></div>}
            {notice&&<div role="status" className="reasoning-notice"><AlertCircle size={17}/>{notice}</div>}
            {continuationAllowed&&!busy&&<button disabled={provider==='google'&&!googleConsent} className="reasoning-secondary" onClick={()=>void run(true)}>Continue answer <ArrowRight size={15}/></button>}
          </div>
        </section>
      </div>
      <div className="reasoning-footer-note"><ShieldCheck size={18}/><p>Provider capabilities and rate limits may change. The OpenRouter route verifies zero pricing on each request; it never switches to paid models. Google uses your project and may charge. Reasoning controls are preferences, not guarantees of accuracy, latency or exact token use. This studio does not connect external tools or perform background research.</p></div>
    </main>
    <footer className="document-footer"><span>MEGAN / REASONING STUDIO</span><WorkspaceToolLink href="/privacy">Privacy <ArrowUpRight size={13}/></WorkspaceToolLink></footer>
  </div>;
}
