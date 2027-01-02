'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {AudioLines,Copy,Download,FolderOpen,Image as ImageIcon,Plus,Trash2,X,Play} from 'lucide-react';
import {importSavedAsset,listSavedAssets,readSavedAsset,removeSavedAsset,savedAssetScope,SAVED_ASSETS_CHANGED,MAX_SAVED_ASSETS,MAX_SAVED_ASSET_BYTES,SAVED_ASSET_ACCEPT,type SavedAssetMetadata} from '@/lib/openverse/saved-assets';
import styles from './OpenverseAssetFinder.module.css';
export type SavedAssetUse=(file:File,asset:SavedAssetMetadata,signal?:AbortSignal)=>void|string|Promise<void|string>;
export default function SavedAssetLibrary({accountId,active=true,onUseAsset}:{accountId:string|null;active?:boolean;onUseAsset?:SavedAssetUse}){
 const key=useId(),[items,setItems]=useState<SavedAssetMetadata[]>([]),[query,setQuery]=useState(''),[filter,setFilter]=useState<'all'|'audio'|'image'>('all'),[status,setStatus]=useState(''),[loading,setLoading]=useState(false),[busy,setBusy]=useState(''),[preview,setPreview]=useState<{asset:SavedAssetMetadata;url:string}|null>(null);
 const [loadedScope,setLoadedScope]=useState<string|null>(null);
 const owner=useRef(accountId);owner.current=accountId;const activeRef=useRef(active);activeRef.current=active;
 const current=useRef<AbortController|null>(null),read=useRef<AbortController|null>(null),previewURL=useRef<string|null>(null),audio=useRef<HTMLAudioElement|null>(null),downloadURLs=useRef(new Map<string,ReturnType<typeof setTimeout>>());
 const fileInput=useRef<HTMLInputElement>(null);
 const message=(e:unknown)=>e instanceof Error?e.message:'Device asset operation failed.';
 function stopPreview(){
  audio.current?.pause();audio.current?.removeAttribute('src');audio.current?.load();
  if(previewURL.current)URL.revokeObjectURL(previewURL.current);previewURL.current=null;setPreview(null)
 }
 function cancel(){current.current?.abort();current.current=null;setBusy('');stopPreview();}
 function cleanup(){
  cancel();read.current?.abort();read.current=null;for(const [url,timer] of downloadURLs.current){ clearTimeout(timer); URL.revokeObjectURL(url); }downloadURLs.current.clear();
 }
 async function reload(){
  if(!activeRef.current)return;read.current?.abort();const c=new AbortController(),scope=accountId;read.current=c;setLoading(true);
  try{const next=await listSavedAssets(scope,c.signal);if(!c.signal.aborted&&owner.current===scope&&read.current===c){setItems(next);setLoadedScope(savedAssetScope(scope));}}
  catch(e){if(!c.signal.aborted&&owner.current===scope&&read.current===c){setItems([]);setStatus(message(e))}}
  finally{if(read.current===c){read.current=null;setLoading(false)}}
 }
 useEffect(()=>{
  setItems([]);setLoadedScope(null);setStatus('');setQuery('');setFilter('all');setLoading(false);
  if(active)void reload();
  function changed(e:Event){if((e as CustomEvent).detail===savedAssetScope(accountId))void reload();}
  window.addEventListener(SAVED_ASSETS_CHANGED,changed);return()=>{window.removeEventListener(SAVED_ASSETS_CHANGED,changed);cleanup()};
 // Owner and active boundary intentionally remount the local list.
 },[accountId,active]);
 function download(file:File){
  const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();downloadURLs.current.set(url,setTimeout(()=>{URL.revokeObjectURL(url);downloadURLs.current.delete(url)},30000));
 }
 async function run(asset:SavedAssetMetadata,action:'preview'|'download'|'remove'|'use'){
  if(!active||current.current)return;
  if(action==='remove'&&!window.confirm('Remove this saved copy from the device library? Files already downloaded or used elsewhere remain unchanged.'))return;
  const scope=accountId,c=new AbortController();current.current=c;setBusy(asset.id);setStatus('');
  const valid=()=>!c.signal.aborted&&activeRef.current&&owner.current===scope&&current.current===c;
  try{
   if(action==='remove'){if(preview?.asset.id===asset.id)stopPreview();await removeSavedAsset(scope,asset.id,c.signal);if(valid()){setStatus('Asset removed from saved library.');void reload()}return;}
   const record=await readSavedAsset(scope,asset.id,c.signal);if(!record)throw Error('This asset is no longer available in the device library.');
   if(!valid())return;
   if(action==='preview'){
    stopPreview();const url=URL.createObjectURL(record.file);previewURL.current=url;setPreview({asset:record.asset,url});
   }else if(action==='download'){download(record.file);setStatus('Download started from saved device bytes. Keep the source and credit with your work.')}
   else if(onUseAsset){const message=await onUseAsset(record.file,record.asset,c.signal);if(valid())setStatus(message||'Saved file handed to the requesting tool without a browser download.')}
  }catch(e){if(valid())setStatus(message(e))}
  finally{if(current.current===c){current.current=null;setBusy('')}}
 }
 async function importFile(file:File){
  if(!active||current.current)return;
  if(!window.confirm('Confirm that you own this file or have permission to use it. Keep its original source and attribution with your work.'))return;
  const c=new AbortController(),scope=accountId;current.current=c;setBusy('import');setStatus('');
  try{await importSavedAsset(scope,file,c.signal);if(!c.signal.aborted&&owner.current===scope&&current.current===c){setStatus('File saved on this device.');void reload()}}
  catch(e){if(!c.signal.aborted&&owner.current===scope&&current.current===c)setStatus(message(e))}
  finally{if(current.current===c){current.current=null;setBusy('')}}
 }
 async function copyCredit(asset:SavedAssetMetadata){try{await navigator.clipboard.writeText(asset.credit);setStatus('Asset credit copied.')}catch{setStatus('Could not copy credit. Select the text instead.')}}
 const visibleItems=loadedScope===savedAssetScope(accountId)?items:[];
 const shown=visibleItems.filter(a=>(filter==='all'||a.kind===filter)&&[a.title,a.creator,a.source,a.filename].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const size=visibleItems.reduce((n,a)=>n+a.size,0);
 return <section className={styles.savedLibrary} aria-labelledby={key+'-saved'}>
  <header className={styles.savedHeader}><div><div className={styles.kicker}>PRIVATE DEVICE LIBRARY</div><h3 id={key+'-saved'}>Saved assets</h3><p>Keep reusable pictures and sound effects in this browser without downloading them to your device folder. Nothing is uploaded or synced. {accountId?'Only shown for your current Megan account.':'This is your separate guest-device library.'}</p></div><span className={styles.tag}>{visibleItems.length}/{MAX_SAVED_ASSETS} files · {(size/1048576).toFixed(1)}/{MAX_SAVED_ASSET_BYTES/1048576} MiB</span></header>
  <div className={styles.savedTools}><label htmlFor={key+'-search'}>Search saved files<input id={key+'-search'} value={query} onChange={e=>setQuery(e.target.value)} maxLength={160} placeholder="e.g. whoosh, car, mountain"/></label><label htmlFor={key+'-filter'}>Type<select id={key+'-filter'} value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">All assets</option><option value="audio">Audio / SFX</option><option value="image">Images</option></select></label><input ref={fileInput} type="file" hidden accept={SAVED_ASSET_ACCEPT} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importFile(f)}}/><button type="button" className={styles.primary} disabled={!active||!!busy} onClick={()=>fileInput.current?.click()}><Plus size={15}/> Import local asset</button></div>
  <p className={styles.count}>PNG, JPEG, WebP, MP3, OGG and WAV · 25 MiB per file. Freesound downloads here are indexed MP3/OGG previews, not guaranteed originals. Browser data deletion can remove saved copies.</p>
  {status&&<p role="status" className={styles.notice}>{status}</p>}
  {busy&&<p role="status" className={styles.notice}>Accessing device file… <button type="button" onClick={cancel}>Cancel</button></p>}
  {loading&&!visibleItems.length?<p role="status" className={styles.count}>Loading saved assets…</p>:!shown.length?<p className={styles.notice}>{visibleItems.length?'No saved files match your search.':'No saved assets yet. Save for later on a supported search result or import a file you may use.'}</p>:<div className={styles.results}>{shown.map(asset=><article className={styles.card} key={asset.id}>
   <div className={styles.title}>{asset.kind==='audio'?<AudioLines size={17}/>:<ImageIcon size={17}/>}<h3>{asset.title}</h3></div><div className={styles.meta}><span>{asset.mime.split('/')[1]?.toUpperCase()} · {(asset.size/1048576).toFixed(2)} MiB</span><span>{asset.source}</span><span>{asset.previewOnly?'Audio preview':asset.origin==='local'?'User-provided':'Indexed image'}</span>{asset.licenseUrl?<a href={asset.licenseUrl} target="_blank" rel="noopener noreferrer" className={styles.license}>{asset.license.toUpperCase()} {asset.licenseVersion}</a>:<span>User-provided</span>}</div>
   {preview?.asset.id===asset.id&&active&&(asset.kind==='image'?<div className={styles.savedImage}><img src={preview.url} alt={asset.title} onError={()=>{stopPreview();setStatus('Saved image could not be decoded.')}}/></div>:<div className={styles.player}><audio ref={audio} controls preload="metadata" aria-label={'Saved preview of '+asset.title} src={preview.url} onError={()=>{stopPreview();setStatus('Saved audio could not be decoded.')}}/></div>)}
   <div className={styles.mediaActions}>
    {preview?.asset.id===asset.id?<button type="button" onClick={stopPreview}><X size={13}/> Close saved preview</button>:<button type="button" disabled={!active||!!busy} onClick={()=>void run(asset,'preview')}><Play size={13}/> Preview saved file</button>}
    <button type="button" disabled={!active||!!busy} onClick={()=>void run(asset,'download')}><Download size={13}/> Download again</button>
    {onUseAsset&&<button type="button" disabled={!active||!!busy} onClick={()=>void run(asset,'use')}><FolderOpen size={13}/> Use saved file</button>}
    <button type="button" disabled={!active||!!busy} onClick={()=>void run(asset,'remove')}><Trash2 size={13}/> Remove saved asset</button>
   </div><details className={styles.credit}><summary>Saved source &amp; credit</summary><p>{asset.creator}</p>{asset.sourceUrl&&<a href={asset.sourceUrl} target="_blank" rel="noopener noreferrer">Verify original source</a>}<code>{asset.credit}</code><button type="button" onClick={()=>void copyCredit(asset)}><Copy size={13}/> Copy credit</button></details>
  </article>)}</div>}
  <p className={styles.count}>{onUseAsset?'Use saved file transfers the selected media without a browser download. Its source and credit remain here for reuse.':'Saved assets are separate from project media. Download again to use in other tools.'}</p>
 </section>
}
