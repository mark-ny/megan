'use client';
import {ArrowDown,ArrowUp,Eye,EyeOff,Lock,Unlock,Volume2,VolumeX} from 'lucide-react';
import type {AudioTrack,ImageOverlay,VideoOverlay,IndependentLayerKind,IndependentLayerFlag} from '@/lib/manual-editor/timeline';
import styles from './manual-editor.module.css';
type Props={kind:IndependentLayerKind;layer:AudioTrack|ImageOverlay|VideoOverlay;disabled:boolean;imageStack:readonly ImageOverlay[];onFlag:(flag:IndependentLayerFlag,value:boolean)=>void;onMove:(direction:-1|1)=>void};
export default function IndependentLayerControls({kind,layer,disabled,imageStack,onFlag,onMove}:Props){
 const audio=kind==='audio',inactive=audio?!!(layer as AudioTrack).muted:!!(layer as ImageOverlay|VideoOverlay).hidden,locked=!!layer.locked,index=kind==='image'?imageStack.findIndex(o=>o.id===layer.id):-1;
 return <div className={styles.layerControls} role="group" aria-label="Independent layer controls">
  <div className={styles.layerControlActions}>
   <button type="button" disabled={disabled} aria-pressed={inactive} onClick={()=>onFlag(audio?'muted':'hidden',!inactive)}>{audio?(inactive?<><Volume2 size={14}/> Unmute audio layer</>:<><VolumeX size={14}/> Mute audio layer</>):inactive?<><Eye size={14}/> Show layer</>:<><EyeOff size={14}/> Hide layer</>}</button>
   <button type="button" disabled={disabled} aria-pressed={locked} onClick={()=>onFlag('locked',!locked)}>{locked?<><Unlock size={14}/> Unlock layer</>:<><Lock size={14}/> Lock layer</>}</button>
  </div>
  {index>=0&&<div className={styles.layerControlActions}><button type="button" disabled={disabled||locked||index===imageStack.length-1||!!imageStack[index+1]?.locked} onClick={()=>onMove(1)}><ArrowUp size={14}/> Bring forward</button><button type="button" disabled={disabled||locked||index===0||!!imageStack[index-1]?.locked} onClick={()=>onMove(-1)}><ArrowDown size={14}/> Send backward</button></div>}
  <small className={styles.micro}>{audio?'Mute preserves the current gain, timing and fades.':'Hidden layers stay on the timeline and are omitted in preview and export.'} {locked?'Locked: unlock before changing timing, transforms, ordering or removal.':'Lock prevents accidental edits; hide/mute and unlock remain available.'}</small>
  {index>=0&&<small className={styles.micro}>Image stack {index+1}/{imageStack.length} · larger index is in front. V2 is below all images; captions remain above.</small>}
 </div>
}
