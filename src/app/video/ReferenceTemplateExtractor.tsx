'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {disposeMedia,type LocalAsset} from '@/lib/manual-editor/media';
import {assetKind,DEFAULT_CLIP_VISUAL,DEFAULT_TEMPLATE_STYLE,type Project,type Speed,type Aspect,type TemplateStyle} from '@/lib/manual-editor/timeline';
import {applyReferenceTemplate,parseReferenceTemplate,templateDuration,validateReferenceTemplate,TEMPLATE_MAX_BYTES,type ReferenceTemplate,type ShotBinding,type ReferenceShot} from '@/lib/reference-template/model';
import {extractReferenceTemplate} from '@/lib/reference-template/sample';
import {convertTemplateStill} from '@/lib/reference-template/stills';
import TemplateStyleControls from './TemplateStyleControls';
import {autoBindTemplate,aspectLabel,replacementKind} from './reference-template-bindings';
import styles from './reference-template.module.css';

type Props={assets:readonly LocalAsset[];active:boolean;disabled:boolean;onApply:(project:Project,generated?:readonly LocalAsset[])=>void;onImportReplacements?:(files:readonly File[],signal:AbortSignal)=>Promise<readonly LocalAsset[]>;onBusyChange?:(busy:boolean)=>void};
const seconds=(ms:number)=>(ms/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const message=(e:unknown)=>e instanceof Error?e.message:'Reference template operation failed.';
const emptyBinding=(id:string):ShotBinding=>({slotId:id,assetId:'',inMs:0,speed:1});
function LengthField({shot,disabled,commit}:{shot:ReferenceShot;disabled:boolean;commit:(ms:number)=>boolean}){
 const [draft,setDraft]=useState(seconds(shot.durationMs));
 useEffect(()=>setDraft(seconds(shot.durationMs)),[shot.durationMs]);
 return <label>Duration (s)<input aria-label={shot.id+' duration seconds'} type="number" min=".1" max="60" step=".001" value={draft} disabled={disabled} onChange={e=>setDraft(e.target.value)} onBlur={()=>{const n=Number(draft)*1000;if(!commit(Math.round(n)))setDraft(seconds(shot.durationMs));}}/></label>
}
export default function ReferenceTemplateExtractor({assets,active,disabled,onApply,onImportReplacements,onBusyChange}:Props){
 const [template,setTemplate]=useState<ReferenceTemplate|null>(null),[file,setFile]=useState<File|null>(null),[bindings,setBindings]=useState<ShotBinding[]>([]),[busy,setBusy]=useState(''),[progress,setProgress]=useState(0),[notice,setNotice]=useState(''),[error,setError]=useState(''),[previewId,setPreviewId]=useState('');
 const stillCache=useRef(new Map<string,{id:string;duration:number}>());
 const mounted=useRef(false),operation=useRef<AbortController|null>(null),jsonInput=useRef<HTMLInputElement>(null),fileInput=useRef<HTMLInputElement>(null),replacementInput=useRef<HTMLInputElement>(null);
 const selectable=useMemo(()=>assets.filter(a=>replacementKind(a.meta)),[assets]);
 const busyCallback=useRef(onBusyChange);busyCallback.current=onBusyChange;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;operation.current?.abort();busyCallback.current?.(false)}},[]);
 useEffect(()=>{if(!active||disabled){operation.current?.abort();setPreviewId('')}},[active,disabled]);
 const locked=disabled||!!busy||!active;
 function adopt(next:ReferenceTemplate){
  setTemplate(next);setBindings(next.shots.map(s=>emptyBinding(s.id)));setError('');setPreviewId('');setNotice('Template ready. Add ordered replacement photos or videos, then review the generated edit.');
 }
 function begin(kind:string){const c=new AbortController();operation.current=c;setBusy(kind);busyCallback.current?.(true);setProgress(0);setError('');setPreviewId('');return c}
 function finish(c:AbortController){if(operation.current===c)operation.current=null;if(mounted.current){setBusy('');busyCallback.current?.(false)}}
 async function analyze(){
  if(!file||locked||operation.current)return;
  const controller=begin('extract');setNotice('Analyzing local frames with Blood…');
  try{const next=await extractReferenceTemplate(file,{signal:controller.signal,onProgress:p=>{if(mounted.current&&!controller.signal.aborted)setProgress(p)}});
   if(mounted.current&&!controller.signal.aborted){adopt(next);setFile(null);if(fileInput.current)fileInput.current.value='';}
  }catch(e){if(mounted.current){if(controller.signal.aborted)setNotice('Analysis cancelled. Your previous template is unchanged.');else{setError(message(e));setNotice('Reference analysis did not complete.');}}}
  finally{finish(controller)}
 }
 function modify(raw:ReferenceTemplate):boolean{try{setTemplate(validateReferenceTemplate(raw));setError('');return true}catch(e){setError(message(e));return false}}
 function bind(id:string,patch:Partial<ShotBinding>){setBindings(old=>old.map(b=>b.slotId===id?{...b,...patch}:b));setError('');setPreviewId('')}
 function autoFill(media:readonly LocalAsset[]){
  if(!template)return;
  try{
   const result=autoBindTemplate(template,media.map(a=>a.meta));setTemplate(result.template);setBindings(result.bindings);setPreviewId('');
   setNotice('Filled '+result.bindings.length+' slots in file order.'+(result.reused?' Reused selected media where there were more shots than files.':'')+(result.shortened?' '+result.shortened+' short slot(s) reduced to fit available footage.':'')+' Review every slot before applying.');setError('')
  }catch(e){setError(message(e))}
 }
 async function importReplacements(files:readonly File[]){
  if(!template||!files.length||locked||operation.current||!onImportReplacements)return;
  const c=begin('import');setNotice('Reading your local replacement media…');
  try{const accepted=await onImportReplacements(files,c.signal);if(mounted.current&&!c.signal.aborted)autoFill(accepted)}
  catch(e){if(mounted.current)setError(message(e))}
  finally{if(replacementInput.current)replacementInput.current.value='';finish(c)}
 }
 function preset(kind:'clean'|'dynamic'|'smooth'){
  if(!template)return;
  const shots=template.shots.map((s,i)=>{
   let style:TemplateStyle={...DEFAULT_TEMPLATE_STYLE};
   if(kind==='dynamic')style={motion:i%2===0?'zoom-in':'zoom-out',transitionIn:i===0?'cut':i===1?'flash-white':'wipe-right',transitionOut:'cut',transitionMs:150,intensity:.65};
   if(kind==='smooth')style={motion:i%2===0?'zoom-in':'pan-left',transitionIn:i===0?'fade-black':'wipe-right',transitionOut:i===template.shots.length-1?'fade-black':'cut',transitionMs:250,intensity:.4};
   return {...s,style};
  });
  if(modify({...template,shots}))setNotice('Applied your selected original effect preset to all shots. Every setting remains editable.')
 }
 function download(){if(!template||locked)return;const url=URL.createObjectURL(new Blob([JSON.stringify(template,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='megan-reference-template.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 async function importFile(f?:File){
  if(!f||locked)return;
  try{if(f.size>TEMPLATE_MAX_BYTES)throw Error('Template JSON exceeds 32 KB.');const next=parseReferenceTemplate(await f.text());if(mounted.current)adopt(next)}
  catch(e){if(mounted.current)setError(message(e))}finally{if(jsonInput.current)jsonInput.current.value=''}
 }
 async function apply(){
  if(!template||locked||operation.current)return;
  const missing=bindings.some(b=>!selectable.some(a=>a.meta.id===b.assetId));if(missing){setError('Choose replacement media for every shot first.');return}
  if(!window.confirm('Replace the open timeline with the selected local replacements and editable effects? Undo restores your previous timeline. Original files and saved project copies are unchanged.'))return;
  const c=begin('apply'),created:LocalAsset[]=[];let transferred=false;
  try{
   const required=new Map<string,number>();
   for(let i=0;i<bindings.length;i++){const b=bindings[i],a=selectable.find(x=>x.meta.id===b.assetId)!;if(assetKind(a.meta)==='image')required.set(a.meta.id,Math.max(required.get(a.meta.id)??0,template.shots[i].durationMs))}
   let done=0;const convertedIds=new Map<string,string>(),newCache=new Map<string,{id:string;duration:number}>();
   for(const [id,duration] of required){
    const key=id+':'+template.aspect,cached=stillCache.current.get(key),existing=cached&&assets.find(a=>a.meta.id===cached.id&&assetKind(a.meta)==='video'&&a.meta.durationMs>=duration);
    if(existing){convertedIds.set(id,existing.meta.id);done++;setProgress(done/Math.max(1,required.size));continue}
    setNotice('Preparing photo '+(done+1)+' of '+required.size+' as a local still-video source…');
    const original=selectable.find(a=>a.meta.id===id)!;
    const converted=await convertTemplateStill(original,duration,template.aspect,[...assets,...created].map(a=>a.meta),{signal:c.signal,onProgress:p=>{if(mounted.current&&!c.signal.aborted)setProgress((done+p)/Math.max(1,required.size))}});
    created.push(converted);convertedIds.set(id,converted.meta.id);newCache.set(key,{id:converted.meta.id,duration:converted.meta.durationMs});done++;
   }
   // Reuse the exact local still source for repeated photo slots, or a previously prepared source of sufficient length.
   const actual=bindings.map(b=>convertedIds.has(b.assetId)?{...b,assetId:convertedIds.get(b.assetId)!,inMs:0,speed:1 as Speed}:b);
   const validated=applyReferenceTemplate(template,[...assets,...created].map(a=>a.meta),actual);
   const next={...validated,clips:validated.clips.map(cl=>({...cl,visual:{...DEFAULT_CLIP_VISUAL,...cl.visual,fit:'cover' as const}}))};
   if(c.signal.aborted||!mounted.current)throw Error('Template cancelled. Your previous timeline is unchanged.');
   onApply(next,created);transferred=true;for(const [key,cached] of newCache)stillCache.current.set(key,cached);setNotice('Template applied: '+next.clips.length+' editable clips. Play the actual timeline to preview all effects. Undo restores your previous timeline.');setError('')
  }catch(e){if(mounted.current)setError(c.signal.aborted?'Template cancelled. Your previous timeline is unchanged.':message(e))}
  finally{if(!transferred)created.forEach(disposeMedia);finish(c)}
 }
 const filled=template?bindings.filter(b=>selectable.some(a=>a.meta.id===b.assetId)).length:0;
 return <details className={styles.extractor} aria-label="Reference template extractor">
  <summary>Extract a video template <span>Blood · device only</span></summary>
  <p>Turn a local reference into an editable template with estimated cut pacing and suggested original motion and transitions. Add your own photos/videos to fill its slots. Arbitrary 3D, masks, text, protected music and other effects are not recovered or copied.</p>
  <div className={styles.controls}>
   <label>Local reference (MP4, WebM or MOV; max 60s)<input ref={fileInput} aria-label="Local reference video" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" disabled={locked} onChange={e=>{setFile(e.target.files?.[0]??null);setError('')}}/></label>
   <button disabled={!file||locked} onClick={()=>void analyze()}>Extract with Blood</button>
   <input ref={jsonInput} aria-label="Import reference template JSON" type="file" accept="application/json,.json" hidden disabled={locked} onChange={e=>void importFile(e.target.files?.[0])}/>
   <button disabled={locked} onClick={()=>jsonInput.current?.click()}>Import template JSON</button>
   {busy&&<><progress max={1} value={progress} aria-label="Reference analysis progress"/><button onClick={()=>operation.current?.abort()}>{busy==='extract'?'Cancel extraction':'Cancel preparation'}</button></>}
  </div>
  {(notice||error)&&<p aria-live="polite" className={error?styles.error:styles.notice}>{error||notice}</p>}
  {template&&<>
    <div className={styles.controls}><label>Template name<input aria-label="Template name" maxLength={120} value={template.title} disabled={locked} onChange={e=>modify({...template,title:e.target.value})}/></label>
    <label>Canvas<select aria-label="Template aspect" value={template.aspect} disabled={locked} onChange={e=>modify({...template,aspect:e.target.value as Aspect})}><option>9:16</option><option>16:9</option><option>1:1</option></select></label>
    <button disabled={locked} onClick={download}>Download template JSON</button></div>
    <p><strong>{template.shots.length} shot{template.shots.length===1?'':'s'} · {seconds(templateDuration(template))}s target timeline · {aspectLabel(template.aspect)}</strong><br/>Observed: {template.observed.width}×{template.observed.height}, {seconds(template.observed.durationMs)}s reference, {template.observed.sampleCount} visual samples. Estimated timing (~{template.observed.samplePeriodMs}ms) and editable VFX suggestions, not exact original effects.</p>
    <div className={styles.galleryBar}>
     {onImportReplacements&&<><input ref={replacementInput} aria-label="Import replacement photos or videos" type="file" accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,.mp4,.webm,.mov,.jpg,.jpeg,.png,.webp" multiple hidden disabled={locked} onChange={e=>void importReplacements(Array.from(e.target.files??[]))}/><button data-primary="true" disabled={locked} onClick={()=>replacementInput.current?.click()}>Add replacements &amp; fill slots</button></>}
     <button disabled={locked||!selectable.length} onClick={()=>autoFill(selectable)}>Auto-fill from media bin</button>
     <button disabled={locked} onClick={()=>preset('clean')}>Clean cuts</button>
     <button disabled={locked} onClick={()=>preset('dynamic')}>Dynamic zoom &amp; flash</button>
     <button disabled={locked} onClick={()=>preset('smooth')}>Smooth motion</button>
    </div>
    <p>New replacement files fill slots in order; fewer files may repeat. Existing clips remain unchanged until Apply. Choice of shorter footage may slow or shorten a slot. Photos are held for the shot length.</p>
    <div className={styles.shots} aria-label="Editable template shots">{template.shots.map((s,i)=>{
     const b=bindings[i]??emptyBinding(s.id),a=selectable.find(a=>a.meta.id===b.assetId),image=a&&assetKind(a.meta)==='image',v=s.style??DEFAULT_TEMPLATE_STYLE,credit=a?.meta.attribution;
     return <div className={styles.shot} key={s.id}>
      <strong>Shot {i+1} · {seconds(s.durationMs)}s</strong><div className={styles.shotPreview}>{image?<img src={a.url} alt={'Replacement for shot '+(i+1)}/>:a&&previewId===s.id?<video src={a.url} controls muted playsInline preload="metadata" aria-label={'Replacement source preview shot '+(i+1)}/>:a?<button type="button" disabled={locked} onClick={()=>setPreviewId(s.id)}>Preview source video</button>:<span>Choose replacement photo or video</span>}</div>
      <small>Reference {seconds(s.referenceStartMs)}–{seconds(s.referenceEndMs)}s · {s.boundaryStrength===null?'start':'cut strength '+Math.round(s.boundaryStrength/10)+'/100'} · visual change {Math.round(s.motionChange/10)}/100</small>
      <LengthField shot={s} disabled={locked} commit={durationMs=>modify({...template,shots:template.shots.map(x=>x.id===s.id?{...x,durationMs}:x)})}/>
      <label>Replacement<select aria-label={s.id+' replacement footage'} disabled={locked} value={a?b.assetId:''} onChange={e=>bind(s.id,{assetId:e.target.value,inMs:0,speed:1})}><option value="">Select local media…</option>{selectable.map(a=><option key={a.meta.id} value={a.meta.id}>{a.meta.name} ({assetKind(a.meta)==='image'?'photo':seconds(a.meta.durationMs)+'s'})</option>)}</select></label>
      {!image&&<><label>Source start (s)<input aria-label={s.id+' source start seconds'} type="number" min="0" max="3600" step=".001" disabled={locked} value={b.inMs/1000} onChange={e=>{const n=Math.round(Number(e.target.value)*1000);if(Number.isSafeInteger(n)&&n>=0&&n<=3600000)bind(s.id,{inMs:n})}}/></label>
      <label>Speed<select aria-label={s.id+' replacement speed'} disabled={locked} value={b.speed} onChange={e=>bind(s.id,{speed:Number(e.target.value) as Speed})}><option value="0.5">0.5×</option><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label></>}
      {a&&!image&&(!Number.isSafeInteger(s.durationMs*b.speed)||s.durationMs*b.speed<100||b.inMs+s.durationMs*b.speed>a.meta.durationMs)&&<small className={styles.error}>Short footage: adjust duration, start or speed, or auto-fill again.</small>}
      {credit&&<p className={styles.sourceCredit}>Source: {credit.title} · {credit.creator} · {credit.license.toUpperCase()}. Keep the original attribution with your edit.</p>}
      <details className={styles.shotEffect}><summary>Effects: {v.motion} · {v.transitionIn} / {v.transitionOut}</summary><TemplateStyleControls style={s.style} disabled={locked} label={s.id} onChange={style=>modify({...template,shots:template.shots.map(x=>x.id===s.id?{...x,style}:x)})}/></details>
     </div>
    })}</div>
    <p>Replacement frames fill the chosen aspect. Audio on replacement footage starts muted. Wipes reveal against black, not cross-dissolves. Play the actual applied timeline to preview rendered effects; all effects are editable in the clip inspector.</p>
    <div className={styles.applyBar}><span>{filled}/{template.shots.length} slots filled</span><button data-primary="true" disabled={locked||bindings.length!==template.shots.length||filled!==template.shots.length} aria-label="Apply template to timeline" onClick={()=>void apply()}>Apply template to timeline</button></div>
  </>}
 </details>
}
