'use client';
import type {ExtractAudioMode} from '@/lib/manual-editor/audio-extract';
import styles from './manual-editor.module.css';

export default function AudioExtractionControls({disabled,busy,reason,rate,onExtract,onCancel}:{disabled:boolean;busy:boolean;reason?:string;rate:number;onExtract:(mode:ExtractAudioMode)=>void;onCancel:()=>void}){
 return <details className={styles.details}><summary>Extract source audio</summary>
  <p className={styles.micro}>Decode the selected video trim into a real local WAV and place it on an independent audio lane at the same timeline position. Your original video stays unchanged. Copy adds a muted layer so the sound is not doubled; Detach mutes only this video clip. A muted source stays silent until you unmute the new layer.</p>
  {rate!==1&&<p className={styles.micro}>The independent audio layer follows this {rate}× speed using resampling, which changes pitch. Later video trims, movement or speed changes do not automatically move its independent audio.</p>}
  {reason&&<small>{reason}</small>}
  {busy?<button type="button" onClick={onCancel}>Cancel audio extraction</button>:<>
   <button type="button" disabled={disabled||!!reason} onClick={()=>onExtract('copy')}>Copy audio to muted layer</button>
   <button type="button" disabled={disabled||!!reason} onClick={()=>onExtract('detach')}>Detach audio and mute video</button>
  </>}
 </details>
}
