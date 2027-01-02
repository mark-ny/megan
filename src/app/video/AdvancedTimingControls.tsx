'use client';
import {useEffect,useRef,useState} from 'react';
import {FREEZE_DURATIONS,suggestedRamp,type RampDirection} from '@/lib/manual-editor/advanced-timing';
import {SPEEDS,type Speed} from '@/lib/manual-editor/timeline';
import {loadCreativeBloodKernel,type CreativeEasing} from '@/lib/manual-editor/creative-blood';
import styles from './manual-editor.module.css';
export default function AdvancedTimingControls({disabled,freezeBusy,canFreeze,onFreeze,onCancel,onRamp,reason}:{disabled:boolean;freezeBusy:boolean;canFreeze:boolean;onFreeze:(duration:number)=>void;onCancel:()=>void;onRamp:(rates:readonly Speed[])=>void;reason?:string}){
 const [duration,setDuration]=useState(1000),[rates,setRates]=useState<Speed[]>([.5,1,1.5,2]),[easing,setEasing]=useState<CreativeEasing>('ease-in-out'),[direction,setDirection]=useState<RampDirection>('rise'),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const request=useRef<AbortController|null>(null);useEffect(()=>()=>request.current?.abort(),[]);
 async function sample(){request.current?.abort();const c=new AbortController();request.current=c;setBusy(true);setNotice('');try{const kernel=await loadCreativeBloodKernel(c.signal);if(!c.signal.aborted){setRates(suggestedRamp(kernel,easing,direction,rates.length as 3|4));setNotice('Blood curve sampled into native speed steps. Adjust each step before applying.')}}catch(e){if(!c.signal.aborted)setNotice('Blood curve unavailable; manual steps remain editable. '+(e instanceof Error?e.message:''))}finally{if(request.current===c&&!c.signal.aborted){request.current=null;setBusy(false)}}}
 return <details className={styles.details}><summary>Advanced timing</summary>{reason&&<p className={styles.error}>{reason}</p>}
  <strong className={styles.assetName}>Freeze frame</strong><p className={styles.micro}>Capture an original source frame, not a baked composited screenshot, and insert an editable silent hold. Independent tracks and captions retain their output-clock positions.</p><label>Freeze duration<select aria-label="Freeze duration" value={duration} disabled={disabled} onChange={e=>setDuration(Number(e.target.value))}>{FREEZE_DURATIONS.map(n=><option key={n} value={n}>{n/1000}s</option>)}</select></label>
  {freezeBusy?<button onClick={onCancel}>Cancel freeze frame</button>:<button disabled={disabled||!canFreeze} onClick={()=>onFreeze(duration)}>Insert freeze at playhead</button>}
  <strong className={styles.assetName}>Stepped speed ramp</strong><p className={styles.micro}>Native speed segments, not continuous interpolation or optical flow. Source audio changes pitch during preview and deterministic local export. Explicit motion keys are sliced; procedural template motion restarts per step.</p>
  <label>Steps<select aria-label="Speed ramp step count" value={rates.length} disabled={disabled||busy} onChange={e=>setRates(e.target.value==='3'?[.5,1,2]:[.5,1,1.5,2])}><option value={3}>3 steps</option><option value={4}>4 steps</option></select></label>
  <label>Direction<select aria-label="Blood curve direction" value={direction} disabled={disabled||busy} onChange={e=>setDirection(e.target.value as RampDirection)}><option value="rise">Accelerate</option><option value="fall">Decelerate</option></select></label>
  <label>Blood easing preset<select aria-label="Blood easing preset" value={easing} disabled={disabled||busy} onChange={e=>setEasing(e.target.value as CreativeEasing)}>{['linear','ease-in','ease-out','ease-in-out'].map(e=><option key={e}>{e}</option>)}</select></label>
  <button type="button" disabled={disabled||busy} onClick={()=>void sample()}>{busy?'Sampling Blood kernel…':'Sample Blood curve'}</button>{notice&&<small role="status">{notice}</small>}
  {rates.map((rate,i)=><label key={i}>Step {i+1}<select aria-label={'Ramp speed step '+(i+1)} value={rate} disabled={disabled||busy} onChange={e=>setRates(old=>old.map((r,n)=>n===i?Number(e.target.value) as Speed:r))}>{SPEEDS.map(s=><option key={s} value={s}>{s}×</option>)}</select></label>)}
  <button disabled={disabled||busy} onClick={()=>onRamp(rates)}>Apply stepped speed ramp</button>
 </details>
}
