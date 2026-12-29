'use client';
import {useEffect,useRef,useState} from 'react';
import {Globe,Search,ArrowUpRight,X,RefreshCw,Check} from 'lucide-react';
import {parseWebEvidence,validSearchKey,validSearchQuery,type WebEvidence} from '@/lib/web-search/sources';
import './WebSearchPanel.css';

/** Render only parsed HTTPS source links. Excerpts are inert plain text. */
export function WebSourceList({text,compact=false}:{text:string;compact?:boolean}){
 const e=parseWebEvidence(text);
 if(!e)return <p>Search sources unavailable.</p>;
 return <div className="web-source-list"><p className="web-source-meta">{e.sources.length} sources · {new Date(e.checkedAt).toLocaleString()}</p>
  {e.sources.map(s=><div className="web-source" key={s.id}><a href={s.url} target="_blank" rel="noreferrer noopener"><span>[S{s.id}]</span> {s.title} <ArrowUpRight size={13}/></a><small>{new URL(s.url).hostname}</small>{!compact&&<p>{s.excerpt}</p>}</div>)}</div>;
}
export default function WebSearchPanel({initialQuery,apiKey,setApiKey,confirmed,setConfirmed,onAttach,onClose}:{initialQuery:string;apiKey:string;setApiKey:(v:string)=>void;confirmed:boolean;setConfirmed:(v:boolean)=>void;onAttach:(e:WebEvidence)=>boolean;onClose:()=>void}){
 const [query,setQuery]=useState(initialQuery.length<=1000?initialQuery:'');
 const [result,setResult]=useState<WebEvidence>();
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const abort=useRef<AbortController|null>(null);
 const queryRef=useRef<HTMLInputElement>(null);
 useEffect(()=>{queryRef.current?.focus();return()=>abort.current?.abort()},[]);
 async function search(){
  const q=query.trim();
  setError('');
  if(busy||!confirmed||!validSearchKey(apiKey.trim())||!validSearchQuery(q)){setError('Enter a free-plan key, confirm billing is disabled, and enter a public query.');return}
  const controller=new AbortController();abort.current=controller;setBusy(true);setResult(undefined);
  try{
   const r=await fetch('/api/web/search',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal:controller.signal,body:JSON.stringify({key:apiKey.trim(),query:q,freePlanConfirmed:true})});
   const data=await r.json();
   if(controller.signal.aborted)return;
   if(!r.ok)throw Error(typeof data.error==='string'?data.error:'Search was unsuccessful.');
   const evidence=parseWebEvidence(JSON.stringify(data));
   if(!evidence||evidence.query!==q)throw Error('No valid search source was returned.');
   setResult(evidence);
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Search was unsuccessful.');}
  finally{if(abort.current===controller){abort.current=null;setBusy(false)}}
 }
 return <section className="web-search-panel" aria-label="Web search">
  <header><div><Globe size={18}/><strong>Web search</strong></div><button type="button" className="icon-button" aria-label="Close web search" onClick={onClose}><X size={16}/></button></header>
  <p>Search public information with Tavily. Only the query below is sent to the search service, not your chat or attachments. Retrieved excerpts are passed to your chosen AI only when you send.</p>
  <label>Search query<input ref={queryRef} value={query} maxLength={1000} disabled={busy} onChange={e=>{setQuery(e.target.value);setResult(undefined)}} placeholder="e.g. Latest Next.js release"/></label>
  <label>Tavily API key<input type="password" autoComplete="off" spellCheck={false} value={apiKey} maxLength={255} disabled={busy} onChange={e=>{setApiKey(e.target.value);setConfirmed(false);setResult(undefined)}} placeholder="tvly-…"/></label>
  <p className="web-source-meta"><a href="https://app.tavily.com/" target="_blank" rel="noreferrer noopener">Get a free Tavily key <ArrowUpRight size={12}/></a> · Free Researcher plan: 1,000 credits/month. Key stays in memory in this browser tab; refresh clears it.</p>
  <label className="web-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> My Tavily account is on the free Researcher plan with pay-as-you-go disabled.</label>
  <div className="web-search-actions">
   <button className="secondary-button" type="button" onClick={()=>void search()} disabled={busy||!confirmed||!validSearchKey(apiKey.trim())||!validSearchQuery(query.trim())}>{busy?<RefreshCw size={15} className="spin"/>:<Search size={15}/>} {busy?'Searching…':'Search (1 credit)'}</button>
   {result&&<button type="button" className="primary-button" onClick={()=>{if(onAttach(result))onClose()}}><Check size={15}/> Attach sources</button>}
  </div>
  {error&&<p className="web-search-error" role="alert">{error}</p>}
  {result&&<WebSourceList text={JSON.stringify(result)}/>}
 </section>
}
