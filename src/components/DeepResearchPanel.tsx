'use client';
import {WorkspaceToolLink,useWorkspaceToolShell} from '@/components/WorkspaceToolShell';
import {useEffect,useRef,useState} from 'react';
import {suggestQueries,validateResearchPlan,type DeepResearchEvent,type ResearchCoverage,type ResearchSource,type ResearchSynthesis} from '@/lib/tools/deep-research';
import {textReportHtml} from '@/lib/tools/data';
import styles from '@/app/intelligence-tools/tools.module.css';
type Props={account:{user:{id:string}|null;keys:{openrouter:boolean;tavily:boolean}}|null};
function download(name:string,text:string,mime:string){const url=URL.createObjectURL(new Blob([text],{type:mime}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export default function DeepResearchPanel({account}:Props){
 const [question,setQuestion]=useState(''),[queries,setQueries]=useState<string[]>([]),[consent,setConsent]=useState(false),[modelConsent,setModelConsent]=useState(false),[model,setModel]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState(''),[sources,setSources]=useState<ResearchSource[]>([]),[coverage,setCoverage]=useState<ResearchCoverage|null>(null),[synthesis,setSynthesis]=useState<ResearchSynthesis|null>(null),[log,setLog]=useState<string[]>([]),[copied,setCopied]=useState(false),[reportQuestion,setReportQuestion]=useState('');
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 let valid=false;
 try{validateResearchPlan(question.trim(),queries.map(q=>q.trim()).filter(Boolean),queries.filter(q=>q.trim()).length+1);valid=true;}catch{}
 function resetConsent(){setConsent(false);setModelConsent(false);}
 function plan(){setError('');resetConsent();try{setQueries(suggestQueries(question));setStatus('Review the editable plan before searching.');}catch(e){setError(e instanceof Error?e.message:'Invalid question.');}}
 async function run(){
  if(busy||!account?.user||!account.keys.tavily||!valid||!consent||model&&(!modelConsent||!account.keys.openrouter))return;
  const planned=queries.map(q=>q.trim()).filter(Boolean);const c=new AbortController();controller.current=c;setBusy(true);setReportQuestion(question.trim());setError('');setSources([]);setSynthesis(null);setCoverage(null);setLog([]);setCopied(false);resetConsent();setStatus('Starting approved research…');
  try{
   const r=await fetch('/api/tools/deep-research',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId:account.user.id,question:question.trim(),queries:planned,creditBudget:planned.length+1,consent:true,synthesize:model,synthesisConsent:model}),signal:c.signal});
   if(!r.ok){const data=await r.json();throw Error(data.error||'Research request failed.');}
   if(!r.body)throw Error('No research stream.');
   const reader=r.body.getReader(),decoder=new TextDecoder();let buffer='',done=false;const completed:ResearchSource[]=[];
   try{while(true){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});if(buffer.length>300_000)throw Error('Research response exceeded size limit.');let pos;
    while((pos=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,pos);buffer=buffer.slice(pos+1);if(!line)continue;const e=JSON.parse(line) as DeepResearchEvent;
     if(e.kind==='searching'){setLog(old=>[...old,(e.phase==='follow-up'?'Follow-up: ':'Search: ')+e.query]);setStatus(e.phase==='follow-up'?'Checking evidence gaps…':'Collecting sources…');}
     if(e.kind==='result'){// Incremental evidence retained even if cancelled, using deterministic dedup.
       for(const s of e.evidence.sources)if(!completed.some(x=>x.url===s.url)&&completed.length<16)completed.push({...s,id:completed.length+1,checkedAt:e.evidence.checkedAt,queryIndexes:[e.index]});
       setSources([...completed]);
     }
     if(e.kind==='failure')setLog(old=>[...old,e.message]);
     if(e.kind==='coverage'){setCoverage(e.coverage);setLog(old=>[...old,e.coverage.reason]);}
     if(e.kind==='sources')setSources(e.sources);
     if(e.kind==='synthesizing')setStatus('Synthesizing evidence with a verified free text model…');
     if(e.kind==='synthesis')setSynthesis(e.synthesis);
     if(e.kind==='done'){done=true;setStatus((e.status==='complete'?'Research complete':e.status==='partial'?'Research partially complete':'No usable evidence')+' · '+e.completed+'/'+e.attempted+' queries returned evidence.'+(e.notice?' '+e.notice:''));}
    }
   }if(!done)throw Error('Research stopped before completion. Available evidence is retained.');}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  }catch(e){setError(c.signal.aborted?'Stopped. Requests already sent may count toward quota; available evidence is retained.':e instanceof Error?e.message:'Research failed.');setStatus('Incomplete research');}finally{controller.current=null;setBusy(false);}
 }
 function report(){
  return ['# '+(reportQuestion||question),'',status,'',...(synthesis?['## '+(synthesis.modelId?'AI evidence synthesis':'Extractive evidence digest'),...synthesis.claims.map(s=>'- '+s.text+' '+s.sourceIds.map(n=>'[S'+n+']').join(' ')),'','## Limitations',...synthesis.limitations.map(s=>'- '+s)]:[]),'','## Sources',...sources.map(s=>'[S'+s.id+'] '+s.title+'\n'+s.url+'\nRetrieved '+s.checkedAt+'\n'+s.excerpt),'','## Steps',...log].join('\n\n');
 }
 return <section className={styles.panel}><h2>Deep research</h2><p>Start with a public question, approve a plan, collect independent evidence, check coverage, run one adaptive follow-up and build a cited report. Basic Tavily searches use one credit each. Your free plan and pay-as-you-go settings must be correct; no paid fallback is attempted.</p>
 {!account?.user||!account.keys.tavily?<p><WorkspaceToolLink href="/workspace?connections=1">Sign in and save a free-plan Tavily key in Connections.</WorkspaceToolLink></p>:null}
 <label>Public research question<textarea rows={3} maxLength={500} disabled={busy} value={question} onChange={e=>{setQuestion(e.target.value);setQueries([]);resetConsent();}} placeholder="Compare verified capabilities of two frameworks"/></label><button disabled={busy||!question.trim()} onClick={plan}>Create research plan</button>
 {queries.length>0&&<><p>Edit the initial queries below. The follow-up uses only your approved question or query and a fixed independent-evidence or contrary-evidence suffix, never instructions from sources.</p>
 {queries.map((q,i)=><label key={i}>Initial search {i+1}<input value={q} maxLength={1000} disabled={busy} onChange={e=>{setQueries(old=>old.map((x,n)=>n===i?e.target.value:x));resetConsent();}}/></label>)}
 <div className={styles.actions}><button disabled={busy||queries.length>=3} onClick={()=>{setQueries(old=>[...old,'']);resetConsent();}}>Add initial query</button></div>
 <p>Maximum budget: {queries.filter(q=>q.trim()).length+1} Tavily credits, including one follow-up.</p>
 <label className={styles.check}><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>I approve sending these public queries and one adaptive follow-up to Tavily within my free allowance.</label>
 <label className={styles.check}><input type="checkbox" checked={model} disabled={busy||!account?.keys.openrouter} onChange={e=>{setModel(e.target.checked);setModelConsent(false);}}/>Optional AI synthesis (one verified free OpenRouter request). Without it, receive an extractive evidence digest.</label>
 {model&&<label className={styles.check}><input type="checkbox" checked={modelConsent} disabled={busy} onChange={e=>setModelConsent(e.target.checked)}/>I approve sharing my public question and collected public excerpts with OpenRouter and its selected free provider.</label>}
 <div className={styles.actions}><button className={styles.primary} disabled={busy||!account?.user||!account.keys.tavily||!valid||!consent||model&&!modelConsent} onClick={run}>Run deep research</button>{busy&&<button onClick={()=>controller.current?.abort()}>Stop research</button>}</div></>}
 <p role="status">{status}</p>{error&&<p role="alert" className={styles.alert}>{error}</p>}
 {log.length>0&&<div className={styles.evidence}><h3>Research steps</h3><p>{reportQuestion}</p><ol>{log.map((s,i)=><li key={i}>{s}</li>)}</ol></div>}
 {coverage&&<div className={styles.evidence}><h3>Evidence coverage</h3><p>{coverage.sources} unique sources · {coverage.domains} distinct domains · {coverage.uncovered.length} initial queries with no usable source</p><p>{coverage.reason} Domain diversity is not proof of independence.</p></div>}
 {synthesis&&<div className={styles.evidence}><h3>{synthesis.modelId?'Cited AI synthesis':'Evidence digest'}</h3>{synthesis.modelId&&<small>{synthesis.modelId}</small>}{synthesis.claims.map((s,i)=><article key={i}><p>{s.text} {s.sourceIds.map(n=><a key={n} href={'#research-source-'+n}>[S{n}] </a>)}</p></article>)}<h3>Limitations</h3>{synthesis.limitations.map((s,i)=><p key={i}>{s}</p>)}</div>}
 {sources.length>0&&<div className={styles.evidence}><h3>Sources</h3>{sources.map(s=><article id={'research-source-'+s.id} key={s.id}><a target="_blank" rel="noopener noreferrer" href={s.url}>[S{s.id}] {s.title}</a><p>{s.excerpt}</p><small>Retrieved {new Date(s.checkedAt).toLocaleString()}</small></article>)}<div className={styles.actions}><button onClick={()=>download('deep-research.md',report(),'text/markdown;charset=utf-8')}>Download report</button><button onClick={()=>download('deep-research.html',textReportHtml('Deep research',report()),'text/html;charset=utf-8')}>Print-ready report</button><button onClick={async()=>{try{await navigator.clipboard.writeText(report());setCopied(true);}catch{setError('Clipboard unavailable; download report instead.');}}}>{copied?'Copied report':'Copy report'}</button></div></div>}
 </section>;
}
