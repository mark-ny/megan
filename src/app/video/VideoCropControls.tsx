'use client';
import {useEffect,useState} from 'react';
import {DEFAULT_IMAGE_CROP,validateVideoCrop,type ImageCrop} from '@/lib/manual-editor/timeline';
import styles from './manual-editor.module.css';
type Props={kind:'primary'|'overlay';crop?:ImageCrop;disabled:boolean;onApply:(crop:ImageCrop|null)=>void;onError:(error:unknown)=>void};
const edges=['left','right','top','bottom'] as const;
const fields=(c:Readonly<ImageCrop>)=>({left:String(c.left*100),right:String(c.right*100),top:String(c.top*100),bottom:String(c.bottom*100)});
export default function VideoCropControls({kind,crop,disabled,onApply,onError}:Props){
 const current=crop??DEFAULT_IMAGE_CROP, [draft,setDraft]=useState(()=>fields(current));
 useEffect(()=>{setDraft(fields(current))},[current.left,current.right,current.top,current.bottom]);
 function apply(){try{
  const original=fields(current),read=(edge:keyof ImageCrop)=>{const value=draft[edge];if(!value.trim()||!Number.isFinite(Number(value)))throw Error('Enter valid video crop percentages.');return value===original[edge]?current[edge]:Number(value)/100};
  const next=validateVideoCrop({left:read('left'),right:read('right'),top:read('top'),bottom:read('bottom')});
  if(edges.some(edge=>next[edge]!==current[edge]))onApply(next);
 }catch(e){onError(e)}}
 const name=kind==='primary'?'primary video':'video overlay';
 return <details className={styles.details}><summary>{kind==='primary'?'Crop primary video':'Crop video overlay'}</summary>
  <small className={styles.micro}>Remove source edges by percentage, retaining at least 5% of each axis. The cropped rectangle is fitted and transformed in the canvas. No original video is changed.</small>
  <div className={styles.trimFields}>{edges.map(edge=><label key={edge}>{edge[0].toUpperCase()+edge.slice(1)} (%)<input aria-label={'Crop '+name+' '+edge+' percent'} type="number" min="0" max="95" step="any" value={draft[edge]} disabled={disabled} onChange={e=>setDraft(d=>({...d,[edge]:e.target.value}))}/></label>)}</div>
  <button type="button" disabled={disabled} onClick={apply}>Apply {name} crop</button>
  <button type="button" disabled={disabled} onClick={()=>{setDraft(fields(DEFAULT_IMAGE_CROP));if(crop)onApply(null)}}>Reset {name} crop</button>
 </details>
}
