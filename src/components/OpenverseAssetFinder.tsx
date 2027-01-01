'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {Search,AudioLines,Image as ImageIcon,ExternalLink,Copy,X} from 'lucide-react';
import type {AssetKind,AssetResult,AssetSearch} from '@/lib/openverse/search';
import styles from './OpenverseAssetFinder.module.css';
export default function OpenverseAssetFinder({accountId,initialKind='audio',active=true}:{accountId:string|null;initialKind?:AssetKind;active?:boolean}){
 const uid=useId(),[kind,setKind]=useState<AssetKind>(initialKind),[query,setQuery]=useState(''),[license,setLicense]=useState<AssetSearch['license']>('cc0'),[results,setResults]=useState<AssetResult[]>([]),[busy,setBusy]=useState(false),[searched,setSearched]=useState(false),[error,setError]=useState(''),[remaining,setRemaining]=useState<string|null>(null),[copied,setCopied]=useState(''),[previews,setPreviews]=useState<string[]>([]);
 const request=useRef<AbortController|null>(null),owner=useRef(accountId);owner.current=accountId;
 useEffect(()=>{return()=>request.current?.abort()},[]);
 useEffect(()=>{request.current?.abort();request.current=null;setBusy(false);setResults([]);setSearched(false);setError('');setRemaining(null);setCopied('');setPreviews([])},[accountId]);
 useEffect(()=>{if(!active){request.current?.abort();request.current=null;setBusy(false);setPreviews([])}},[active]);
 function changeKind(next:AssetKind){if(next===kind)return;request.current?.abort();request.current=null;setKind(next);setQuery('');setResults([]);setSearched(false);setError('');setBusy(false);setPreviews([]);setCopied('')}
 async function submit(e:React.FormEvent){e.preventDefault();if(!accountId||!active||busy||query.trim().length<2)return;const c=new AbortController(),account=accountId;request.current=c;setBusy(true);setError('');setResults([]);setSearched(false);setPreviews([]);setCopied('');
  try{
   const r=await fetch('/api/assets/openverse',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,license,query:query.trim()}),signal:c.signal});
   const data=await r.json();if(!r.ok)throw Error(typeof data.error==='string'?data.error:'Search unavailable.');
   if(!Array.isArray(data.results))throw Error('Invalid asset response.');
   if(!c.signal.aborted&&owner.current===account&&request.current===c){setResults(data.results);setRemaining(typeof data.remaining==='string'?data.remaining:null);setSearched(true)}
  }catch(e){if(!c.signal.aborted&&owner.current===account&&request.current===c)setError(e instanceof Error?e.message:'Search unavailable.');}
  finally{if(request.current===c){request.current=null;setBusy(false)}}
 }
 async function copy(result:AssetResult){try{await navigator.clipboard.writeText(result.credit);setCopied(result.id)}catch{setCopied('');setError('Could not copy automatically; select the credit text instead.')}}
 const sourceUrl='https://openverse.org/search/'+(kind==='audio'?'audio':'image')+'?q='+encodeURIComponent(query.trim());
 return <section className={styles.finder} aria-labelledby={uid+'-title'}>
  <header className={styles.header}><div><div className={styles.kicker}>ASSET DISCOVERY / OPENVERSE</div><h2 id={uid+'-title'}>Find your next asset<span>.</span></h2><p>Explore openly licensed pictures and sound-effect candidates without a paid model. Audio searches prioritize Freesound recordings; listen at the original source to confirm the sound.</p></div><span className={styles.tag}>Free search · limited quota</span></header>
  <div className={styles.tabs} role="group" aria-label="Asset type"><button type="button" aria-pressed={kind==='audio'} onClick={()=>changeKind('audio')}><AudioLines size={16}/> Real SFX</button><button type="button" aria-pressed={kind==='image'} onClick={()=>changeKind('image')}><ImageIcon size={16}/> Images</button></div>
  <form onSubmit={submit} className={styles.form}>
   <div className={styles.query}><label htmlFor={uid+'-query'}>{kind==='audio'?'Search sound effects':'Search images'}</label><input id={uid+'-query'} value={query} onChange={e=>setQuery(e.target.value)} maxLength={120} placeholder={kind==='audio'?'e.g. car engine rev, turbo, whoosh':'e.g. night city skyline, mountain landscape'}/></div>
   <div><label htmlFor={uid+'-license'}>License filter</label><select id={uid+'-license'} value={license} onChange={e=>setLicense(e.target.value as AssetSearch['license'])}><option value="cc0">CC0 only (no credit required)</option><option value="commercial">CC0, public domain &amp; CC BY</option></select></div>
   <button className={styles.primary} type="submit" disabled={!accountId||!active||busy||query.trim().length<2}><Search size={16}/>{busy?'Searching…':'Search assets'}</button>
  </form>
  {!accountId&&<p role="status" className={styles.notice}>Sign in to search from Megan. You can also <a target="_blank" rel="noreferrer noopener" href="https://openverse.org/">browse Openverse directly</a>.</p>}
  {busy&&<p role="status" className={styles.notice}>Checking the Openverse catalog… <button type="button" onClick={()=>{request.current?.abort();request.current=null;setBusy(false)}}><X size={13}/> Cancel</button></p>}
  {error&&<p role="alert" className={styles.notice}>{error} <a href={sourceUrl} target="_blank" rel="noopener noreferrer">Open Openverse <ExternalLink size={12}/></a></p>}
  {searched&&<p className={styles.count} role="status">{results.length?`${results.length} matching assets`:'No eligible results in this search. Try more specific keywords.'}{remaining&&/^\d+$/.test(remaining)?` · API reports ${remaining} anonymous searches remaining`:''}</p>}
  {!!results.length&&<div className={styles.results}>{results.map(result=><article key={result.id} className={styles.card}>
   {result.thumbnail&&<div className={styles.thumbnail}>{previews.includes(result.id)?<img src={result.thumbnail} alt={result.title} loading="lazy" referrerPolicy="no-referrer" onError={()=>setPreviews(p=>p.filter(x=>x!==result.id))}/>:<button type="button" onClick={()=>setPreviews(p=>[...p,result.id])}><ImageIcon size={21}/> Show thumbnail</button>}</div>}
   <div className={styles.title}>{result.kind==='audio'?<AudioLines size={18}/>:<ImageIcon size={18}/>}<h3>{result.title}</h3></div>
   <div className={styles.meta}><span>{result.creator}</span><span>{result.source}</span>{result.durationMs!==undefined&&<span>{(result.durationMs/1000).toFixed(1)}s</span>}<a href={result.licenseUrl} target="_blank" rel="noreferrer noopener" className={styles.license}>{result.license.toUpperCase()} {result.licenseVersion}</a></div>
   <div className={styles.links}><a href={result.sourceUrl} target="_blank" rel="noreferrer noopener">{result.kind==='audio'?'Listen at source':'Open original'} <ExternalLink size={13}/></a><a href={result.openverseUrl} target="_blank" rel="noreferrer noopener">Openverse <ExternalLink size={13}/></a></div>
   <details className={styles.credit}><summary>Credit &amp; usage</summary><p>{result.license==='by'?'Credit the creator, link the license, and note any changes.':'The index marks this as CC0/public domain. Verify at source.'}</p><code>{result.credit}</code><button type="button" onClick={()=>void copy(result)}><Copy size={13}/>{copied===result.id?'Copied':'Copy credit'}</button></details>
  </article>)}</div>}
  <footer className={styles.footer}>Made using <a href="https://openverse.org/" target="_blank" rel="noreferrer noopener">Openverse</a>; not endorsed or certified by Openverse. The index does not verify rights, so check each original page and license before commercial use. Source downloads may require an account. No assets are automatically downloaded, imported or added to your edit. <a href="https://docs.openverse.org/terms_of_service.html" target="_blank" rel="noreferrer noopener">API terms</a>.</footer>
 </section>
}
