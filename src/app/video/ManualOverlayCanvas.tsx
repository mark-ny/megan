'use client';
import {useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {Move,RotateCw} from 'lucide-react';
import {DEFAULT_CLIP_VISUAL,type Project,type ClipVisual,type ImageOverlay,type AssetMetadata} from '@/lib/manual-editor/timeline';
import {imageOverlayGeometry} from '@/lib/manual-editor/image-overlay-geometry';
import {motionVisualAt} from '@/lib/manual-editor/motion-keyframes';
import {contentRect,rotatedPoint,safeHandle,gestureVisual,keyboardVisual,sameOverlayVisual,type CanvasGestureMode,type Point,type CanvasRect} from './overlay-canvas-motion';
import styles from './manual-editor.module.css';

type Props={project:Project;assets:readonly AssetMetadata[];position:number;selectedId?:string;frameWidth:number;frameHeight:number;disabled:boolean;onSelect:(id:string)=>void;onStart:(id:string)=>void;onDraft:(id:string,visual:ClipVisual)=>void;onCommit:(id:string,visual:ClipVisual)=>void;onCancel:()=>void};
type Gesture={id:string;project:Project;pointerId:number;mode:CanvasGestureMode;origin:Point;center:Point;visual:ClipVisual;last:ClipVisual;target:HTMLButtonElement;width:number;height:number;changed:boolean};
const cornerDefs=[['top left',-1,-1],['top right',1,-1],['bottom left',-1,1],['bottom right',1,1]] as const;
export default function ManualOverlayCanvas({project,assets,position,selectedId,frameWidth,frameHeight,disabled,onSelect,onStart,onDraft,onCommit,onCancel}:Props){
 const root=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null),gesture=useRef<Gesture|null>(null),callbacks=useRef({onCancel});callbacks.current={onCancel};
 const [rect,setRect]=useState<CanvasRect>({left:0,top:0,width:0,height:0}),[draft,setDraft]=useState<{id:string;visual:ClipVisual}|null>(null);
 const enabled=!disabled&&rect.width>0&&rect.height>0;
 function release(g:Gesture|null){gesture.current=null;setDraft(null);if(g?.target.hasPointerCapture(g.pointerId))g.target.releasePointerCapture(g.pointerId)}
 function cancel(){const g=gesture.current;if(!g)return;release(g);callbacks.current.onCancel()}
 useEffect(()=>{
  const element=root.current;if(!element)return;
  const measure=()=>{const box=element.getBoundingClientRect(),next=contentRect(box.width,box.height,frameWidth,frameHeight);setRect(old=>Math.abs(old.width-next.width)<.01&&Math.abs(old.height-next.height)<.01&&Math.abs(old.left-next.left)<.01&&Math.abs(old.top-next.top)<.01?old:next)};
  measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(element);window.addEventListener('resize',measure);
  return()=>{observer?.disconnect();window.removeEventListener('resize',measure)}
 },[frameWidth,frameHeight]);
 useEffect(()=>{const g=gesture.current;if(g&&(disabled||project!==g.project||selectedId!==g.id||Math.abs(g.width-rect.width)>.1||Math.abs(g.height-rect.height)>.1||!project.overlays?.some(o=>o.id===g.id&&!o.hidden&&!o.locked&&position>=o.startMs&&position<o.endMs)))cancel()},[disabled,project,selectedId,rect.width,rect.height,position]);
 useEffect(()=>{const key=(e:globalThis.KeyboardEvent)=>{if(e.key==='Escape'&&gesture.current){e.preventDefault();e.stopPropagation();cancel()}};window.addEventListener('keydown',key,true);return()=>{window.removeEventListener('keydown',key,true);const g=gesture.current;gesture.current=null;if(g){if(g.target.hasPointerCapture(g.pointerId))g.target.releasePointerCapture(g.pointerId);callbacks.current.onCancel()}}},[]);
 const point=(e:PointerEvent<HTMLButtonElement>)=>{const r=stage.current?.getBoundingClientRect();return r?{x:e.clientX-r.left,y:e.clientY-r.top}:{x:0,y:0}};
 function start(e:PointerEvent<HTMLButtonElement>,overlay:ImageOverlay,asset:AssetMetadata,mode:CanvasGestureMode){
  if(!enabled||e.button!==0||!e.isPrimary||gesture.current)return;
  const layout=imageOverlayGeometry(overlay,asset.width,asset.height,rect.width,rect.height);
  if(!layout||!Number.isFinite(layout.width)||layout.width<=0||layout.height<=0)return;
  e.preventDefault();e.stopPropagation();e.currentTarget.focus({preventScroll:true});
  onSelect(overlay.id);onStart(overlay.id);
  const visual={...DEFAULT_CLIP_VISUAL,...overlay.visual};
  gesture.current={id:overlay.id,project,pointerId:e.pointerId,mode,origin:point(e),center:{x:layout.cx,y:layout.cy},visual,last:visual,target:e.currentTarget,width:rect.width,height:rect.height,changed:false};
  e.currentTarget.setPointerCapture(e.pointerId);
 }
 function move(e:PointerEvent<HTMLButtonElement>){
  const g=gesture.current;if(!g||g.pointerId!==e.pointerId)return;
  e.preventDefault();e.stopPropagation();const p=point(e);
  if(!g.changed&&Math.hypot(p.x-g.origin.x,p.y-g.origin.y)<3)return;
  const next=gestureVisual(g.visual,g.mode,g.origin,p,g.center,g.width,g.height);
  g.changed=!sameOverlayVisual(g.visual,next);g.last=next;
  setDraft({id:g.id,visual:next});onDraft(g.id,next)
 }
 function finish(e:PointerEvent<HTMLButtonElement>){
  const g=gesture.current;if(!g||g.pointerId!==e.pointerId)return;e.preventDefault();e.stopPropagation();
  move(e);if(gesture.current!==g)return;
  release(g);if(g.changed&&!sameOverlayVisual(g.visual,g.last))onCommit(g.id,g.last);else onCancel()
 }
 function keys(e:KeyboardEvent<HTMLButtonElement>,overlay:ImageOverlay,mode:CanvasGestureMode){
  if(!enabled||e.ctrlKey||e.metaKey||e.altKey)return;
  const visual={...DEFAULT_CLIP_VISUAL,...overlay.visual},next=keyboardVisual(visual,mode,e.key,e.shiftKey);
  if(!next)return;e.preventDefault();e.stopPropagation();onSelect(overlay.id);if(!sameOverlayVisual(visual,next))onCommit(overlay.id,next)
 }
 const events=(overlay:ImageOverlay,asset:AssetMetadata,mode:CanvasGestureMode)=>({onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>start(e,overlay,asset,mode),onPointerMove:move,onPointerUp:finish,onPointerCancel:cancel,onLostPointerCapture:()=>{if(gesture.current?.id===overlay.id)cancel()},onClick:(e:React.MouseEvent<HTMLButtonElement>)=>{e.stopPropagation();if(e.detail===0)onSelect(overlay.id)},onKeyDown:(e:KeyboardEvent<HTMLButtonElement>)=>keys(e,overlay,mode),draggable:false});
 const overlays=(project.overlays??[]).filter(o=>!o.hidden&&!o.locked&&position>=o.startMs&&position<o.endMs);
 return <div ref={root} className={styles.overlayCanvasRoot} aria-label="Image overlay canvas controls" role="group">
  {enabled&&<div ref={stage} className={styles.overlayCanvasStage} data-overlay-stage="" style={rect}>
   {overlays.map(overlay=>{
    const asset=assets.find(a=>a.id===overlay.assetId);if(!asset)return null;
    const chosen=selectedId===overlay.id,effective={...overlay,visual:motionVisualAt(overlay.visual??DEFAULT_CLIP_VISUAL,overlay.motionKeys,position-overlay.startMs,overlay.endMs-overlay.startMs)},shown=draft?.id===overlay.id?{...effective,visual:draft.visual}:effective;
    const geometry=imageOverlayGeometry(shown,asset.width,asset.height,rect.width,rect.height);
    if(!geometry||geometry.width<=0||geometry.height<=0)return null;
    const {cx,cy,width,height,rotation}=geometry;
    const pos=(p:Point)=>{const a=safeHandle(p,rect.width,rect.height);return {left:a.x,top:a.y}};
    const bodyLabel=chosen?'Move image overlay '+asset.name:'Select image overlay on canvas '+asset.name;
    return <div className={styles.canvasOverlayGroup} key={overlay.id} data-selected={chosen?'true':'false'}>
     <button type="button" className={styles.canvasOverlayBody} style={{left:cx,top:cy,width,height,transform:'translate(-50%, -50%) rotate('+rotation+'deg)'}} aria-label={bodyLabel} aria-pressed={chosen} title={chosen?'Drag to move · arrows nudge · +/- resize':'Select or drag image'} {...events(effective,asset,'move')}/>
     {chosen&&<>
      {cornerDefs.map(([name,x,y])=><button type="button" key={name} className={styles.canvasOverlayCorner} style={pos(rotatedPoint(cx,cy,Math.max(width/2,25)*x,Math.max(height/2,25)*y,rotation))} aria-label={'Resize image overlay '+name+' handle'} title="Drag to resize around the image center" {...events(effective,asset,'resize')}><span/></button>)}
      <button type="button" className={styles.canvasOverlayRotate} style={pos(rotatedPoint(cx,cy,0,-Math.max(height/2,25)-25,rotation))} aria-label="Rotate image overlay handle" title="Drag around the center to rotate" {...events(effective,asset,'rotate')}><RotateCw size={16}/></button>
      <button type="button" className={styles.canvasOverlayMove} style={pos({x:cx,y:cy})} aria-label="Move selected image overlay handle" title="Drag to move" {...events(effective,asset,'move')}><Move size={15}/></button>
     </>}
    </div>
   })}
  </div>}
 </div>
}
