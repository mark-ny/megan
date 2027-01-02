'use client';
import {useEffect,useRef,useState} from 'react';
import type {LocalAsset} from '@/lib/manual-editor/media';
import type {Project,Speed,Aspect} from '@/lib/manual-editor/timeline';
import {applyReferenceTemplate,parseReferenceTemplate,templateDuration,validateReferenceTemplate,TEMPLATE_MAX_BYTES,type ReferenceTemplate,type ShotBinding,type ReferenceShot} from '@/lib/reference-template/model';
import {extractReferenceTemplate} from '@/lib/reference-template/sample';
import styles from './reference-template.module.css';

type Props={assets:readonly LocalAsset[];active:boolean;disabled:boolean;onApply:(project:Project)=>void;onBusyChange?:(busy:boolean)=>void};
const seconds=(ms:number)=>(ms/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const message=(e:unknown)=>e instanceof Error?e.message:'Reference template operation failed.';
const emptyBinding=(id:string):ShotBinding=>({slotId:id,assetId:'',inMs:0,speed:1});
function LengthField({shot,disabled,commit}:{shot:ReferenceShot;disabled:boolean;commit:(ms:number)=>boolean}){
 const [draft,setDraft]=useState(seconds(shot.durationMs));
 useEffect(()=>setDraft(seconds(shot.durationMs)),[shot.durationMs]);
 return <label>Duration (s)<input aria-label={shot.id+' duration seconds'} type="number" min=".1" max="60" step=".001" value={draft} disabled={disabled} onChange={e=>setDraft(e.target.value)} onBlur={()=>{const n=Number(draft)*1000;if(!commit(Math.round(n)))setDraft(seconds(shot.durationMs));}}/></label>
}
export default function ReferenceTemplateExtractor({assets,active,disabled,onApply,onBusyChange}:Props){
 const [template,setTemplate]=useState<ReferenceTemplate|null>(null),[file,setFile]=useState<File|null>(null),[bindings,setBindings]=useState<ShotBinding[]>([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const mounted=useRef(false),operation=useRef<AbortController|null>(null),jsonInput=useRef<HTMLInputElement>(null),fileInput=useRef<HTMLInputElement>(null);
 const busyCallback=useRef(onBusyChange);busyCallback.current=onBusyChange;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;operation.current?.abort();busyCallback.current?.(false)}},[]);
 useEffect(()=>{if(!active||disabled)operation.current?.abort()},[active,disabled]);
 const locked=disabled||busy||!active;
 function adopt(next:ReferenceTemplate){
  setTemplate(next);setBindings(next.shots.map(s=>emptyBinding(s.id)));setError('');setNotice('Editable template ready. Select replacement footage for each shot.');
 }
 async function analyze(){
  if(!file||locked||operation.current)return;
  const controller=new AbortController();operation.current=controller;setBusy(true);busyCallback.current?.(true);setProgress(0);setError('');setNotice('Analyzing local frames with Blood…');
  try{const next=await extractReferenceTemplate(file,{signal:controller.signal,onProgress:p=>{if(mounted.current&&!controller.signal.aborted)setProgress(p)}});
   if(mounted.current&&!controller.signal.aborted){adopt(next);setFile(null);if(fileInput.current)fileInput.current.value='';}
  }catch(e){if(mounted.current){if(controller.signal.aborted)setNotice('Analysis cancelled. Your previous template is unchanged.');else{setError(message(e));setNotice('Reference analysis did not complete.');}}}
  finally{if(operation.current===controller)operation.current=null;if(mounted.current){setBusy(false);busyCallback.current?.(false)}}
 }
 function modify(raw:ReferenceTemplate):boolean{try{setTemplate(validateReferenceTemplate(raw));setError('');return true}catch(e){setError(message(e));return false}}
 function bind(id:string,patch:Partial<ShotBinding>){setBindings(old=>old.map(b=>b.slotId===id?{...b,...patch}:b));setError('')}
 function download(){if(!template||locked)return;const url=URL.createObjectURL(new Blob([JSON.stringify(template,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='megan-reference-template.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 async function importFile(f?:File){
  if(!f||locked)return;
  try{if(f.size>TEMPLATE_MAX_BYTES)throw Error('Template JSON exceeds 32 KB.');const next=parseReferenceTemplate(await f.text());if(mounted.current)adopt(next)}
  catch(e){if(mounted.current)setError(message(e))}finally{if(jsonInput.current)jsonInput.current.value=''}
 }
 function apply(){
  if(!template||locked)return;
  try{const next=applyReferenceTemplate(template,assets.map(a=>a.meta),bindings);if(!window.confirm('Replace the open timeline with this editable template using your selected local replacement videos? Your original files and saved device projects stay unchanged.'))return;onApply(next);setNotice('Applied to the timeline. Trim, reorder, style and export the replacement edit there.');setError('')}
  catch(e){setError(message(e))}
 }
 return <details className={styles.extractor} aria-label="Reference template extractor">
  <summary>Extract a video template <span>Blood · device only</span></summary>
  <p>Turn a local reference into reusable shot timing and media placeholders. Blood analyzes sampled visuals in this browser. No original footage, audio, text, or effect assets are copied. Cut boundaries and motion estimates are approximate.</p>
  <div className={styles.controls}>
   <label>Local reference (MP4, WebM or MOV; max 60s)<input ref={fileInput} aria-label="Local reference video" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" disabled={locked} onChange={e=>{setFile(e.target.files?.[0]??null);setError('')}}/></label>
   <button disabled={!file||locked} onClick={()=>void analyze()}>Extract with Blood</button>
   <input ref={jsonInput} aria-label="Import reference template JSON" type="file" accept="application/json,.json" hidden disabled={locked} onChange={e=>void importFile(e.target.files?.[0])}/>
   <button disabled={locked} onClick={()=>jsonInput.current?.click()}>Import template JSON</button>
   {busy&&<><progress max={1} value={progress} aria-label="Reference analysis progress"/><button onClick={()=>operation.current?.abort()}>Cancel extraction</button></>}
  </div>
  {(notice||error)&&<p aria-live="polite" className={error?styles.error:styles.notice}>{error||notice}</p>}
  {template&&<>
    <div className={styles.controls}><label>Template name<input aria-label="Template name" maxLength={120} value={template.title} disabled={locked} onChange={e=>modify({...template,title:e.target.value})}/></label>
    <label>Canvas<select aria-label="Template aspect" value={template.aspect} disabled={locked} onChange={e=>modify({...template,aspect:e.target.value as Aspect})}><option>9:16</option><option>16:9</option><option>1:1</option></select></label>
    <button disabled={locked} onClick={download}>Download template JSON</button></div>
    <p><strong>{template.shots.length} shot{template.shots.length===1?'':'s'} · {seconds(templateDuration(template))}s target timeline</strong><br/>Observed: {template.observed.width}×{template.observed.height}, {seconds(template.observed.durationMs)}s reference, {template.observed.sampleCount} visual samples. Estimated cut timing within sample intervals (~{template.observed.samplePeriodMs}ms), not exact original edit settings.</p>
    <div className={styles.shots} aria-label="Editable template shots">{template.shots.map((s,i)=>{
     const b=bindings[i]??emptyBinding(s.id);
     return <div className={styles.shot} key={s.id}>
      <strong>Shot {i+1}</strong><small>Reference {seconds(s.referenceStartMs)}–{seconds(s.referenceEndMs)}s · estimated {s.boundaryStrength===null?'start':'cut strength '+Math.round(s.boundaryStrength/10)+'/100'} · visual change {Math.round(s.motionChange/10)}/100</small>
      <LengthField shot={s} disabled={locked} commit={durationMs=>modify({...template,shots:template.shots.map(x=>x.id===s.id?{...x,durationMs}:x)})}/>
      <label>Replacement<select aria-label={s.id+' replacement footage'} disabled={locked} value={assets.some(a=>a.meta.id===b.assetId)?b.assetId:''} onChange={e=>bind(s.id,{assetId:e.target.value,inMs:0})}><option value="">Select local media…</option>{assets.map(a=><option key={a.meta.id} value={a.meta.id}>{a.meta.name} ({seconds(a.meta.durationMs)}s)</option>)}</select></label>
      <label>Source start (s)<input aria-label={s.id+' source start seconds'} type="number" min="0" max="3600" step=".001" disabled={locked} value={b.inMs/1000} onChange={e=>{const n=Math.round(Number(e.target.value)*1000);if(Number.isSafeInteger(n)&&n>=0&&n<=3600000)bind(s.id,{inMs:n})}}/></label>
      <label>Speed<select aria-label={s.id+' replacement speed'} disabled={locked} value={b.speed} onChange={e=>bind(s.id,{speed:Number(e.target.value) as Speed})}><option value="0.5">0.5×</option><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
     </div>
    })}</div>
    <p>Use your own local media from the editor's media bin. You can reuse a source for multiple slots. Replacement speed is chosen manually; it is not inferred from the reference. Audio starts muted and may be adjusted in the editor. Templates use editable hard cuts, not detected dissolves, 3D reconstructions or recreated tracks.</p>
    <button disabled={locked||bindings.length!==template.shots.length||bindings.some(b=>!assets.some(a=>a.meta.id===b.assetId))} aria-label="Apply template to timeline" onClick={apply}>Apply template to timeline</button>
  </>}
 </details>
}
