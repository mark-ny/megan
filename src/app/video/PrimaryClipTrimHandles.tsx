'use client';
import {useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {clipDuration,projectDuration,type Project,type AssetMetadata} from '@/lib/manual-editor/timeline';
import {trimPrimaryClipEdge,type PrimaryTrimEdge,type PrimaryTrimResult} from '@/lib/manual-editor/primary-clip-trim';
import styles from './manual-editor.module.css';
type Props={project:Project;assets:readonly AssetMetadata[];selectedId?:string;position:number;disabled:boolean;onCommit:(next:Project)=>void;onError:(e:unknown)=>void};
type Gesture={id:number;project:Project;clipId:string;edge:PrimaryTrimEdge;row:HTMLElement;target:HTMLButtonElement;pointerStart:number;originLocal:number;playhead:number;latest:PrimaryTrimResult|null;moved:boolean};
const sec=(v:number)=>(v/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
export default function PrimaryClipTrimHandles({project,assets,selectedId,position,disabled,onCommit,onError}:Props){
 const g=useRef<Gesture|null>(null),[draft,setDraft]=useState<PrimaryTrimResult|null>(null);
 const reset=()=>{const active=g.current;g.current=null;setDraft(null);if(active?.target.hasPointerCapture(active.id))active.target.releasePointerCapture(active.id)};
 useEffect(()=>{if(disabled||g.current&&g.current.project!==project||g.current&&g.current.clipId!==selectedId)reset()},[disabled,project,selectedId]);
 useEffect(()=>{const escape=(e:globalThis.KeyboardEvent)=>{if(e.key==='Escape'&&g.current){e.preventDefault();e.stopPropagation();reset()}};window.addEventListener('keydown',escape,true);return()=>{window.removeEventListener('keydown',escape,true);const active=g.current;g.current=null;if(active?.target.hasPointerCapture(active.id))active.target.releasePointerCapture(active.id)}},[]);
 const index=project.clips.findIndex(c=>c.id===selectedId),clip=project.clips[index],duration=projectDuration(project);
 if(!clip||!duration)return null;
 const start=project.clips.slice(0,index).reduce((s,c)=>s+clipDuration(c),0),end=start+clipDuration(clip);
 function begin(e:PointerEvent<HTMLButtonElement>,edge:PrimaryTrimEdge){
  if(disabled||e.button!==0||!e.isPrimary||g.current)return;
  const row=e.currentTarget.closest<HTMLElement>('[data-primary-clip-row]');if(!row)return;
  const rect=row.getBoundingClientRect();if(rect.width<=0)return;
  e.preventDefault();e.stopPropagation();e.currentTarget.focus({preventScroll:true});
  g.current={id:e.pointerId,project,clipId:clip.id,edge,row,target:e.currentTarget,pointerStart:e.clientX,originLocal:(e.clientX-rect.left)/rect.width,playhead:position,moved:false,latest:null};
  e.currentTarget.setPointerCapture(e.pointerId);
 }
 function update(e:PointerEvent<HTMLButtonElement>){
  const active=g.current;if(!active||e.pointerId!==active.id)return;
  e.preventDefault();e.stopPropagation();const rect=active.row.getBoundingClientRect();if(rect.width<=0)return;
  const delta=((e.clientX-rect.left)/rect.width-active.originLocal)*duration;
  if(!active.moved&&Math.abs(e.clientX-active.pointerStart)<3&&Math.abs(delta)<20)return;
  active.moved=true;
  try{active.latest=trimPrimaryClipEdge(active.project,active.clipId,active.edge,delta,assets,e.shiftKey?undefined:{playheadMs:active.playhead,toleranceMs:Math.min(200,Math.max(1,Math.round(6*duration/rect.width)))});setDraft(active.latest)}catch(error){reset();onError(error)}
 }
 function finish(e:PointerEvent<HTMLButtonElement>){
  const active=g.current;if(!active||active.id!==e.pointerId)return;e.preventDefault();e.stopPropagation();update(e);
  if(g.current!==active)return;const latest=active.latest;reset();
  if(active.moved&&latest&&(latest.clip.inMs!==clip.inMs||latest.clip.outMs!==clip.outMs))onCommit(latest.project)
 }
 function keyboard(e:KeyboardEvent<HTMLButtonElement>,edge:PrimaryTrimEdge){
  if(disabled||e.ctrlKey||e.metaKey||e.altKey||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();const step=e.shiftKey?500:50,delta=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:e.key==='Home'?-60000:60000;
  try{const result=trimPrimaryClipEdge(project,clip.id,edge,delta,assets);if(result.clip.inMs!==clip.inMs||result.clip.outMs!==clip.outMs)onCommit(result.project)}catch(error){onError(error)}
 }
 const events=(edge:PrimaryTrimEdge)=>({onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>begin(e,edge),onPointerMove:update,onPointerUp:finish,onPointerCancel:reset,onLostPointerCapture:()=>{if(g.current)reset()},onClick:(e:React.MouseEvent<HTMLButtonElement>)=>e.stopPropagation(),onKeyDown:(e:KeyboardEvent<HTMLButtonElement>)=>keyboard(e,edge),draggable:false});
 const percent=(ms:number)=>clamp(ms/duration*100,0,100)+'%',short=(end-start)/duration<.055;
 const proposed=draft?.clip.id===clip.id?draft:null;
 return <>
  {proposed&&<div className={styles.primaryTrimGhost} aria-hidden style={{left:percent(start),width:clamp((proposed.newEndMs-start)/duration*100,0,100-start/duration*100)+'%'}}/>}
  {(['start','end'] as const).map(edge=>{const anchor=edge==='start'?start:end;
   // The actual sequence start remains anchored during a ripple trim. The
   // provisional handle follows the requested source edge until commit.
   const at=proposed&&g.current?.edge===edge?anchor+proposed.deltaOutputMs:anchor;
   return <button type="button" key={edge} className={styles.primaryTrimHandle+' '+(edge==='start'?styles.primaryTrimStart:styles.primaryTrimEnd)} style={{left:percent(at)}} data-boundary={at<=0||at>=duration} data-short={short} aria-label={'Trim video '+edge+' handle'} title={'Drag source '+edge+' · arrows nudge · Shift bypasses snap while dragging'} disabled={disabled} {...events(edge)}/>;
  })}
  {proposed&&<output className={styles.primaryTrimHint} aria-live="polite">Source {sec(proposed.clip.inMs)}–{sec(proposed.clip.outMs)}s · output {sec(clipDuration(proposed.clip))}s · ripple {proposed.newEndMs>=proposed.oldEndMs?'+':''}{sec(proposed.newEndMs-proposed.oldEndMs)}s{proposed.snapped?' · Snapped':''}{proposed.limited?' · At source/timeline boundary':''}</output>}
 </>;
}
