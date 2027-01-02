'use client';
import {useEffect,useState} from 'react';
import {DEFAULT_CHROMA_KEY,chromaSettingsKey,validateChromaKey,type ChromaKey,type ChromaProcessor} from '@/lib/manual-editor/chroma-key';
import styles from './manual-editor.module.css';

export default function ChromaKeyControls({value,engine,hidden,disabled,onApply,onError}:{value?:ChromaKey;engine?:ChromaProcessor['engine'];hidden:boolean;disabled:boolean;onApply:(value:ChromaKey|null)=>void;onError:(error:unknown)=>void}){
 const [draft,setDraft]=useState<ChromaKey>(()=>value??{...DEFAULT_CHROMA_KEY});
 useEffect(()=>{setDraft(value??{...DEFAULT_CHROMA_KEY})},[value?.color,value?.tolerance,value?.softness,value?.spill]);
 const apply=()=>{try{
  const next=validateChromaKey(draft);
  if(!value||chromaSettingsKey(value)!==chromaSettingsKey(next))onApply(next);
 }catch(error){onError(error)}};
 const controls=[['tolerance','Tolerance',60],['softness','Edge softness',40],['spill','Spill reduction',100]] as const;
 return <details className={styles.details}>
  <summary>Chroma key (green screen)</summary>
  <p className={styles.micro}>Remove a chosen screen color from this V2 video to reveal V1 beneath it. Keying is applied to the cached source before crop, transform and opacity. Fit or resize V2 as needed.</p>
  <label>Screen color <input type="color" aria-label="Chroma key screen color" value={draft.color} onChange={e=>setDraft(d=>({...d,color:e.target.value}))} disabled={disabled}/></label>
  {controls.map(([key,label,max])=><label key={key}>{label} · {draft[key]}%<input aria-label={'Chroma key '+label.toLowerCase()} type="range" min={0} max={max} step={1} value={draft[key]} onChange={e=>setDraft(d=>({...d,[key]:Number(e.target.value)}))} disabled={disabled}/></label>)}
  <button type="button" disabled={disabled} onClick={apply}>Apply chroma key</button>
  <button type="button" disabled={disabled||!value} onClick={()=>onApply(null)}>Remove chroma key</button>
  <p className={styles.micro} aria-live="polite">{value?(hidden?'Chroma key active · hidden layer; cache prepares when shown.':engine==='blood'?'Chroma key active · Blood matte easing.':engine==='local-math'?'Chroma key active · exact local math fallback.':'Chroma key active · preparing local alpha frames.'):'Chroma key is off. Applying prepares a local alpha-frame cache.'} Original file unchanged.</p>
  <small className={styles.micro}>Choose a saturated screen color. Higher tolerance removes more similar hues; softness feathers the color boundary; spill reduction dampens the dominant screen channel in partially transparent pixels. Objects of the same hue may disappear. This is not AI subject cutout.</small>
 </details>
}
