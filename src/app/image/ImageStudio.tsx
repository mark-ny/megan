'use client';
import {WorkspaceToolLink,useWorkspaceToolShell} from '@/components/WorkspaceToolShell';
import {useEffect,useRef,useState,useMemo} from 'react';
import BrandIcon from '@/components/BrandIcon';
import MediaLibrary from '@/components/MediaLibrary';
import dynamic from 'next/dynamic';
import GeneratedImageLibrary,{saveGeneratedImage} from '@/components/GeneratedImageLibrary';
import type {SavedImage} from '@/lib/image-studio/saved-image-types';
import SaveToDrive from '@/components/SaveToDrive';
import {IMAGE_PROMPT_MAX,type ImageCatalog,type ImageQuote,type ImageRatio,type ImageSpec} from '@/lib/image-studio/types';
import styles from './image.module.css';
const LocalImageEditor=dynamic(()=>import('./LocalImageEditor'),{loading:()=> <p role="status">Loading local image editor…</p>});
const OpenverseAssetFinder=dynamic(()=>import('@/components/OpenverseAssetFinder'),{loading:()=> <p role="status">Loading asset finder…</p>});

type ImageDraft={id:string;owner:string|null;model:string;description:string;blob:Blob};
type Account={user:{id:string;email:string}|null;keys?:{openrouter?:boolean;cloudflare?:boolean};vaultAvailable?:boolean};
async function json<T>(url:string,init?:RequestInit):Promise<T>{
 const res=await fetch(url,{...init,cache:'no-store'});
 const body=await res.json();
 if(!res.ok)throw new Error(typeof body.error==='string'?body.error:'Request could not be completed.');
 return body as T;
}
function post(body:unknown):RequestInit{return {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)};}
export default function ImageStudio(){
 const shell=useWorkspaceToolShell();
 const [provider,setProvider]=useState<'cloudflare'|'openrouter'>('cloudflare');
 const [catalog,setCatalog]=useState<ImageCatalog|null>(null);
 const [catalogMessage,setCatalogMessage]=useState('Checking available image models…');
 const [localAccount,setAccount]=useState<Account|null>(null);
 const account=shell?shell.account:localAccount;
 const [saved,setSaved]=useState(true);
 const [key,setKey]=useState('');
 const [cfId,setCfId]=useState('');
 const [cfToken,setCfToken]=useState('');
 const [cfSaved,setCfSaved]=useState(true);
 const [cfPlan,setCfPlan]=useState(false);
 const [cfQuota,setCfQuota]=useState(false);
 const [freeOnly,setFreeOnly]=useState(true);
 const [modelId,setModelId]=useState('');
 const [ratio,setRatio]=useState<ImageRatio>('1:1');
 const [prompt,setPrompt]=useState('');
 const [quote,setQuote]=useState<ImageQuote|null>(null);
 const [approved,setApproved]=useState(false);
 const [busy,setBusy]=useState<'quote'|'generate'|null>(null);
 const [error,setError]=useState('');
 const [url,setUrl]=useState('');
 const [extension,setExtension]=useState('png');
 const [receipt,setReceipt]=useState('');
 const [draft,setDraft]=useState<ImageDraft|null>(null);
 const [saveState,setSaveState]=useState<'session'|'saving'|'saved'|'failed'>('session');
 const [saveNotice,setSaveNotice]=useState('');
 const [libraryGeneration,setLibraryGeneration]=useState(0);
 const [assetFinderOpen,setAssetFinderOpen]=useState(false);
 const [viewMode,setViewMode]=useState<'generate'|'manual'>('generate');
 const [manualMounted,setManualMounted]=useState(false);
 function openManual(){setManualMounted(true);setViewMode('manual')}
 const owner=account?.user?.id??null;
 const latestOwner=useRef(owner);latestOwner.current=owner;
 const currentImage=useRef<string|null>(null);
 const previousOwner=useRef(owner);
 const requestRef=useRef<AbortController|null>(null);
 const objectRef=useRef('');
 const locked=useRef(false);
 const catalogRequest=useRef<AbortController|null>(null);
 const mounted=useRef(false);
 const visibleDraft=draft?.owner===owner?draft:null;
 const visibleUrl=visibleDraft?url:'';
 useEffect(()=>{
  if(previousOwner.current===owner)return;
  previousOwner.current=owner;
  requestRef.current?.abort();
  currentImage.current=null;
  if(objectRef.current){URL.revokeObjectURL(objectRef.current);objectRef.current='';}
  setUrl('');setDraft(null);setReceipt('');setSaveState('session');setSaveNotice('');
 },[owner]);
 function previewImage(image:ImageDraft){
  if(!mounted.current||latestOwner.current!==image.owner)return;
  if(objectRef.current)URL.revokeObjectURL(objectRef.current);
  objectRef.current=URL.createObjectURL(image.blob);currentImage.current=image.id;
  setDraft(image);setUrl(objectRef.current);
  setExtension(image.blob.type.split('/')[1]==='jpeg'?'jpg':image.blob.type.split('/')[1]);
  setReceipt(image.description);
 }
 async function persist(image:ImageDraft){
  if(!image.owner||latestOwner.current!==image.owner||currentImage.current!==image.id)return;
  setSaveState('saving');setSaveNotice('');
  try{
   await saveGeneratedImage(image.owner,image);
   if(mounted.current&&latestOwner.current===image.owner&&currentImage.current===image.id){setSaveState('saved');setLibraryGeneration(v=>v+1);}
  }catch(e){
   if(mounted.current&&latestOwner.current===image.owner&&currentImage.current===image.id){setSaveState('failed');setSaveNotice((e instanceof Error?e.message:'Image could not be saved.')+' Your preview remains available. Retry saving or download; no model call is needed.');}
  }
 }
 function restoreImage(record:SavedImage,blob:Blob){
  if(!owner)return;
  previewImage({id:record.id,owner,model:record.model,description:record.description,blob});
  setSaveState('saved');setSaveNotice('');
 }
 function deleteImage(id:string){
  if(currentImage.current===id){setSaveState('session');setSaveNotice('Deleted from your account library. Download the current preview if needed.');}
 }
 function clearQuote(){setQuote(null);setApproved(false);setError('');}
 function refresh(){
  setCatalog(null);setCatalogMessage('Checking available image models…');clearQuote();setModelId('');
  catalogRequest.current?.abort();
  const controller=new AbortController();catalogRequest.current=controller;
  void json<ImageCatalog>('/api/image/models',{signal:controller.signal}).then(c=>{if(mounted.current&&!controller.signal.aborted){setCatalog(c);setCatalogMessage('')}}).catch(e=>{if(mounted.current&&!controller.signal.aborted)setCatalogMessage(e.message)});
 }
 useEffect(()=>{
  mounted.current=true;refresh();
  if(!shell)void json<Account>('/api/account').then(a=>{if(mounted.current){setAccount(a);setSaved(Boolean(a.user&&a.keys?.openrouter));setCfSaved(Boolean(a.user&&a.keys?.cloudflare))}}).catch(()=>{if(mounted.current){setSaved(false);setCfSaved(false)}});
  return ()=>{mounted.current=false;catalogRequest.current?.abort();requestRef.current?.abort();if(objectRef.current)URL.revokeObjectURL(objectRef.current)};
 // Initial catalog lookup only; no generation side effect.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 useEffect(()=>{if(shell&&account){setSaved(Boolean(account.user&&account.keys?.openrouter));setCfSaved(Boolean(account.user&&account.keys?.cloudflare));clearQuote();}},[shell?.account?.keys.openrouter,shell?.account?.keys.cloudflare]);
 const models=useMemo(()=>(catalog?.models||[]).filter(m=>!freeOnly||m.freeVariant),[catalog,freeOnly]);
 const selected=models.find(m=>m.id===modelId);
 const spec:ImageSpec={modelId,ratio,prompt:prompt.trim(),freeOnly};
 const openrouterReady=!!(selected&&prompt.trim()&&(saved?account?.user&&account?.keys?.openrouter:key.trim()));
 const cloudflareReady=Boolean(prompt.trim()&&(cfSaved?account?.user&&account.keys?.cloudflare:cfId.trim()&&cfToken.trim())&&cfPlan&&cfQuota);
 async function getQuote(){
  if(locked.current||!openrouterReady)return;
  locked.current=true;setBusy('quote');clearQuote();
  const controller=new AbortController();requestRef.current=controller;
  try{const q=await json<ImageQuote>('/api/image/quote',{...post(spec),signal:controller.signal});setQuote(q)}
  catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Could not obtain a quote.')}
  finally{locked.current=false;requestRef.current=null;if(mounted.current)setBusy(null)}
 }
 async function generate(){
  if(locked.current)return;
  if(provider==='openrouter'&&(!openrouterReady||!quote||(!quote.free&&!approved)))return;
  if(provider==='cloudflare'&&!cloudflareReady)return;
  locked.current=true;setBusy('generate');setError('');
  const controller=new AbortController();requestRef.current=controller;
  const generatingOwner=owner;
  try{
   const body=provider==='cloudflare'?{...(cfSaved?{useSavedKey:true,accountId:account?.user?.id}:{useSavedKey:false,accountId:cfId.trim(),apiToken:cfToken.trim()}),prompt:prompt.trim(),confirmFreePlan:cfPlan,confirmRemainingAllowance:cfQuota}
    :{...spec,useSavedKey:saved,...(saved?{accountId:account?.user?.id}:{apiKey:key.trim()}),approval:{quoteId:quote!.quoteId,estimatedUsd:quote!.estimatedUsd,confirmed:true,paidConfirmed:approved}};
   const response=await fetch(provider==='cloudflare'?'/api/image/cloudflare':'/api/image',{...post(body),signal:controller.signal,cache:'no-store'});
   if(!response.ok){let msg='Generation failed. Check provider usage before retrying.';try{const data=await response.json();if(typeof data.error==='string')msg=data.error}catch{}throw new Error(msg);}
   const mime=response.headers.get('Content-Type')||'';
   if(!['image/png','image/jpeg','image/webp'].includes(mime))throw new Error('The provider returned an unexpected file type.');
   const blob=await response.blob();
   if(!blob.size||blob.size>4_000_000)throw new Error('Image size is out of range; the provider may have charged.');
   if(!mounted.current||controller.signal.aborted||latestOwner.current!==generatingOwner)return;
   const actual=response.headers.get('X-Megan-Actual-Cost-USD');
   const description=provider==='cloudflare'?'Cloudflare • FLUX.1-schnell · Check your daily allowance':actual!==null?'Provider-reported cost: $'+actual:'Quoted estimate: $'+quote!.estimatedUsd.toFixed(4)+' · Check provider activity';
   const image:ImageDraft={id:'img-'+crypto.randomUUID(),owner:generatingOwner,blob,model:provider==='cloudflare'?'Cloudflare / FLUX.1-schnell':modelId,description};
   previewImage(image);setSaveNotice('');
   if(generatingOwner)await persist(image);
   else setSaveState('session');
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message+' No automatic retry.':'Generation unavailable. Check provider activity.')}
  finally{locked.current=false;requestRef.current=null;if(mounted.current){setBusy(null);setApproved(false);setQuote(null);setCfQuota(false)}}
 }
 return <div className={styles.studio}>
  <nav className={`${styles.nav} workspace-standalone-nav`}><a className={styles.brand} href="/"><span><BrandIcon/></span>Megan<span className={styles.dot}>.</span><small>AI WORKSPACE</small></a><WorkspaceToolLink className={styles.back} href="/workspace">← Workspace</WorkspaceToolLink></nav>
  <main className={styles.main}>
   <div className={styles.eyebrow}><span className={styles.signal}/> CREATIVE STUDIO / 01</div>
   <header className={styles.hero}><div><h1>Image<br/><em>Studio.</em></h1><p>Give an idea a visual form. Create original images with your own model access; signed-in images are automatically saved privately to your account.</p></div><div className={styles.number}>01<span> / GENERATE</span></div></header>
   <div role="group" aria-label="Image Studio mode" className={styles.modeSwitch}><button type="button" aria-pressed={viewMode==='generate'} onClick={()=>setViewMode('generate')}>Generate & library</button><button type="button" aria-pressed={viewMode==='manual'} onClick={openManual}>Manual edit</button></div>
   {manualMounted&&<div hidden={viewMode!=='manual'}><LocalImageEditor key={owner?'account:'+owner:'guest'} owner={owner} generated={visibleDraft?{blob:visibleDraft.blob,name:'Generated image'}:null} onGenerate={()=>setViewMode('generate')}/></div>}
   <div hidden={viewMode!=='generate'}>
   <button type="button" className={styles.assetToggle} aria-expanded={assetFinderOpen} onClick={()=>setAssetFinderOpen(v=>!v)}>{assetFinderOpen?'Hide Openverse assets':'Find free images & sound effects'}</button>
   {assetFinderOpen&&<OpenverseAssetFinder key={owner||'guest'} accountId={owner} initialKind="image" active={shell?.active!==false}/>}
   <div className={styles.columns} data-workspace-columns>
    <section className={styles.panel} aria-label="Image creation controls">
     <div className={styles.label}>01 / PROVIDER</div>
     <div role="group" aria-label="Image provider" className={styles.switch}>
      <button disabled={!!busy} aria-pressed={provider==='cloudflare'} onClick={()=>{setProvider('cloudflare');clearQuote()}}>Cloudflare <small>Free allowance</small></button>
      <button disabled={!!busy} aria-pressed={provider==='openrouter'} onClick={()=>{setProvider('openrouter');clearQuote()}}>OpenRouter <small>Live pricing</small></button>
     </div>
     <fieldset disabled={!!busy} className={styles.fieldset}>
      {provider==='cloudflare'?<>
       <div className={styles.info}><strong>FLUX.1-schnell</strong><p>10,000 free neurons daily on Workers Free, shared across your account. Free plan calls stop at the quota; a paid plan can charge overages. Megan cannot verify your plan or remaining quota.</p><a href="https://developers.cloudflare.com/workers-ai/get-started/rest-api/" target="_blank" rel="noreferrer">Set up Cloudflare API access ↗</a></div>
       {account?.user&&account.keys?.cloudflare&&<label className={styles.check}><input type="checkbox" checked={cfSaved} onChange={e=>{setCfSaved(e.target.checked);setCfPlan(false);setCfQuota(false)}}/> Use my saved Cloudflare connection</label>}
       {!cfSaved&&<><label className={styles.field}>Cloudflare account ID<input value={cfId} onChange={e=>{setCfId(e.target.value);setCfPlan(false);setCfQuota(false)}} placeholder="32-character account ID" autoComplete="off" maxLength={32}/></label>
       <label className={styles.field}>Workers AI API token<input type="password" value={cfToken} onChange={e=>{setCfToken(e.target.value);setCfPlan(false);setCfQuota(false)}} autoComplete="off" placeholder="Scoped Workers AI token" maxLength={200}/></label>
       </>}
       <div className={styles.hint}>{cfSaved?'Saved credentials are decrypted only on the server when you generate.':'Session-only credentials are not stored here.'} <WorkspaceToolLink href="/workspace?connections=1">Manage saved keys in Connections ↗</WorkspaceToolLink>. Model-controlled image dimensions; 4 diffusion steps.</div>
      </>:<>
       <div className={styles.providerHead}><span>{catalog?catalog.freeCount+' free image variants listed':catalogMessage}</span><button type="button" onClick={refresh}>Refresh ↻</button></div>
       <div role="group" aria-label="Price filter" className={styles.switch}>
        <button aria-pressed={freeOnly} onClick={()=>{setFreeOnly(true);setModelId('');clearQuote()}}>Free only</button><button aria-pressed={!freeOnly} onClick={()=>{setFreeOnly(false);setModelId('');clearQuote()}}>Show paid models</button>
       </div>
       {catalog&&freeOnly&&!models.length&&<div className={styles.info}>No free image-output variants listed right now. Free text and vision models cannot generate images. Switch to Cloudflare or review paid models.</div>}
       <label className={styles.field}>Image model<select value={modelId} onChange={e=>{setModelId(e.target.value);const m=models.find(m=>m.id===e.target.value);setRatio(m?.ratios[0]||'1:1');clearQuote()}} disabled={!models.length}><option value="">Choose a model</option>{models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
       <label className={styles.field}>Aspect ratio<select value={ratio} onChange={e=>{setRatio(e.target.value as ImageRatio);clearQuote()}} disabled={!selected}>{(selected?.ratios||['1:1']).map(r=><option key={r}>{r}</option>)}</select></label>
       {account?.user&&account.keys?.openrouter&&<label className={styles.check}><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/> Use my saved OpenRouter key</label>}
       {!saved&&<label className={styles.field}>OpenRouter key (session only)<input type="password" value={key} onChange={e=>setKey(e.target.value)} maxLength={512} placeholder="sk-or-v1-…" autoComplete="off"/></label>}
       <div className={styles.hint}>Manage your shared OpenRouter key in <WorkspaceToolLink href="/workspace?connections=1">Connections ↗</WorkspaceToolLink>. Google direct image APIs currently require paid access. OpenRouter quotes only verified fixed-price endpoints; unsupported models are excluded at quote time.</div>
      </>}
      <label className={styles.field}><span className={styles.label}>02 / DESCRIBE YOUR IMAGE</span><textarea placeholder="A cinematic architectural concept, glass and concrete, soft morning light…" value={prompt} onChange={e=>{setPrompt(e.target.value);clearQuote();setCfQuota(false)}} maxLength={IMAGE_PROMPT_MAX} rows={6}/><span className={styles.counter}>{prompt.length} / {IMAGE_PROMPT_MAX}</span></label>
      {provider==='cloudflare'?<>
       <label className={styles.check}><input type="checkbox" checked={cfPlan} onChange={e=>setCfPlan(e.target.checked)}/> I checked that this is a Workers Free account (not Workers Paid).</label>
       <label className={styles.check}><input type="checkbox" checked={cfQuota} onChange={e=>setCfQuota(e.target.checked)}/> I checked today's remaining allowance. Generate one image only.</label>
       <button className={styles.primary} disabled={!cloudflareReady} onClick={generate}>{busy==='generate'?'Generating…':'Generate with FLUX ↗'}</button>
      </>:<>
       <button className={styles.primary} disabled={!openrouterReady} onClick={getQuote}>{busy==='quote'?'Checking pricing…':'Check one-image quote ↗'}</button>
       {quote&&<div className={styles.quote}><span className={styles.label}>03 / LIVE QUOTE</span><strong>${quote.estimatedUsd.toFixed(4)} <small>USD / one image</small></strong><p>{quote.providerName} · {quote.ratio} {quote.resolution||''}. Pinned provider; no fallback. Price is an estimate; the provider bills actual use, even if output fails.</p>{!quote.free&&<label className={styles.check}><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> I approve this estimated charge for one image.</label>}<button className={styles.primary} disabled={!quote.free&&!approved} onClick={generate}>{busy==='generate'?'Generating…':'Generate one image ↗'}</button></div>}
      </>}
     </fieldset>
     {error&&<div role="alert" className={styles.error}>{error}</div>}
     <p className={styles.hint}>Text-to-image only. Reference editing is not enabled yet. No automatic fallback or retry; one request per click.</p>
    </section>
    <section className={styles.preview} aria-label="Generated image preview">
     <div className={styles.previewHead}><span>OUTPUT / LIVE CANVAS</span><span className={styles.signal}/></div>
     <div className={styles.canvas}>
      {visibleUrl?<>{/* Object URLs are generated or opened from private saved bytes. */}<img src={visibleUrl} decoding="async" alt="Generated image preview"/></>:<div className={styles.placeholder}><svg viewBox="0 0 100 100" aria-hidden="true"><rect x="3" y="3" width="94" height="94" rx="4" fill="none" stroke="currentColor"/><circle cx="69" cy="28" r="10" fill="none" stroke="currentColor"/><path d="M4 78 34 38 54 65 75 48 96 75" stroke="currentColor" fill="none"/></svg><p>{busy==='generate'?'Your image is rendering…':'A blank canvas. An open possibility.'}</p><span>{busy==='generate'?'Do not resubmit while the request runs.':'Your generated image will appear here.'}</span></div>}
     </div>
     <div className={styles.previewFoot}>{visibleUrl?<><span>{receipt}</span><a download={'megan-image.'+extension} href={visibleUrl}>Download ↓</a></>:<span>Private {owner?'account':'session'} · PNG/JPEG/WebP · Up to 4 MB</span>}</div>
     {visibleDraft&&<div className="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" className="rounded-xl border border-[var(--line)] px-3 py-2 text-xs" onClick={openManual}>Open Manual edit ↗</button>
      <span role="status" className="text-xs text-[var(--muted)]">{saveState==='saving'?'Saving image privately…':saveState==='saved'?'Saved privately to your account.':saveState==='failed'?'Image not saved to your account.':owner?'Preview only · not in saved images.':'Guest preview only. Download before leaving.'}</span>
      {saveState==='failed'&&<button type="button" className="rounded-xl border border-[var(--line)] px-3 py-2 text-xs" disabled={Boolean(busy)} onClick={()=>void persist(visibleDraft)}>Retry image save</button>}
      {owner&&<SaveToDrive filename={'megan-image.'+extension} mimeType={visibleDraft.blob.type} content={visibleDraft.blob} accountId={owner}/>}
      {saveNotice&&<p role="alert" className="w-full text-xs text-[var(--muted)]">{saveNotice}</p>}
     </div>}
     {owner&&<GeneratedImageLibrary key={owner} accountId={owner} generation={libraryGeneration} disabled={Boolean(busy)||saveState==='saving'} onRestore={restoreImage} onDelete={deleteImage}/>}
     {owner&&<details className="mt-3 text-xs text-[var(--muted)]"><summary>Older image metadata receipts</summary><MediaLibrary key={owner} accountId={owner} kind="image" disabled={Boolean(busy)}/></details>}
    </section>
   </div>
   </div>
   <footer className={styles.footer}>MEGAN. / IMAGE STUDIO <span>CREATE WITH INTENT.</span></footer>
  </main>
 </div>
}
