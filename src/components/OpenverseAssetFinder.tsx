'use client';
import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {Search,AudioLines,Image as ImageIcon,ExternalLink,Copy,X,Play,Pause,Download,FolderOpen,Save,Plus} from 'lucide-react';
import type {AssetKind,AssetResult,AssetSearch} from '@/lib/openverse/search';
import {assetFilename,fetchAsset,sourceBoundMedia,thumbnailURL,type MediaDescriptor,type DownloadKind} from '@/lib/openverse/client-media';
import styles from './OpenverseAssetFinder.module.css';
import {saveDownloadedAsset,prepareAssetForEditor} from '@/lib/openverse/saved-assets';
import SavedAssetLibrary,{type SavedAssetUse} from './SavedAssetLibrary';
type PreviewAsset=AssetResult & {previewUrl?:string;downloadUrl?:string;downloadKind?:DownloadKind};
let stopOtherAudio:(()=>void)|null=null;
export type ExternalAssetSearch=AssetSearch&{requestId:string|number};
export default function OpenverseAssetFinder({accountId,initialKind='audio',active=true,externalSearch,onUseAsset}:{accountId:string|null;initialKind?:AssetKind;active?:boolean;externalSearch?:ExternalAssetSearch;onUseAsset?:SavedAssetUse}){
 const uid=useId(),[kind,setKind]=useState<AssetKind>(initialKind),[query,setQuery]=useState(''),[license,setLicense]=useState<AssetSearch['license']>('cc0'),[results,setResults]=useState<PreviewAsset[]>([]),[busy,setBusy]=useState(false),[searched,setSearched]=useState(false),[error,setError]=useState(''),[remaining,setRemaining]=useState<string|null>(null),[copied,setCopied]=useState(''),[failedThumbs,setFailedThumbs]=useState<string[]>([]),[mediaBusy,setMediaBusy]=useState<{id:string;action:string}|null>(null),[mediaNotice,setMediaNotice]=useState<{id:string;text:string}|null>(null),[playing,setPlaying]=useState<{id:string;src:string}|null>(null),[isPlaying,setIsPlaying]=useState(false);
 const [confirmation,setConfirmation]=useState<{id:string;action:'download'|'save'|'use'}|null>(null);
 const [view,setView]=useState<'find'|'saved'>('find');
 const lastExternal=useRef<ExternalAssetSearch['requestId']|null>(null);
 const resultsOwner=useRef<string|null>(null);
 const request=useRef<AbortController|null>(null),owner=useRef(accountId);owner.current=accountId;
 const activeRef=useRef(active);activeRef.current=active;
 const transfer=useRef<AbortController|null>(null),audio=useRef<HTMLAudioElement|null>(null),audioURL=useRef<string|null>(null),previewBytes=useRef<{account:string;id:string;url:string;blob:Blob}|null>(null),downloadURLs=useRef(new Map<string,ReturnType<typeof setTimeout>>());
 const attachAudio=useCallback((node:HTMLAudioElement|null)=>{if(audio.current&&audio.current!==node){audio.current.pause();}audio.current=node;},[]);
 function stopAudio(){
  previewBytes.current=null;
  if(stopOtherAudio===stopAllRef.current)stopOtherAudio=null;
  audio.current?.pause();if(audio.current){audio.current.removeAttribute('src');audio.current.load();}
  if(audioURL.current){URL.revokeObjectURL(audioURL.current);audioURL.current=null;}
  setPlaying(null);setIsPlaying(false);
 }

 function cancelMedia(){setConfirmation(null);transfer.current?.abort();transfer.current=null;setMediaBusy(null);stopAudio();for(const [url,timer] of downloadURLs.current){clearTimeout(timer);URL.revokeObjectURL(url);}downloadURLs.current.clear();}
 const cancelRef=useRef(cancelMedia);cancelRef.current=cancelMedia;
 const stopAllRef=useRef(()=>cancelRef.current());
 useEffect(()=>()=>{request.current?.abort();cancelRef.current()},[]);
 useEffect(()=>{request.current?.abort();request.current=null;resultsOwner.current=null;cancelRef.current();setBusy(false);setView('find');setResults([]);setSearched(false);setError('');setRemaining(null);setCopied('');setMediaNotice(null);setFailedThumbs([])},[accountId]);
 useEffect(()=>{if(!active){request.current?.abort();request.current=null;setBusy(false);cancelRef.current();setMediaNotice(null)}},[active]);
 function changeKind(next:AssetKind){if(next===kind)return;request.current?.abort();request.current=null;cancelMedia();setKind(next);setQuery('');setResults([]);setSearched(false);setError('');setBusy(false);setFailedThumbs([]);setCopied('');setMediaNotice(null)}
 function requestTransfer(result:PreviewAsset,action:'download'|'save'|'use'){
  if(!active||!accountId||resultsOwner.current!==accountId||mediaBusy||action==='use'&&!onUseAsset)return;
  setMediaNotice(null);setConfirmation({id:result.id,action});
 }
 async function transferAsset(result:PreviewAsset,desc:MediaDescriptor,action:'play'|'download'|'save'|'use'){
  if(!active||!accountId||resultsOwner.current!==accountId||action==='use'&&!onUseAsset)return;
  if(action!=='play'&&(confirmation?.id!==result.id||confirmation.action!==action))return;
  // Reuse an already-loaded verified preview for in-app use/save, without a
  // second source transfer. Closing preview releases its retained Blob.
  const cached=previewBytes.current,existing=(action==='save'||action==='use')&&cached?.account===accountId&&cached.id===result.id&&cached.url===desc.url?cached.blob:undefined;
  cancelMedia();setMediaNotice(null);
  if(action==='play'){stopOtherAudio?.();stopOtherAudio=stopAllRef.current;}
  const c=new AbortController(),account=accountId;transfer.current=c;setMediaBusy({id:result.id,action});
  const still=()=>!c.signal.aborted&&owner.current===account&&transfer.current===c&&activeRef.current;
  
  try{
   const blob=existing??await fetchAsset(desc,c.signal,fetch,result.previewTransferToken?{accountId:account,token:result.previewTransferToken}:undefined);
   if(!still())return;
   if(action==='play'){
    previewBytes.current={account,id:result.id,url:desc.url,blob};
    const url=URL.createObjectURL(blob);
    audioURL.current=url;setPlaying({id:result.id,src:url});setMediaNotice({id:result.id,text:'Preview loaded. Press Play preview to listen.'});
   }else if(action==='save'){
    await saveDownloadedAsset(account,result,desc,blob,c.signal);
    if(still())setMediaNotice({id:result.id,text:'Saved for later in your private device asset library. No browser download.'});
   }else if(action==='use'){
    const prepared=await prepareAssetForEditor(account,result,desc,blob,c.signal);
    if(!still())return;
    const message=await onUseAsset!(prepared.file,prepared.asset,c.signal);
    if(still())setMediaNotice({id:result.id,text:message||'Asset sent to editor without a browser download.'});
   }else{
    let saveError='';
    try{await saveDownloadedAsset(account,result,desc,blob,c.signal)}catch(e){saveError=e instanceof Error?e.message:'Could not save to device library.'}
    if(!still())return;
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=assetFilename(result.id,desc);document.body.appendChild(a);a.click();a.remove();
    downloadURLs.current.set(url,setTimeout(()=>{URL.revokeObjectURL(url);downloadURLs.current.delete(url)},30000));
    setMediaNotice({id:result.id,text:saveError?'Download started, but private library save failed: '+saveError:'Download started and saved to your device asset library with source and credit.'});
   }
  }catch(e){
   if(still())setMediaNotice({id:result.id,text:e instanceof Error?e.message:'Asset transfer failed. Open the original source and try a supported file.'});
  }finally{if(transfer.current===c){transfer.current=null;setMediaBusy(null)}}
 }
 async function runSearch(input:AssetSearch){
  if(!accountId||!active||input.query.trim().length<2||input.query.length>120)return;
  resultsOwner.current=null;request.current?.abort();const c=new AbortController(),account=accountId;request.current=c;setView('find');setKind(input.kind);setQuery(input.query);setLicense(input.license);setBusy(true);setError('');setResults([]);setSearched(false);cancelMedia();setFailedThumbs([]);setCopied('');setMediaNotice(null);
  try{
   const r=await fetch('/api/assets/openverse',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:input.kind,license:input.license,query:input.query.trim()}),signal:c.signal});
   const data=await r.json();if(!r.ok)throw Error(typeof data.error==='string'?data.error:'Search unavailable.');
   if(!Array.isArray(data.results))throw Error('Invalid asset response.');
   if(!c.signal.aborted&&owner.current===account&&request.current===c){resultsOwner.current=account;setResults(data.results);setRemaining(typeof data.remaining==='string'?data.remaining:null);setSearched(true)}
  }catch(e){if(!c.signal.aborted&&owner.current===account&&request.current===c)setError(e instanceof Error?e.message:'Search unavailable.');}
  finally{if(request.current===c){request.current=null;setBusy(false)}}
 }
 function submit(e:React.FormEvent){e.preventDefault();if(!busy)void runSearch({kind,license,query})}
 useEffect(()=>{
  if(!externalSearch||lastExternal.current===externalSearch.requestId)return;
  // Only a new explicit assistant request is consumed; account switches do not replay a previously consumed request within this mount.
  lastExternal.current=externalSearch.requestId;
  if(!accountId||!active)return;
  if((externalSearch.kind!=='audio'&&externalSearch.kind!=='image')||(externalSearch.license!=='cc0'&&externalSearch.license!=='commercial'))return;
  void runSearch(externalSearch);
 },[externalSearch?.requestId,accountId,active]);
 function changeView(next:'find'|'saved'){
  if(next===view)return;request.current?.abort();request.current=null;setBusy(false);cancelMedia();setMediaNotice(null);setView(next)
 }
 async function copy(result:AssetResult){try{await navigator.clipboard.writeText(result.credit);setCopied(result.id)}catch{setCopied('');setError('Could not copy automatically; select the credit text instead.')}}
 const sourceUrl='https://openverse.org/search/'+(kind==='audio'?'audio':'image')+'?q='+encodeURIComponent(query.trim());
 return <section className={styles.finder} aria-labelledby={uid+'-title'}>
  <header className={styles.header}><div><div className={styles.kicker}>ASSET DISCOVERY / OPENVERSE</div><h2 id={uid+'-title'}>Find your next asset<span>.</span></h2><p>Explore openly licensed pictures and sound-effect candidates without a paid model. Audio searches prioritize Freesound recordings. Preview a sound here, then verify the original source and license.</p></div><span className={styles.tag}>Free search · limited quota</span></header>
  <div className={styles.tabs} role="group" aria-label="Asset library view"><button type="button" aria-pressed={view==='find'} onClick={()=>changeView('find')}><Search size={16}/> Find assets</button><button type="button" aria-pressed={view==='saved'} onClick={()=>changeView('saved')}><FolderOpen size={16}/> Saved assets</button></div>
  {view==='saved'?<SavedAssetLibrary key={accountId??'guest'} accountId={accountId} active={active} onUseAsset={onUseAsset}/>:<>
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
    {download&&onUseAsset&&<button type="button" disabled={!active||!!mediaBusy} onClick={()=>requestTransfer(result,'use')}><Plus size={15}/> Use in editor</button>}
    {download&&<button type="button" disabled={!active||!!mediaBusy} onClick={()=>requestTransfer(result,'save')}><Save size={15}/> Save for later</button>}
    {download&&<button type="button" disabled={!!mediaBusy} onClick={()=>requestTransfer(result,'download')}><Download size={15}/> {download.kind==='audio-preview'?'Download '+download.extension.toUpperCase()+' preview':'Download image '+download.extension.toUpperCase()}</button>}
    {download&&<a href={download.url} target="_blank" rel="noopener noreferrer">Open {download.kind==='audio-preview'?'preview':'file'} <ExternalLink size={12}/></a>}
    {!download&&preview&&<a href={preview.url} target="_blank" rel="noopener noreferrer">Open preview <ExternalLink size={12}/></a>}
    {download&&confirmation?.id===result.id&&<div role="group" aria-label="Confirm asset transfer" className={styles.notice}>
     <p>Confirm you checked the original source and have permission to use this {result.kind==='audio'?'sound effect (not protected music)':'image'}. {confirmation.action==='use'?'Megan will add it to your local editor with source credit, without a browser download.':confirmation.action==='save'?'Megan will save a reusable local copy with source credit, without a browser download.':'Megan will download a copy and save it to your local asset library.'}</p>
     <button type="button" onClick={()=>void transferAsset(result,download,confirmation.action)}>{confirmation.action==='use'?'Confirm use in editor':confirmation.action==='save'?'Confirm save for later':'Confirm download'}</button>
     <button type="button" onClick={()=>{setConfirmation(null);setMediaNotice({id:result.id,text:'Asset transfer cancelled. Nothing was transferred.'})}}>Cancel transfer</button>
    </div>}
    {mediaBusy?.id===result.id&&<p role="status">{mediaBusy.action==='play'?'Loading preview…':mediaBusy.action==='use'?'Preparing editor asset…':mediaBusy.action==='save'?'Saving reusable asset…':'Checking file…'} <button type="button" onClick={cancelMedia}>Cancel</button></p>}
    {mediaNotice?.id===result.id&&<p role="status">{mediaNotice.text}</p>}
    <small>Use in editor transfers a local copy without a browser download; Save for later keeps it in this browser. Download remains optional. Verify usage rights and credit before use. {result.kind==='audio'?'MP3/OGG preview, not the original recording.':'Indexed image file; full-resolution original may be at the source.'}</small>
   </div>}
   {!preview&&result.kind==='audio'&&<small className={styles.unavailable}>Preview unavailable here. Listen or download at the source.</small>}
   {!download&&result.kind==='image'&&<small className={styles.unavailable}>Original download is available only through the source, when permitted.</small>}
   <details className={styles.credit}><summary>Credit &amp; usage</summary><p>{result.license==='by'?'Credit the creator, link the license, and note any changes.':'The index marks this as CC0/public domain. Verify at source.'}</p><code>{result.credit}</code><button type="button" onClick={()=>void copy(result)}><Copy size={13}/>{copied===result.id?'Copied':'Copy credit'}</button></details>
  </article>})}</div>}
  </>}
  <footer className={styles.footer}>Made using <a href="https://openverse.org/" target="_blank" rel="noreferrer noopener">Openverse</a>; not endorsed or certified by Openverse. The index does not verify rights, so check each original page and license before commercial use. Source downloads may require an account. Use in editor and Save for later are explicitly confirmed local transfers; no browser download is required. Download is optional. No background transfers or uploads. <a href="https://docs.openverse.org/terms_of_service.html" target="_blank" rel="noreferrer noopener">API terms</a>.</footer>
 </section>
}
