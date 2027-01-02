'use client';
import {useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {createImageEdit,decodeLocalImage,drawImageEdit,editImage,exportImageEdit,imageGeometry,moveImage,rotateImage,scaleImage,selectionHandles,validateImageEdit,type ImageEdit} from '@/lib/image-studio/local-edit';
import {clearLocalImageDraft,loadLocalImageDraft,saveLocalImageDraft} from '@/lib/image-studio/local-edit-storage';
import s from './local-image-editor.module.css';

type Source={name:string;blob:Blob;bitmap:ImageBitmap};
type History={past:ImageEdit[];present:ImageEdit;future:ImageEdit[]};
type Gesture={id:number;mode:'move'|'scale'|'rotate';x:number;y:number;start:ImageEdit;rect:DOMRect;cx:number;cy:number};
const presets=[['Square · 1080 × 1080',1080,1080],['Reel / Story · 1080 × 1920',1080,1920],['Landscape · 1920 × 1080',1920,1080],['Portrait · 1080 × 1350',1080,1350]] as const;
const cleanName=(v:string)=>v.replace(/[\x00-\x1f<>\\/]/g,' ').slice(0,100)||'Image';
const initialHistory=(present:ImageEdit):History=>({past:[],present,future:[]});
function same(a:ImageEdit,b:ImageEdit){return JSON.stringify(a)===JSON.stringify(b)}
function historyNext(h:History,present:ImageEdit):History{return same(h.present,present)?h:{past:[...h.past,h.present].slice(-60),present,future:[]}}

export default function LocalImageEditor({owner,generated,onGenerate}:{owner:string|null;generated:{blob:Blob;name:string}|null;onGenerate:()=>void}){
 const [source,setSource]=useState<Source|null>(null),[history,setHistory]=useState<History|null>(null),[live,setLive]=useState<ImageEdit|null>(null);
 const [message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[format,setFormat]=useState<'image/png'|'image/jpeg'>('image/png');
 const [dimensions,setDimensions]=useState({width:'1080',height:'1080'}),[original,setOriginal]=useState(false),[saved,setSaved]=useState(false);
 const sourceRef=useRef<Source|null>(null),alive=useRef(false),token=useRef(0),gesture=useRef<Gesture|null>(null),latestLive=useRef<ImageEdit|null>(null),stage=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),fileInput=useRef<HTMLInputElement>(null);
 const edit=live??history?.present??null;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;++token.current;sourceRef.current?.bitmap.close();sourceRef.current=null}},[]);
 useEffect(()=>{if(history){setDimensions({width:String(history.present.width),height:String(history.present.height)});setOriginal(false)}},[history?.present.width,history?.present.height]);
 useEffect(()=>{
  if(!source||!edit||!canvas.current)return;
  const target=canvas.current,ratio=Math.min(1,960/Math.max(edit.width,edit.height));
  const w=Math.max(1,Math.round(edit.width*ratio)),h=Math.max(1,Math.round(edit.height*ratio));
  if(target.width!==w)target.width=w;if(target.height!==h)target.height=h;
  const ctx=target.getContext('2d');if(!ctx)return;
  try{
   const display=original?{...createImageEdit(source.bitmap.width,source.bitmap.height),width:edit.width,height:edit.height}:edit;
   drawImageEdit(ctx,source.bitmap,display);
  }catch(e){setError(e instanceof Error?e.message:'Local preview failed.')}
 },[source,edit,original]);
 function commit(next:ImageEdit){setOriginal(false);setHistory(h=>h?historyNext(h,next):null);setLive(null);latestLive.current=null;setSaved(false);setError('')}
 async function useSource(blob:Blob,name:string,savedEdit?:ImageEdit){
  if(busy)return;const run=++token.current;setBusy(true);setError('');setMessage('');
  let bitmap:ImageBitmap|undefined;
  try{
   bitmap=await decodeLocalImage(blob);
   const next=savedEdit?validateImageEdit(savedEdit):createImageEdit(bitmap.width,bitmap.height);
   if(!alive.current||token.current!==run){bitmap.close();return}
   sourceRef.current?.bitmap.close();
   const nextSource={name:cleanName(name),blob,bitmap};sourceRef.current=nextSource;setSource(nextSource);bitmap=undefined;
   setHistory(initialHistory(next));setLive(null);setOriginal(false);setSaved(Boolean(savedEdit));setMessage(savedEdit?'Device draft reopened.':'Image ready. Drag to position; use the corner and top handles.');
  }catch(e){bitmap?.close();if(alive.current&&token.current===run)setError(e instanceof Error?e.message:'Could not decode this image.')}
  finally{if(alive.current&&token.current===run)setBusy(false)}
 }
 function start(e:PointerEvent<HTMLElement>,mode:Gesture['mode']){
  if(!edit||!source||!stage.current||busy||original||gesture.current||!e.isPrimary||e.button!==0)return;
  e.preventDefault();e.stopPropagation();
  const rect=stage.current.getBoundingClientRect(),g=imageGeometry(edit,source.bitmap.width,source.bitmap.height);
  const cx=rect.left+g.cx/edit.width*rect.width,cy=rect.top+g.cy/edit.height*rect.height;
  gesture.current={id:e.pointerId,mode,x:e.clientX,y:e.clientY,start:edit,rect,cx,cy};
  e.currentTarget.setPointerCapture(e.pointerId);
 }
 function drag(e:PointerEvent<HTMLElement>){
  const g=gesture.current;if(!g||g.id!==e.pointerId)return;
  const dx=(e.clientX-g.x)/g.rect.width,dy=(e.clientY-g.y)/g.rect.height;
  let next:ImageEdit;
  if(g.mode==='move')next=moveImage(g.start,dx,dy);
  else if(g.mode==='scale'){
   const initial=Math.max(8,Math.hypot(g.x-g.cx,g.y-g.cy));
   next=scaleImage(g.start,Math.max(1,Math.hypot(e.clientX-g.cx,e.clientY-g.cy))/initial);
  }else{
   const startAngle=Math.atan2(g.y-g.cy,g.x-g.cx),angle=Math.atan2(e.clientY-g.cy,e.clientX-g.cx);
   next=rotateImage(g.start,(angle-startAngle)*180/Math.PI);
  }
  latestLive.current=next;setLive(next);
 }
 function finish(e:PointerEvent<HTMLElement>,cancel=false){
  const g=gesture.current;if(!g||g.id!==e.pointerId)return;
  gesture.current=null;
  if(!cancel&&latestLive.current)commit(latestLive.current);else{setLive(null);latestLive.current=null}
 }
 const pointer={onPointerMove:drag,onPointerUp:(e:PointerEvent<HTMLElement>)=>finish(e),onPointerCancel:(e:PointerEvent<HTMLElement>)=>finish(e,true),onLostPointerCapture:(e:PointerEvent<HTMLElement>)=>finish(e,true)};
 function keyboard(e:KeyboardEvent<HTMLDivElement>){
  if(e.target!==e.currentTarget||!edit||busy||original)return;
  const step=e.shiftKey?.05:.01;
  const moves:Record<string,[number,number]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
  if(moves[e.key]){e.preventDefault();commit(moveImage(edit,...moves[e.key]))}
  else if(e.key==='+'||e.key==='='){e.preventDefault();commit(scaleImage(edit,1.05))}
  else if(e.key==='-'){e.preventDefault();commit(scaleImage(edit,1/1.05))}
 }
 function patch(p:Partial<Omit<ImageEdit,'version'>>){if(edit)try{commit(editImage(edit,p))}catch(e){setError(e instanceof Error?e.message:'Invalid editing value.');}}
 function undo(){setHistory(h=>h&&h.past.length?{past:h.past.slice(0,-1),present:h.past.at(-1)!,future:[h.present,...h.future]}:h);setSaved(false)}
 function redo(){setHistory(h=>h&&h.future.length?{past:[...h.past,h.present],present:h.future[0],future:h.future.slice(1)}:h);setSaved(false)}
 async function save(){
  if(!source||!edit||busy)return;setBusy(true);setError('');
  try{await saveLocalImageDraft(owner,{name:source.name,blob:source.blob,edit});if(alive.current){setSaved(true);setMessage('Draft saved on this browser for this account.')}}catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not save local draft.')}finally{if(alive.current)setBusy(false)}
 }
 async function reopen(){
  if(busy)return;setBusy(true);setError('');
  try{const draft=await loadLocalImageDraft(owner);if(!alive.current)return;if(!draft){setMessage('No saved image edit on this device.');return}setBusy(false);await useSource(draft.blob,draft.name,draft.edit)}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not reopen local draft.')}finally{if(alive.current)setBusy(false)}
 }
 async function clear(){
  if(busy)return;setBusy(true);try{await clearLocalImageDraft(owner);if(alive.current){setSaved(false);setMessage('Saved device draft removed. Current canvas remains open.')}}catch(e){if(alive.current)setError(e instanceof Error?e.message:'Unable to remove saved draft.')}finally{if(alive.current)setBusy(false)}
 }
 async function download(){
  if(!source||!history||busy||gesture.current)return;setBusy(true);setError('');
  try{const blob=await exportImageEdit(source.bitmap,history.present,format);if(!alive.current)return;const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='megan-edited.'+(format==='image/png'?'png':'jpg');document.body.append(link);try{link.click()}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}setMessage('Edited image encoded and downloaded. Original bytes unchanged.')}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:'Local export failed.')}finally{if(alive.current)setBusy(false)}
 }
 const handles=source&&edit?selectionHandles(edit,source.bitmap.width,source.bitmap.height):null;
 const slider=(label:string,key:'scale'|'rotation'|'x'|'y'|'opacity'|'brightness'|'contrast'|'saturation',min:number,max:number,step:number,unit='')=>edit&&<label className={s.field}>{label}<div className={s.range}><input aria-label={label} type="range" min={min} max={max} step={step} value={edit[key]} onChange={e=>patch({[key]:Number(e.target.value)})}/><output>{key==='rotation'?Math.round(edit[key]):Math.round(edit[key]*100)}{unit}</output></div></label>;
 return <section className={s.editor} aria-label="Manual image editor">
  <header className={s.header}><div><span className={s.kicker}>LOCAL IMAGE EDITOR</span><h2>Manual edit.</h2><p>Frame, crop and adjust your own image without model calls or uploads.</p></div><button onClick={onGenerate}>Generate & saved images ↗</button></header>
  <div className={s.toolbar}><input ref={fileInput} className={s.file} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Import local image" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void useSource(f,f.name)}}/><button disabled={busy} onClick={()=>fileInput.current?.click()}>+ Import image</button>{generated&&<button disabled={busy} onClick={()=>void useSource(generated.blob,generated.name)}>Use current generated image</button>}<span className={s.spacer}/><button disabled={!history?.past.length||busy} onClick={undo}>↶ Undo</button><button disabled={!history?.future.length||busy} onClick={redo}>↷ Redo</button><button disabled={busy} onClick={()=>void reopen()}>Open device draft</button><button disabled={!source||busy} onClick={()=>void save()}>{saved?'Saved locally':'Save device draft'}</button></div>
  <div className={s.layout}>
   <div className={s.workspace}>
    <div className={s.canvasHead}><span>{source?source.name:'No image selected'}</span>{edit&&<span>{edit.width} × {edit.height}</span>}</div>
    {!source||!edit?<div className={s.empty}><strong>A clean canvas.</strong><p>Import a PNG, JPG or WebP (up to 25 MiB), or use an image from your generated library.</p><button disabled={busy} onClick={()=>fileInput.current?.click()}>Choose image</button></div>:<div className={s.stageWrap}><div ref={stage} className={s.stage} style={{aspectRatio:edit.width+'/'+edit.height,maxWidth:Math.min(620,520*edit.width/edit.height)}} tabIndex={0} aria-label="Image canvas. Drag to reposition; arrow keys move the image; plus or minus resizes." onKeyDown={keyboard} onPointerDown={e=>start(e,'move')} {...pointer}><canvas ref={canvas} aria-label="Actual edited image preview"/>{!original&&handles&&<><button className={s.handle} style={{left:handles.resize.x*100+'%',top:handles.resize.y*100+'%'}} aria-label="Resize image handle" title="Drag to resize" onPointerDown={e=>start(e,'scale')} {...pointer} onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowRight'||e.key==='ArrowDown'||e.key==='ArrowLeft'){e.preventDefault();commit(scaleImage(edit,e.key==='ArrowUp'||e.key==='ArrowRight'?1.05:1/1.05))}}}>◇</button><button className={s.rotate} style={{left:handles.rotate.x*100+'%',top:handles.rotate.y*100+'%'}} aria-label="Rotate image handle" title="Drag to rotate" onPointerDown={e=>start(e,'rotate')} {...pointer} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();commit(rotateImage(edit,e.key==='ArrowLeft'?-5:5))}}}>↻</button></>}</div></div>}
    <div className={s.canvasFoot}><span>Drag image · resize ◇ · rotate ↻</span><button disabled={!source||busy} aria-pressed={original} onClick={()=>setOriginal(v=>!v)}>{original?'Show edit':'Compare original'}</button></div>
   </div>
   <aside className={s.inspector}><fieldset disabled={!edit||busy}><legend>Canvas & crop</legend>
    <div className={s.presets}>{presets.map(([label,width,height])=><button key={label} aria-pressed={edit?.width===width&&edit?.height===height} onClick={()=>patch({width,height})}>{label}</button>)}</div>
    <div className={s.dimensions}><label>Width<input aria-label="Custom canvas width" type="number" min={64} max={2048} value={dimensions.width} onChange={e=>setDimensions(d=>({...d,width:e.target.value}))}/></label><label>Height<input aria-label="Custom canvas height" type="number" min={64} max={2048} value={dimensions.height} onChange={e=>setDimensions(d=>({...d,height:e.target.value}))}/></label><button onClick={()=>patch({width:Number(dimensions.width),height:Number(dimensions.height)})}>Apply size</button></div>
    <label className={s.field}>Framing<select value={edit?.fit??'contain'} onChange={e=>patch({fit:e.target.value as ImageEdit['fit']})}><option value="contain">Fit · whole source</option><option value="cover">Fill · crop to canvas</option></select></label>
    <label className={s.field}>Background<select value={edit?.background??'transparent'} onChange={e=>patch({background:e.target.value as ImageEdit['background']})}><option value="transparent">Transparent</option><option value="#ffffff">White</option><option value="#000000">Black</option></select></label>
    <div className={s.sectionTitle}>Transform</div>
    {slider('Scale','scale',.1,5,.01,'%')}{slider('Rotation','rotation',-180,180,1,'°')}{slider('Horizontal position','x',-1,1,.01,'%')}{slider('Vertical position','y',-1,1,.01,'%')}
    <div className={s.sectionTitle}>Adjust</div>
    {slider('Opacity','opacity',0,1,.01,'%')}{slider('Brightness','brightness',0,2,.01,'%')}{slider('Contrast','contrast',0,2,.01,'%')}{slider('Saturation','saturation',0,2,.01,'%')}
    <button className={s.reset} onClick={()=>source&&edit&&commit({...createImageEdit(source.bitmap.width,source.bitmap.height),width:edit.width,height:edit.height})}>Reset adjustments</button>
   </fieldset></aside>
  </div>
  <div className={s.export}><div><strong>Export edited image</strong><p>Original source is unchanged. PNG preserves transparency; JPG uses white for transparent pixels.</p></div><label className={s.format}>Format<select value={format} onChange={e=>setFormat(e.target.value as typeof format)}><option value="image/png">PNG</option><option value="image/jpeg">JPEG</option></select></label><button className={s.primary} disabled={!source||busy||!!live} onClick={()=>void download()}>Download edited image ↓</button></div>
  {busy&&<p role="status" className={s.notice}>Working locally…</p>}{message&&<p role="status" className={s.notice}>{message}</p>}{error&&<p role="alert" className={s.error}>{error}</p>}
  <details className={s.storage}><summary>Device storage & privacy</summary><p>One explicitly saved draft per account on this browser. Images and edits are not uploaded or synced. The original generated image is still in your private generated-image library when previously saved.</p><button disabled={busy} onClick={()=>void clear()}>Remove saved device draft</button></details>
 </section>
}
