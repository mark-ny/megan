'use client';
import {useEffect,useState} from 'react';
import {motionTick,motionTime,motionTransform,MOTION_EASINGS,MAX_LAYER_MOTION_KEYS,type MotionKeyframe,type MotionEasing} from '@/lib/manual-editor/motion-keyframes';
import type {ClipVisual} from '@/lib/manual-editor/timeline';
import styles from './manual-editor.module.css';
type Props={kind:'video'|'image';keys?:readonly MotionKeyframe[];visual:ClipVisual;duration:number;start:number;position:number;disabled:boolean;engine:'loading'|'blood'|'fallback';onUpsert:(key:MotionKeyframe,previousAt?:number)=>boolean;onRemove:(at:number)=>void;onClear:()=>void;onSeek:(globalMs:number)=>void;onError:(e:unknown)=>void};
const fields=[['x','Horizontal position',-1,1,.01],['y','Vertical position',-1,1,.01],['scale','Scale',.25,3,.05],['rotation','Rotation',-180,180,5],['opacity','Opacity',0,1,.05]] as const;
const sec=(ms:number)=>(ms/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const pretty=(s:string)=>s==='linear'?'Linear':s==='ease-in'?'Ease in':s==='ease-out'?'Ease out':'Ease in & out';
type Draft=Record<keyof Pick<MotionKeyframe,'x'|'y'|'scale'|'rotation'|'opacity'>,string>&{time:string;easing:MotionEasing};
function draftFor(key:MotionKeyframe,duration:number):Draft{return {time:sec(motionTime(key.at,duration)),x:String(key.x),y:String(key.y),scale:String(key.scale),rotation:String(key.rotation),opacity:String(key.opacity),easing:key.easing}}
export default function MotionKeyframeEditor({kind,keys=[],visual,duration,start,position,disabled,engine,onUpsert,onRemove,onClear,onSeek,onError}:Props){
 const tick=duration>0?motionTick(position-start,duration):0,inside=duration>0&&position>=start-.001&&position<=start+duration+.001;
 const matching=keys.find(k=>k.at===tick);
 const [selectedAt,setSelectedAt]=useState<number|undefined>(undefined),[draft,setDraft]=useState<Draft|null>(null);
 const selected=keys.find(k=>k.at===selectedAt);
 // Only sync the editor when key values/time actually change, not while
 // a user types inside a draft field or the global playhead advances.
 const signature=selected?JSON.stringify(selected)+':'+duration:'';
 useEffect(()=>{if(selected)setDraft(draftFor(selected,duration));else{setSelectedAt(undefined);setDraft(null)}},[signature]);
 const add=()=>{if(!inside)return;const key:MotionKeyframe={...motionTransform(visual),at:tick,easing:matching?.easing??'linear',...(matching?.easeFrom!==undefined?{easeFrom:matching.easeFrom,easeTo:matching.easeTo}:{})};if(onUpsert(key))setSelectedAt(tick)};
 function edit(){if(!draft||!selected)return;try{
  if(!draft.time.trim()||!Number.isFinite(Number(draft.time))||Number(draft.time)<0||Number(draft.time)*1000>duration+.501)throw Error('Keyframe time must be inside the selected layer.');
  // Seconds are displayed to three decimals. Preserve the exact normalized
  // time when editing its pose/ease without changing that displayed time.
  const at=draft.time===sec(motionTime(selected.at,duration))?selected.at:motionTick(Number(draft.time)*1000,duration),next={at,easing:draft.easing} as MotionKeyframe;
  for(const [name] of fields){if(!draft[name].trim()||!Number.isFinite(Number(draft[name])))throw Error('Enter a valid motion value.');next[name]=Number(draft[name])}
  if(draft.easing===selected.easing&&selected.easeFrom!==undefined){next.easeFrom=selected.easeFrom;next.easeTo=selected.easeTo}
  if(onUpsert(next,selected.at)){setSelectedAt(at);onSeek(start+motionTime(at,duration))}
 }catch(e){onError(e)}}
 return <section className={styles.motionInspector} aria-label="Motion keyframes">
  <header><strong>Motion keyframes</strong><span>{keys.length}/{MAX_LAYER_MOTION_KEYS} keys</span></header>
  <small className={styles.micro} role="status">Curve engine: {engine==='blood'?'Blood WASM · verified':engine==='loading'?'Loading local Blood…':'Deterministic TS fallback'}</small>
  <p className={styles.micro}>Animate position, scale, rotation and opacity at relative output times. Trim or speed changes rescale key times with the layer. Before/after keys the pose holds. The easing on a key affects the next segment.</p>
  <button type="button" disabled={disabled||!inside||!matching&&keys.length>=MAX_LAYER_MOTION_KEYS} onClick={add}>{matching?'Update keyframe at playhead':'Add keyframe at playhead'}</button>
  {!inside&&<small className={styles.micro}>Move the playhead inside this layer to add a key.</small>}
  <div className={styles.motionRail} role="group" aria-label="Motion keyframe markers">
    {keys.map((k,i)=><button key={k.at} type="button" className={styles.motionMarker} style={{left:k.at/1_000_000*100+'%'}} aria-label={'Motion keyframe '+(i+1)+' at '+sec(motionTime(k.at,duration))+' seconds'} aria-pressed={k.at===selectedAt} title={sec(motionTime(k.at,duration))+'s · '+pretty(k.easing)} disabled={disabled} onClick={()=>{setSelectedAt(k.at);onSeek(start+motionTime(k.at,duration))}}>◆</button>)}
    {!keys.length&&<span>No keyframes yet</span>}
    {inside&&<i aria-hidden style={{left:tick/1_000_000*100+'%'}}/>}
  </div>
  {keys.length>0&&<div className={styles.motionKeyList}>{keys.map((k,i)=><button type="button" disabled={disabled} key={k.at} aria-pressed={k.at===selectedAt} onClick={()=>{setSelectedAt(k.at);onSeek(start+motionTime(k.at,duration))}}>{i+1} · {sec(motionTime(k.at,duration))}s</button>)}</div>}
  {draft&&selected&&<>
   <label>Key time (s within layer)<input aria-label="Motion keyframe time seconds" type="number" min={0} max={sec(duration)} step=".001" value={draft.time} disabled={disabled} onChange={e=>setDraft({...draft,time:e.target.value})}/></label>
   <div className={styles.trimFields}>{fields.map(([field,label,min,max,step])=><label key={field}>{label}<input aria-label={'Motion keyframe '+label.toLowerCase()} type="number" min={field==='scale'&&kind==='image'?.1:min} max={field==='scale'&&kind==='image'?5:max} step={step} value={draft[field]} disabled={disabled} onChange={e=>setDraft({...draft,[field]:e.target.value})}/></label>)}</div>
   <label>Ease to next key<select aria-label="Motion keyframe easing" value={draft.easing} disabled={disabled} onChange={e=>setDraft({...draft,easing:e.target.value as MotionEasing})}>{MOTION_EASINGS.map(k=><option key={k} value={k}>{pretty(k)}</option>)}</select></label>
   <button type="button" disabled={disabled} onClick={edit}>Apply keyframe settings</button>
   <button type="button" disabled={disabled} onClick={()=>{onRemove(selected.at);setSelectedAt(undefined)}}>Remove selected keyframe</button>
  </>}
  {!!keys.length&&<button type="button" disabled={disabled} onClick={()=>{onClear();setSelectedAt(undefined)}}>Clear motion keys (static pose)</button>}
  {!!keys.length&&<small className={styles.micro}>While animated, transform sliders or canvas handles update a key at the current playhead. Fit, crop and color stay static.</small>}
 </section>
}
