'use client';
import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {Search,AudioLines,Image as ImageIcon,ExternalLink,Copy,X,Play,Pause,Download} from 'lucide-react';
import type {AssetKind,AssetResult,AssetSearch} from '@/lib/openverse/search';
import {assetFilename,fetchAsset,sourceBoundMedia,thumbnailURL,type MediaDescriptor,type DownloadKind} from '@/lib/openverse/client-media';
import styles from './OpenverseAssetFinder.module.css';
type PreviewAsset=AssetResult & {previewUrl?:string;downloadUrl?:string;downloadKind?:DownloadKind};
let stopOtherAudio:(()=>void)|null=null;
export default function OpenverseAssetFinder({accountId,initialKind='audio',active=true}:{accountId:string|null;initialKind?:AssetKind;active?:boolean}){
 const uid=useId(),[kind,setKind]=useState<AssetKind>(initialKind),[query,setQuery]=useState(''),[license,setLicense]=useState<AssetSearch['license']>('cc0'),[results,setResults]=useState<PreviewAsset[]>([]),[busy,setBusy]=useState(false),[searched,setSearched]=useState(false),[error,setError]=useState(''),[remaining,setRemaining]=useState<string|null>(null),[copied,setCopied]=useState(''),[failedThumbs,setFailedThumbs]=useState<string[]>([]),[mediaBusy,setMediaBusy]=useState<{id:string;action:string}|null>(null),[mediaNotice,setMediaNotice]=useState<{id:string;text:string}|null>(null),[playing,setPlaying]=useState<{id:string;src:string}|null>(null),[isPlaying,setIsPlaying]=useState(false);
 const request=useRef<AbortController|null>(null),owner=useRef(accountId);owner.current=accountId;
 const transfer=useRef<AbortController|null>(null),audio=useRef<HTMLAudioElement|null>(null),audioURL=useRef<string|null>(null),downloadURLs=useRef(new Map<string,ReturnType<typeof setTimeout>>());
 const attachAudio=useCallback((node:HTMLAudioElement|null)=>{if(audio.current&&audio.current!==node){audio.current.pause();}audio.current=node;},[]);
 function stopAudio(){
  if(stopOtherAudio===stopAllRef.current)stopOtherAudio=null;
  audio.current?.pause();if(audio.current){audio.current.removeAttribute('src');audio.current.load();}
  if(audioURL.current){URL.revokeObjectURL(audioURL.current);audioURL.current=null;}
  setPlaying(null);setIsPlaying(false);
 }

 function cancelMedia(){transfer.current?.abort();transfer.current=null;setMediaBusy(null);stopAudio();for(const [url,timer] of downloadURLs.current){clearTimeout(timer);URL.revokeObjectURL(url);}downloadURLs.current.clear();}
 const cancelRef=useRef(cancelMedia);cancelRef.current=cancelMedia;
 const stopAllRef=useRef(()=>cancelRef.current());
 useEffect(()=>()=>{request.current?.abort();cancelRef.current()},[]);
 useEffect(()=>{request.current?.abort();request.current=null;cancelRef.current();setBusy(false);setResults([]);setSearched(false);setError('');setRemaining(null);setCopied('');setMediaNotice(null);setFailedThumbs([])},[accountId]);
 useEffect(()=>{if(!active){request.current?.abort();request.current=null;setBusy(false);cancelRef.current();setMediaNotice(null)}},[active]);
 function changeKind(next:AssetKind){if(next===kind)return;request.current?.abort();request.current=null;cancelMedia();setKind(next);setQuery('');setResults([]);setSearched(false);setError('');setBusy(false);setFailedThumbs([]);setCopied('');setMediaNotice(null)}
 async function transferAsset(result:PreviewAsset,desc:MediaDescriptor,action:'play'|'download'){
  if(!active||!accountId)return;
  cancelMedia();setMediaNotice(null);
  if(action==='play'){stopOtherAudio?.();stopOtherAudio=stopAllRef.current;}
  const c=new AbortController(),account=accountId;transfer.current=c;setMediaBusy({id:result.id,action});
  try{
   const blob=await fetchAsset(desc,c.signal);
   if(c.signal.aborted||owner.current!==account||transfer.current!==c)return;
   const url=URL.createObjectURL(blob);
   if(action==='play'){
    audioURL.current=url;setPlaying({id:result.id,src:url});setMediaNotice({id:result.id,text:'Preview loaded. Press Play preview to listen.'});
   }else{
    const a=document.createElement('a');a.href=url;a.download=assetFilename(result.id,desc);document.body.appendChild(a);a.click();a.remove();
    downloadURLs.current.set(url,setTimeout(()=>{URL.revokeObjectURL(url);downloadURLs.current.delete(url)},30000));
    setMediaNotice({id:result.id,text:'Download started. Keep the source and license details with your asset.'});
   }
  }catch{
   if(!c.signal.aborted&&owner.current===account&&transfer.current===c)setMediaNotice({id:result.id,text:'Direct transfer unavailable (format, size, timeout or source restrictions). Open the file or original source instead.'});
  }finally{if(transfer.current===c){transfer.current=null;setMediaBusy(null)}}
 }
 async function submit(e:React.FormEvent){e.preventDefault();if(!accountId||!active||busy||query.trim().length<2)return;const c=new AbortController(),account=accountId;request.current=c;setBusy(true);setError('');setResults([]);setSearched(false);cancelMedia();setFailedThumbs([]);setCopied('');setMediaNotice(null);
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
  <header className={styles.header}><div><div className={styles.kicker}>ASSET DISCOVERY / OPENVERSE</div><h2 id={uid+'-title'}>Find your next asset<span>.</span></h2><p>Explore openly licensed pictures and sound-effect candidates without a paid model. Audio searches prioritize Freesound recordings. Preview a sound here, then verify the original source and license.</p></div><span className={styles.tag}>Free search · limited quota</span></header>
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
  {!!results.length&&<div className={styles.results}>{results.map(result=>{
   const thumb=result.kind==='image'?thumbnailURL(result.thumbnail,result.id):undefined;
   const preview=result.kind==='audio'?sourceBoundMedia(result.previewUrl,'audio-preview',result.source,result.sourceUrl):undefined;
   const download=result.downloadKind===(result.kind==='audio'?'audio-preview':'image-original')?sourceBoundMedia(result.downloadUrl,result.downloadKind,result.source,result.sourceUrl):undefined;
   return <article key={result.id} className={styles.card}>
   {thumb&&<div className={styles.thumbnail}>{failedThumbs.includes(result.id)?<p>Thumbnail unavailable · open original</p>:active&&<img src={thumb} alt={result.title} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailedThumbs(p=>[...p,result.id])}/>}</div>}
   <div className={styles.title}>{result.kind==='audio'?<AudioLines size={18}/>:<ImageIcon size={18}/>}<h3>{result.title}</h3></div>
   <div className={styles.meta}><span>{result.creator}</span><span>{result.source}</span>{result.durationMs!==undefined&&<span>{(result.durationMs/1000).toFixed(1)}s</span>}<a href={result.licenseUrl} target="_blank" rel="noreferrer noopener" className={styles.license}>{result.license.toUpperCase()} {result.licenseVersion}</a></div>
   <div className={styles.links}><a href={result.sourceUrl} target="_blank" rel="noreferrer noopener">{result.kind==='audio'?'Listen at source':'Open original'} <ExternalLink size={13}/></a><a href={result.openverseUrl} target="_blank" rel="noreferrer noopener">Openverse <ExternalLink size={13}/></a></div>
   {(preview||download)&&<div className={styles.mediaActions}>
    {preview&&playing?.id!==result.id&&<button type="button" disabled={!!mediaBusy} onClick={()=>void transferAsset(result,preview,'play')}><Play size={15}/> Load audio preview</button>}
    {playing?.id===result.id&&active&&<div className={styles.player}><audio ref={attachAudio} aria-label={'Audio preview of '+result.title} controls preload="none" src={playing.src} onPause={()=>setIsPlaying(false)} onEnded={()=>setIsPlaying(false)} onPlay={()=>{setIsPlaying(true);if(stopOtherAudio&&stopOtherAudio!==stopAllRef.current)stopOtherAudio();stopOtherAudio=stopAllRef.current;}} onError={()=>{stopAudio();setMediaNotice({id:result.id,text:'Preview could not be decoded. Listen at the original source.'})}}/><div className={styles.playerButtons}><button type="button" onClick={()=>{if(!audio.current)return;if(!audio.current.paused){audio.current.pause();return;}void audio.current.play().catch(()=>setMediaNotice({id:result.id,text:'Playback unavailable. Try the player or listen at the original source.'}));}}>{isPlaying?<Pause size={13}/>:<Play size={13}/>} {isPlaying?'Pause preview':'Play preview'}</button><button type="button" onClick={()=>stopAudio()}><X size={13}/> Close preview</button></div></div>}
    {download&&<button type="button" disabled={!!mediaBusy} onClick={()=>void transferAsset(result,download,'download')}><Download size={15}/> {download.kind==='audio-preview'?'Download '+download.extension.toUpperCase()+' preview':'Download image '+download.extension.toUpperCase()}</button>}
    {download&&<a href={download.url} target="_blank" rel="noopener noreferrer">Open {download.kind==='audio-preview'?'preview':'file'} <ExternalLink size={12}/></a>}
    {!download&&preview&&<a href={preview.url} target="_blank" rel="noopener noreferrer">Open preview <ExternalLink size={12}/></a>}
    {mediaBusy?.id===result.id&&<p role="status">{mediaBusy.action==='play'?'Loading preview…':'Checking file…'} <button type="button" onClick={cancelMedia}>Cancel</button></p>}
    {mediaNotice?.id===result.id&&<p role="status">{mediaNotice.text}</p>}
    <small>Verify usage rights and credit before use. {result.kind==='audio'?'MP3/OGG preview, not the original recording.':'Indexed image file; full-resolution original may be at the source.'}</small>
   </div>}
   {!preview&&result.kind==='audio'&&<small className={styles.unavailable}>Preview unavailable here. Listen or download at the source.</small>}
   {!download&&result.kind==='image'&&<small className={styles.unavailable}>Original download is available only through the source, when permitted.</small>}
   <details className={styles.credit}><summary>Credit &amp; usage</summary><p>{result.license==='by'?'Credit the creator, link the license, and note any changes.':'The index marks this as CC0/public domain. Verify at source.'}</p><code>{result.credit}</code><button type="button" onClick={()=>void copy(result)}><Copy size={13}/>{copied===result.id?'Copied':'Copy credit'}</button></details>
  </article>})}</div>}
  <footer className={styles.footer}>Made using <a href="https://openverse.org/" target="_blank" rel="noreferrer noopener">Openverse</a>; not endorsed or certified by Openverse. The index does not verify rights, so check each original page and license before commercial use. Source downloads may require an account. No assets are automatically downloaded, imported or added to your edit. <a href="https://docs.openverse.org/terms_of_service.html" target="_blank" rel="noreferrer noopener">API terms</a>.</footer>
 </section>
}
