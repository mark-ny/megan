'use client';
import {useEffect,useRef,useState} from 'react';
import {CREATIVE_LOOK_IDS,CREATIVE_LOOKS,planCreativeLook,type CreativeLook,type CreativeLookValues} from '@/lib/manual-editor/creative-looks';
import {loadCreativeBloodKernel,type CreativeBloodKernel} from '@/lib/manual-editor/creative-blood';
import styles from './manual-editor.module.css';

type Props={disabled:boolean;colorSupported:boolean;onApply:(values:CreativeLookValues)=>void;onError:(error:unknown)=>void};
/** Each selection mounts a fresh, keyed instance. A late async kernel load
 * cannot commit a preset into another selected clip or a blocked editor. */
export default function CreativeLookPresets(props:Props){
 const [look,setLook]=useState<CreativeLook>('muted-cinema'),[intensity,setIntensity]=useState(100);
 const [pending,setPending]=useState(false),[message,setMessage]=useState('');
 const latest=useRef(props);latest.current=props;
 const controller=useRef<AbortController|null>(null),kernel=useRef<CreativeBloodKernel|undefined>(undefined);
 useEffect(()=>()=>controller.current?.abort(),[]);
 const apply=async()=>{
  if(controller.current||latest.current.disabled||!latest.current.colorSupported)return;
  const ac=new AbortController();controller.current=ac;setPending(true);setMessage('');
  try{
   let core=kernel.current;
   if(!core){
    try{core=await loadCreativeBloodKernel(ac.signal);kernel.current=core}
    catch(error){if(ac.signal.aborted)throw error}
   }
   if(ac.signal.aborted||latest.current.disabled||!latest.current.colorSupported)return;
   const plan=planCreativeLook(look,intensity,core);
   latest.current.onApply(plan.values);
   setMessage(plan.engine==='blood'?'Look applied with Blood creative math.':'Blood unavailable; look applied with equivalent local math.');
  }catch(error){if(!ac.signal.aborted)latest.current.onError(error)}
  finally{if(controller.current===ac){controller.current=null;if(!ac.signal.aborted)setPending(false)}}
 };
 return <fieldset disabled={props.disabled||pending||!props.colorSupported} style={{border:'1px solid var(--border, #343238)',borderRadius:8,padding:10,minWidth:0}}>
  <legend>Original color looks</legend>
  <label>Look<select aria-label="Color look" value={look} onChange={e=>{setLook(e.target.value as CreativeLook);setMessage('')}}>{CREATIVE_LOOK_IDS.map(id=><option key={id} value={id}>{CREATIVE_LOOKS[id].label}</option>)}</select></label>
  <p className={styles.micro}>{CREATIVE_LOOKS[look].description} Replaces brightness, contrast and saturation only.</p>
  <label>Intensity · {intensity}%<input aria-label="Color look intensity" type="range" min={0} max={100} step={5} value={intensity} onChange={e=>{setIntensity(Number(e.target.value));setMessage('')}}/></label>
  <button type="button" disabled={props.disabled||pending||!props.colorSupported} onClick={()=>void apply()}>{pending?'Applying look…':'Apply color look'}</button>
  <p role="status" className={styles.micro}>{message||(!props.colorSupported?'Color looks need Canvas filter support.':'Editable adjustments, local preview and export.')}</p>
 </fieldset>
}
