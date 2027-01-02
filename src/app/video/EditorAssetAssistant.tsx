'use client';
import {useEffect,useRef,useState} from 'react';
import {Search,Sparkles,X} from 'lucide-react';
import OpenverseAssetFinder from '@/components/OpenverseAssetFinder';
import {directAssetPlan,planWithAI,MAX_ASSET_PROMPT,type AssetAssistantInput,type AssistantKind,type AssistantPlan} from '@/lib/openverse/asset-assistant';
import type {SavedAssetUse} from '@/components/SavedAssetLibrary';
import type {AssetSearch} from '@/lib/openverse/search';
import styles from './editor-asset-assistant.module.css';

type SearchRequest=AssetSearch&{requestId:string|number};
type Props={accountId:string|null;active?:boolean;onUseAsset?:SavedAssetUse};
/** Asset lookup stays in the current edit. No timeline, video, image or file
 * metadata is attached to the optional model request. */
export default function EditorAssetAssistant(props:Props){
 return <Assistant key={props.accountId??'guest'} {...props}/>;
}
function Assistant({accountId,active=true,onUseAsset}:Props){
 const [prompt,setPrompt]=useState(''),[kind,setKind]=useState<AssistantKind>('auto'),[license,setLicense]=useState<AssetSearch['license']>('cc0');
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[plan,setPlan]=useState<AssistantPlan|null>(null),[error,setError]=useState(''),[externalSearch,setExternalSearch]=useState<SearchRequest>();
 const request=useRef<AbortController|null>(null),seq=useRef(0),scope=useRef({accountId,active});
 scope.current={accountId,active};
 const stop=()=>{request.current?.abort();request.current=null;setBusy(false)};
 useEffect(()=>{setReady(true);return()=>{request.current?.abort();request.current=null}},[]);
 useEffect(()=>{if(!active){stop();setExternalSearch(undefined)}},[active]);
 async function run(withAI:boolean){
  if(!ready||!accountId||!active||request.current)return;
  const controller=new AbortController(),owner=accountId,raw:AssetAssistantInput={prompt,kind,license};
  request.current=controller;setBusy(true);setPlan(null);setError('');
  try{
   const value:AssistantPlan=withAI?await planWithAI(owner,raw,controller.signal):{search:directAssetPlan(raw),method:'direct'};
   if(controller.signal.aborted||request.current!==controller||scope.current.accountId!==owner||!scope.current.active)return;
   setPlan(value);
   setExternalSearch({...value.search,requestId:++seq.current});
  }catch(e){
   if(!controller.signal.aborted&&request.current===controller&&scope.current.accountId===owner&&scope.current.active)setError(e instanceof Error?e.message:'Could not plan the asset search.');
  }finally{if(request.current===controller){request.current=null;setBusy(false)}}
 }
 const disabled=!ready||!accountId||!active||busy||prompt.trim().length<2;
 return <section className={styles.assistant} aria-label="Editor asset assistant">
  <div className={styles.head}><div><p className={styles.kicker}><Sparkles size={14} aria-hidden/> EDITOR ASSISTANT</p><h2>Find assets for this edit.</h2><p>Describe a sound effect or image. Megan searches the same licensed-asset finder below without leaving your timeline.</p></div><span className={styles.badge}>Free-only</span></div>
  {!accountId&&<p className={styles.notice}>Sign in to search and save assets with your account on this device.</p>}
  <form onSubmit={e=>{e.preventDefault();void run(true)}} className={styles.form}>
   <label className={styles.prompt}>Describe the asset<textarea aria-label="Describe the asset" value={prompt} maxLength={MAX_ASSET_PROMPT} rows={2} placeholder="A deep cinematic whoosh for a fast transition…" onChange={e=>setPrompt(e.target.value)} disabled={!ready||busy||!active}/><small>{prompt.length}/{MAX_ASSET_PROMPT}</small></label>
   <div className={styles.options}>
    <label>Asset type<select aria-label="Assistant asset type" value={kind} onChange={e=>setKind(e.target.value as AssistantKind)} disabled={!ready||busy||!active}><option value="auto">Auto detect</option><option value="audio">Sound effects</option><option value="image">Images</option></select></label>
    <label>License<select aria-label="Assistant license filter" value={license} onChange={e=>setLicense(e.target.value as AssetSearch['license'])} disabled={!ready||busy||!active}><option value="cc0">CC0 only</option><option value="commercial">CC0 / PDM / CC BY</option></select></label>
   </div>
   <div className={styles.actions}>
    <button type="submit" disabled={disabled} className={styles.primary}><Sparkles size={16} aria-hidden/> {busy?'Preparing search…':'Find with free AI'}</button>
    <button type="button" disabled={disabled} onClick={()=>void run(false)}><Search size={16} aria-hidden/> Search directly</button>
    {busy&&<button type="button" onClick={stop}><X size={16} aria-hidden/> Cancel</button>}
   </div>
   <p className={styles.privacy}>Free AI sends only your description and chosen asset type to your connected free OpenRouter model. Direct search works without an AI key. Search terms go to Openverse. No timeline or source footage is sent. Use in editor, Save for later and optional downloads each require your click. Saved assets can be explicitly copied into the editor.</p>
  </form>
  {error&&<p role="alert" className={styles.notice}>{error}</p>}
  {plan&&<div className={styles.notice} role="status"><strong>{plan.method==='ai'?'Free AI search plan':'Direct search plan'}</strong><span>{plan.search.kind==='audio'?'Sound effects':'Images'} · {plan.search.query} · {plan.search.license==='cc0'?'CC0':'Commercial-use index'}{plan.model?' · '+plan.model:''}</span>{plan.notice&&<p>{plan.notice}</p>}</div>}
  <OpenverseAssetFinder {...{accountId,active,initialKind:'audio' as const,externalSearch,onUseAsset}}/>
 </section>;
}
