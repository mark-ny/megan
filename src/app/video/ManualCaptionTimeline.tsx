'use client';
import {useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {moveCaption,trimCaptionEdge,type CaptionEdit} from '@/lib/manual-editor/caption-editing';
import type {Project,Caption,AssetMetadata} from '@/lib/manual-editor/timeline';
import styles from './manual-editor.module.css';
type Mode='move'|'start'|'end';
type Props={project:Project;assets:readonly AssetMetadata[];duration:number;position:number;selectedId:string;disabled:boolean;onSelect:(cue:Caption)=>void;onCommit:(result:CaptionEdit)=>void;onRemove:(id:string)=>void;onError:(error:unknown)=>void};
type Gesture={id:number;project:Project;cue:Caption;mode:Mode;row:HTMLElement;pointerStart:number;originLocal:number;playhead:number;target:HTMLButtonElement;moved:boolean;latest:CaptionEdit|null};
const sec=(v:number)=>(v/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const sameTime=(a:Caption,b:Caption)=>a.startMs===b.startMs&&a.endMs===b.endMs;
export default function ManualCaptionTimeline({project,assets,duration,position,selectedId,disabled,onSelect,onCommit,onRemove,onError}:Props){
 const g=useRef<Gesture|null>(null),[draft,setDraft]=useState<Caption|null>(null),[hint,setHint]=useState('');
 const reset=()=>{const prev=g.current;g.current=null;setDraft(null);setHint('');if(prev?.target.hasPointerCapture(prev.id))prev.target.releasePointerCapture(prev.id)};
 useEffect(()=>{if(disabled||g.current&&g.current.project!==project)reset()},[disabled,project]);
 useEffect(()=>{const escape=(e:globalThis.KeyboardEvent)=>{if(e.key==='Escape'&&g.current){e.preventDefault();e.stopPropagation();reset()}};window.addEventListener('keydown',escape,true);return()=>{window.removeEventListener('keydown',escape,true);const prev=g.current;g.current=null;if(prev?.target.hasPointerCapture(prev.id))prev.target.releasePointerCapture(prev.id)}},[]);
 function select(cue:Caption){if(cue.id!==selectedId)onSelect(cue)}
 function begin(e:PointerEvent<HTMLButtonElement>,cue:Caption,mode:Mode){
  if(disabled||e.button!==0||!e.isPrimary||g.current)return;
  const row=e.currentTarget.closest<HTMLElement>('[data-caption-timeline-row]');if(!row)return;
  const rect=row.getBoundingClientRect();if(rect.width<=0)return;
  e.preventDefault();e.stopPropagation();e.currentTarget.focus({preventScroll:true});
  select(cue);
  g.current={id:e.pointerId,project,cue,mode,row,pointerStart:e.clientX,originLocal:(e.clientX-rect.left)/rect.width,playhead:position,target:e.currentTarget,moved:false,latest:null};
  e.currentTarget.setPointerCapture(e.pointerId);setDraft(cue);
 }
 function update(e:PointerEvent<HTMLButtonElement>){
  const active=g.current;if(!active||e.pointerId!==active.id)return;
  e.preventDefault();e.stopPropagation();
  const rect=active.row.getBoundingClientRect();if(rect.width<=0)return;
  const delta=((e.clientX-rect.left)/rect.width-active.originLocal)*duration;
  if(!active.moved&&Math.abs(e.clientX-active.pointerStart)<3&&Math.abs(delta)<20)return;
  active.moved=true;
  const when=(active.mode==='end'?active.cue.endMs:active.cue.startMs)+delta,snap=e.shiftKey?undefined:{playheadMs:active.playhead,toleranceMs:Math.min(200,Math.max(1,Math.round(6*duration/rect.width)))};
  try{
   active.latest=active.mode==='move'?moveCaption(active.project,active.cue.id,when,assets,snap):trimCaptionEdge(active.project,active.cue.id,active.mode,when,assets,snap);
   const next=active.latest.caption;setDraft(next);setHint((active.mode==='move'?'Move':'Resize')+' · '+sec(next.startMs)+'–'+sec(next.endMs)+'s'+(active.latest.snapped?' · Snapped':''));
  }catch(error){reset();onError(error)}
 }
 function finish(e:PointerEvent<HTMLButtonElement>){
  const active=g.current;if(!active||active.id!==e.pointerId)return;e.preventDefault();e.stopPropagation();update(e);
  if(g.current!==active)return;const result=active.latest;reset();if(active.moved&&result&&!sameTime(result.caption,active.cue))onCommit(result);
 }
 function keyboard(e:KeyboardEvent<HTMLButtonElement>,cue:Caption,mode:Mode){
  if(disabled||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Delete'){e.preventDefault();e.stopPropagation();onRemove(cue.id);return}
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();select(cue);
  const step=e.shiftKey?500:50,delta=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:e.key==='Home'?-duration:duration;
  const target=(mode==='end'?cue.endMs:cue.startMs)+delta;
  try{const result=mode==='move'?moveCaption(project,cue.id,target,assets):trimCaptionEdge(project,cue.id,mode,target,assets);if(!sameTime(cue,result.caption))onCommit(result)}catch(error){onError(error)}
 }
 const handlers=(cue:Caption,mode:Mode)=>({onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>begin(e,cue,mode),onPointerMove:update,onPointerUp:finish,onPointerCancel:reset,onLostPointerCapture:()=>{if(g.current?.cue.id===cue.id)reset()},onClick:(e:React.MouseEvent<HTMLButtonElement>)=>{e.stopPropagation();if(e.detail===0)select(cue)},onKeyDown:(e:KeyboardEvent<HTMLButtonElement>)=>keyboard(e,cue,mode),draggable:false});
 const safe=Math.max(duration,1),pct=(ms:number)=>ms/safe*100+'%';
 return <div className={styles.captionTrack+' '+styles.captionTimeline} role="group" aria-label="Caption timeline track" data-caption-timeline-row="">
  <div className={styles.trackLabel}>CC</div>
  {project.captions.map((original,i)=>{const cue=draft?.id===original.id?draft:original,chosen=selectedId===cue.id;
   return <div key={cue.id} className={styles.captionTimelineGroup}>
    <button type="button" className={styles.captionBlock+' '+styles.captionDrag} style={{left:pct(cue.startMs),width:pct(cue.endMs-cue.startMs)}} title={cue.text+' · '+sec(cue.startMs)+'–'+sec(cue.endMs)+'s · drag to move'} aria-label={'Select caption '+(i+1)+' '+cue.text} aria-pressed={chosen} disabled={disabled} {...handlers(original,'move')}>{cue.text}</button>
    {chosen&&<><button type="button" className={styles.captionEdge+' '+styles.captionStart} style={{left:pct(cue.startMs)}} data-boundary={cue.startMs===0} aria-label="Trim caption start handle" title="Drag to trim start" disabled={disabled} {...handlers(original,'start')}/><button type="button" className={styles.captionEdge+' '+styles.captionEnd} style={{left:pct(cue.endMs)}} data-boundary={cue.endMs===Math.floor(duration+1e-8)} aria-label="Trim caption end handle" title="Drag to trim end" disabled={disabled} {...handlers(original,'end')}/></>}
   </div>
  })}
  {!project.captions.length&&<small className={styles.captionEmpty}>Add a caption to edit its timing here.</small>}
  {hint&&<output className={styles.captionGestureHint} aria-live="polite">{hint}</output>}
 </div>
}
