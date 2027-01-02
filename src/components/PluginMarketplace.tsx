'use client';
import {useEffect,useRef,useState} from 'react';
import {ExternalLink,Search,Store} from 'lucide-react';
import {filterMarketplace,packageSource,type PackageSource} from '@/lib/external-plugins/marketplace';
import {validatePackage,type ExternalPlugin} from '@/lib/external-plugins/format';
import styles from './PluginMarketplace.module.css';

type Props={accountId:string;installedIds:readonly string[];disabled?:boolean;onReview:(plugin:ExternalPlugin)=>void};

export default function PluginMarketplace({accountId,installedIds,disabled=false,onReview}:Props){
 const [open,setOpen]=useState(false),[mode,setMode]=useState<'catalog'|'url'>('catalog'),[query,setQuery]=useState(''),[category,setCategory]=useState('All'),[url,setUrl]=useState(''),[source,setSource]=useState<PackageSource|null>(null),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reviewedId,setReviewedId]=useState('');
 const active=useRef<AbortController|null>(null),latestAccount=useRef(accountId);latestAccount.current=accountId;
 useEffect(()=>{active.current?.abort();active.current=null;setBusy(false);setOpen(false);setUrl('');setSource(null);setApproved(false);setError('');setNotice('');return()=>active.current?.abort()},[accountId]);
 function cancel(){active.current?.abort();active.current=null;setBusy(false);setApproved(false);}
 function close(){cancel();setOpen(false);setError('');setSource(null);}
 function changeMode(next:'catalog'|'url'){cancel();setMode(next);setError('');setNotice('');setSource(null);}
 function resolveSource(){cancel();setError('');setNotice('');setSource(null);try{setSource(packageSource(url.trim()))}catch(e){setError(e instanceof Error?e.message:'Unsupported package source.');}}
 function review(plugin:ExternalPlugin){if(disabled||busy)return;onReview(plugin);setReviewedId(plugin.id);setNotice('Review the selected configuration below before installing. No provider tool has run.');}
 async function download(){
  if(!source||!approved||disabled||busy||active.current)return;
  const controller=new AbortController(),account=accountId,exact=source.url;
  active.current=controller;setBusy(true);setApproved(false);setError('');setNotice('');
  try{
   const response=await fetch('/api/account/third-party-plugins?operation=import-preview&accountId='+encodeURIComponent(account),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:exact,approved:true}),cache:'no-store',signal:controller.signal});
   const result=await response.json();if(!response.ok)throw Error(typeof result.error==='string'?result.error:'Package preview failed.');
   if(result.source!==exact)throw Error('Preview source did not match the approved file.');
   const plugin=validatePackage(result.plugin);if(controller.signal.aborted||active.current!==controller||latestAccount.current!==account)return;
   onReview(plugin);setReviewedId(plugin.id);setNotice('Review the selected configuration below before installing. No provider tool has run.');
  }catch(e){if(!controller.signal.aborted&&active.current===controller)setError(e instanceof Error?e.message:'Package preview failed.');}
  finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 const shown=filterMarketplace(query,category);
 return <section className={'plugin-local '+styles.marketplace} aria-label="Plugin marketplace">
   <div className={styles.heading}><div><strong><Store size={17}/> Plugin marketplace</strong><p>Find first-party MCP configurations or preview a public GitHub plugin file.</p></div><button type="button" className="secondary-button" disabled={disabled} onClick={()=>open?close():setOpen(true)} aria-expanded={open}>{open?'Close marketplace':'Browse marketplace'}</button></div>
   {open&&<><div className={styles.tabs} role="group" aria-label="Marketplace view"><button type="button" className={mode==='catalog'?'primary-button':'secondary-button'} aria-pressed={mode==='catalog'} onClick={()=>changeMode('catalog')}>Publisher catalog</button><button type="button" className={mode==='url'?'primary-button':'secondary-button'} aria-pressed={mode==='url'} onClick={()=>changeMode('url')}>Install from URL</button></div>
    {mode==='catalog'?<>
     <p className={styles.note}>Links come from the providers’ official documentation. Compatibility and provider quotas can change. Reviewing or installing a configuration does not log in, call a tool, spend credits or automatically grant access.</p>
     <div className={styles.filters}><label><span><Search size={14}/> Search catalog</span><input aria-label="Search plugin marketplace" value={query} onChange={e=>setQuery(e.target.value)} maxLength={150} placeholder="e.g. GitHub or documentation"/></label><label><span>Category</span><select aria-label="Marketplace category" value={category} onChange={e=>setCategory(e.target.value)}>{['All','Documentation','Repositories','Hosting'].map(k=><option key={k}>{k}</option>)}</select></label></div>
     <div className={styles.grid}>{shown.map(entry=><article key={entry.plugin.id} className={styles.card}>
       <div className={styles.meta}><span>{entry.publisher}</span><span>{entry.category}</span></div><h3>{entry.plugin.name}</h3><p>{entry.plugin.description}</p>
       <code className={styles.endpoint}>{entry.plugin.servers[0].url}</code><p className={styles.note}>{entry.access}</p>
       <div className={styles.actions}><a href={entry.reference} target="_blank" rel="noopener noreferrer">Official source <ExternalLink size={13}/></a><button type="button" className="secondary-button" disabled={disabled||installedIds.includes(entry.plugin.id)} onClick={()=>review(entry.plugin)}>{installedIds.includes(entry.plugin.id)?'Name in library':'Review plugin'}</button></div>
      </article>)}</div>
     {!shown.length&&<p role="status">No matching plugins in this curated catalog.</p>}
    </>:<>
     <p className={styles.note}>GitHub public JSON or ZIP file at an immutable 40-character commit SHA only. To import a repository with multiple files, prepare its supported plugin ZIP first. To add a direct MCP endpoint, use Add MCP server instead. No executable hooks, shell commands, private repositories, redirects or branch URLs.</p>
     <label>GitHub plugin file URL <input aria-label="GitHub plugin file URL" value={url} maxLength={1200} disabled={disabled||busy} onChange={e=>{setUrl(e.target.value);setSource(null);setApproved(false);setNotice('');setError('')}} placeholder="https://github.com/owner/repo/blob/COMMIT/plugin.json"/></label>
     <button type="button" className="secondary-button" disabled={disabled||busy||!url.trim()} onClick={resolveSource}>Check file URL</button>
     {source&&<div className={styles.approval}><strong>Exact download source</strong><code className={styles.endpoint}>{source.url}</code><small>{source.kind==='zip'?'ZIP · up to 2 MB':'JSON · up to 150 KB'} · commit {source.commit.slice(0,12)}</small><label className="plugin-check"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)} disabled={disabled||busy}/> I trust this file’s publisher and approve fetching this exact public file for preview. Download counts toward my daily external plugin allowance.</label><button type="button" className="primary-button" disabled={disabled||busy||!approved} onClick={()=>void download()}>{busy?'Fetching preview…':'Fetch package preview'}</button>{busy&&<button type="button" className="secondary-button" onClick={cancel}>Cancel preview</button>}</div>}
    </>}
    {error&&<p className="plugin-error" role="alert">{error}</p>}{notice&&!installedIds.includes(reviewedId)&&<p role="status">{notice}</p>}
   </>}
 </section>;
}
