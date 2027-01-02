'use client';
import {useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {ImageIcon,Music2} from 'lucide-react';
import {audioTrackDuration,audioTrackRate,moveAudioTrack,nudgeAudioTrack,trimAudioTrackEdge,stretchAudioTrackEdge,moveImageOverlay,nudgeImageOverlay,resizeImageOverlayEdge,type Project,type AudioTrack,type ImageOverlay,type AssetMetadata} from '@/lib/manual-editor/timeline';
import type {TrackSelection} from './ManualTrackInspector';
import styles from './manual-editor.module.css';
const sec=(v:number)=>(v/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
export type AudioEditMode='trim'|'stretch';
type Layer=AudioTrack|ImageOverlay;
const isImage=(t:Layer):t is ImageOverlay=>'endMs' in t;
const layerDuration=(t:Layer)=>isImage(t)?t.endMs-t.startMs:audioTrackDuration(t);
const getLayer=(p:Project,t:Layer)=>isImage(t)?p.overlays?.find(o=>o.id===t.id):p.audioTracks?.find(a=>a.id===t.id);
type Gesture={pointerId:number;track:Layer;project:Project;row:HTMLElement;originX:number;originLocal:number;kind:'move'|'start'|'end';mode:AudioEditMode;moved:boolean;latest:Project;target:HTMLButtonElement};
type Props={project:Project;assets:readonly AssetMetadata[];duration:number;selected:TrackSelection|null;disabled:boolean;mode:AudioEditMode;onSelect:(selection:TrackSelection,startMs:number)=>void;onSelectAudio:(id:string)=>void;onCommit:(next:Project)=>void;onError:(error:unknown)=>void};
function sameTrack(a:Layer,b:Layer){if(isImage(a)&&isImage(b))return a.startMs===b.startMs&&a.endMs===b.endMs;if(isImage(a)||isImage(b))return false;return a.startMs===b.startMs&&a.inMs===b.inMs&&a.outMs===b.outMs&&audioTrackDuration(a)===audioTrackDuration(b)&&a.fadeInMs===b.fadeInMs&&a.fadeOutMs===b.fadeOutMs}
export default function ManualTrackRows({project,assets,duration,selected,disabled,mode,onSelect,onSelectAudio,onCommit,onError}:Props){
 const overlays=project.overlays??[],audio=project.audioTracks??[],safeDuration=Math.max(1,duration);
 const gesture=useRef<Gesture|null>(null),[draft,setDraft]=useState<Layer|null>(null),[hint,setHint]=useState('');
 const reset=()=>{const g=gesture.current;gesture.current=null;setDraft(null);setHint('');if(g?.target.hasPointerCapture(g.pointerId))g.target.releasePointerCapture(g.pointerId)};
 useEffect(()=>{if(disabled||gesture.current&&gesture.current.project!==project)reset()},[disabled,project]);
 useEffect(()=>{const cancel=(e:globalThis.KeyboardEvent)=>{if(e.key==='Escape'&&gesture.current){e.preventDefault();e.stopPropagation();reset()}};window.addEventListener('keydown',cancel,true);return()=>{window.removeEventListener('keydown',cancel,true);const g=gesture.current;gesture.current=null;if(g?.target.hasPointerCapture(g.pointerId))g.target.releasePointerCapture(g.pointerId)}},[]);
 function selectLayer(t:Layer){if(isImage(t)){if(selected?.kind!=='image'||selected.id!==t.id)onSelect({kind:'image',id:t.id},t.startMs)}else onSelectAudio(t.id)}
 function start(e:PointerEvent<HTMLButtonElement>,track:Layer,kind:Gesture['kind']){
  if(e.button!==0||!e.isPrimary||disabled||gesture.current)return;
  const row=e.currentTarget.closest<HTMLElement>('[data-audio-row],[data-image-row]');if(!row)return;
  e.preventDefault();e.stopPropagation();e.currentTarget.focus({preventScroll:true});selectLayer(track);if(track.locked)return;
  const rect=row.getBoundingClientRect();if(rect.width<=0)return;
  const g:Gesture={pointerId:e.pointerId,track,project,row,originX:e.clientX,originLocal:(e.clientX-rect.left)/rect.width,kind,mode,moved:false,latest:project,target:e.currentTarget};
  gesture.current=g;e.currentTarget.setPointerCapture(e.pointerId);setDraft(track);
 }
 function move(e:PointerEvent<HTMLButtonElement>){
  const g=gesture.current;if(!g||g.pointerId!==e.pointerId)return;e.preventDefault();e.stopPropagation();
  const rect=g.row.getBoundingClientRect();if(rect.width<=0)return;
  const delta=((e.clientX-rect.left)/rect.width-g.originLocal)*duration;
  if(!g.moved&&Math.abs(e.clientX-g.originX)<3&&Math.abs(delta)<20)return;
  g.moved=true;
  const edge=g.kind==='start'?g.track.startMs:g.track.startMs+layerDuration(g.track);
  try{
   g.latest=isImage(g.track)?(g.kind==='move'?moveImageOverlay(g.project,g.track.id,g.track.startMs+delta,assets):resizeImageOverlayEdge(g.project,g.track.id,g.kind,edge+delta,assets)):g.kind==='move'?moveAudioTrack(g.project,g.track.id,g.track.startMs+delta,assets):g.mode==='stretch'?stretchAudioTrackEdge(g.project,g.track.id,g.kind,edge+delta,assets):trimAudioTrackEdge(g.project,g.track.id,g.kind,edge+delta,assets);
   const next=getLayer(g.latest,g.track);if(!next)return;setDraft(next);
   setHint((g.kind==='move'?'Move':isImage(next)?'Resize':g.mode==='stretch'?'Stretch':'Trim')+' · '+sec(next.startMs)+'–'+sec(next.startMs+layerDuration(next))+'s'+(isImage(next)?'':' · '+audioTrackRate(next).toFixed(2)+'×'));
  }catch(error){reset();onError(error)}
 }
 function finish(e:PointerEvent<HTMLButtonElement>){
  const g=gesture.current;if(!g||g.pointerId!==e.pointerId)return;e.preventDefault();e.stopPropagation();move(e);
  if(gesture.current!==g)return;
  const next=getLayer(g.latest,g.track);reset();
  if(g.moved&&next&&!sameTrack(g.track,next))onCommit(g.latest);
 }
 function keys(e:KeyboardEvent<HTMLButtonElement>,t:Layer,kind:Gesture['kind']){
  if(e.ctrlKey||e.metaKey||e.altKey||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)||disabled)return;
  e.preventDefault();e.stopPropagation();selectLayer(t);if(t.locked)return;
  const step=e.shiftKey?500:50,delta=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:e.key==='Home'?-duration:duration;
  try{const edge=kind==='start'?t.startMs:t.startMs+layerDuration(t),next=isImage(t)?(kind==='move'?nudgeImageOverlay(project,t.id,delta,assets):resizeImageOverlayEdge(project,t.id,kind,edge+delta,assets)):kind==='move'?nudgeAudioTrack(project,t.id,delta,assets):mode==='stretch'?stretchAudioTrackEdge(project,t.id,kind,edge+delta,assets):trimAudioTrackEdge(project,t.id,kind,edge+delta,assets);const changed=getLayer(next,t);if(changed&&!sameTrack(t,changed))onCommit(next)}catch(error){onError(error)}
 }
 const events=(t:Layer,kind:Gesture['kind'])=>({onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>start(e,t,kind),onPointerMove:move,onPointerUp:finish,onPointerCancel:reset,onLostPointerCapture:()=>{if(gesture.current?.track===t)reset()},onClick:(e:React.MouseEvent<HTMLButtonElement>)=>{e.stopPropagation();if(e.detail===0)selectLayer(t)},onKeyDown:(e:KeyboardEvent<HTMLButtonElement>)=>keys(e,t,kind),draggable:false});
 return <div className={styles.extraTracks} role="group" aria-label="Independent image and audio tracks">
  {overlays.length?overlays.map((original,i)=>{const c=draft&&isImage(draft)&&draft.id===original.id?draft:original,name=assets.find(a=>a.id===c.assetId)?.name??'Image',chosen=selected?.kind==='image'&&selected.id===c.id,left=c.startMs/safeDuration*100+'%',end=c.endMs/safeDuration*100+'%';return <div className={styles.extraTrack+' '+styles.overlayTrack+' '+styles.imageDragRow} data-image-row="" key={c.id}><span className={styles.trackLabel}>I{i+1}</span><button className={styles.extraBlock+' '+styles.imageDrag} aria-label={'Select overlay '+(i+1)+' '+name} aria-pressed={chosen} data-layer-locked={!!c.locked} data-layer-inactive={!!c.hidden} disabled={disabled} style={{left,width:(c.endMs-c.startMs)/safeDuration*100+'%'}} {...events(original,'move')} title={name+' · '+sec(c.startMs)+'–'+sec(c.endMs)+'s · drag to move'}><ImageIcon size={13}/><span>{name}</span>{c.hidden&&<small>Hidden</small>}{c.locked&&<small>Locked</small>}</button>{chosen&&!c.locked&&<><button type="button" className={styles.imageEdge+' '+styles.imageStart} aria-label="Resize image start handle" title="Drag to resize start" style={{left}} disabled={disabled} {...events(original,'start')}/><button type="button" className={styles.imageEdge+' '+styles.imageEnd} data-at-limit={c.endMs===Math.floor(duration+1e-8)} aria-label="Resize image end handle" title="Drag to resize end" style={{left:end}} disabled={disabled} {...events(original,'end')}/></>}</div>}):<div className={styles.extraTrack+' '+styles.overlayTrack}><span className={styles.trackLabel}>I</span><small>Import an image, then place it at the playhead.</small></div>}
  {audio.length?audio.map((original,i)=>{const c=draft&&!isImage(draft)&&draft.id===original.id?draft:original,name=assets.find(a=>a.id===c.assetId)?.name??'Audio',len=audioTrackDuration(c),chosen=selected?.kind==='audio'&&selected.id===c.id,left=c.startMs/safeDuration*100+'%',end=(c.startMs+len)/safeDuration*100+'%';return <div className={styles.extraTrack+' '+styles.audioTrack} data-audio-row="" key={c.id}><span className={styles.trackLabel}>A{i+1}</span><button className={styles.extraBlock+' '+styles.audioDrag} aria-label={'Select audio '+(i+1)+' '+name} aria-pressed={chosen} data-layer-locked={!!c.locked} data-layer-inactive={!!c.muted} disabled={disabled} style={{left,width:len/safeDuration*100+'%'}} {...events(original,'move')} title={name+' · '+sec(c.startMs)+'–'+sec(c.startMs+len)+'s · '+(c.volumeKeys?.length?'Keyed gain':Math.round(c.volume*100)+'% volume')+' · drag to move'}><Music2 size={13}/><span>{name}</span><small>{c.muted?'Muted':c.volumeKeys?.length?'Keyed':Math.round(c.volume*100)+'%'} · {audioTrackRate(c).toFixed(2)}×{c.locked?' · Locked':''}</small></button>{chosen&&!c.locked&&<><button type="button" className={styles.audioEdge+' '+styles.audioStart} aria-label={(mode==='stretch'?'Stretch':'Trim')+' audio start handle'} title={mode==='stretch'?'Drag to stretch start (pitch changes)':'Drag to trim start'} style={{left}} disabled={disabled} {...events(original,'start')}/><button type="button" className={styles.audioEdge+' '+styles.audioEnd} aria-label={(mode==='stretch'?'Stretch':'Trim')+' audio end handle'} title={mode==='stretch'?'Drag to stretch end (pitch changes)':'Drag to trim end'} style={{left:end}} disabled={disabled} {...events(original,'end')}/></>}</div>}):<div className={styles.extraTrack+' '+styles.audioTrack}><span className={styles.trackLabel}>A</span><small>Import a sound effect or audio to mix with video.</small></div>}
  {hint&&<div className={styles.audioGestureHint+(draft&&isImage(draft)?' '+styles.imageGestureHint:'')} role="status">{hint}</div>}
 </div>;
}
