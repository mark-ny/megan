'use client';
import {DEFAULT_TEMPLATE_STYLE,TEMPLATE_MOTIONS,TEMPLATE_TRANSITIONS_IN,TEMPLATE_TRANSITIONS_OUT,type TemplateStyle} from '@/lib/manual-editor/timeline';
import styles from './reference-template.module.css';
const pretty=(value:string)=>value.split('-').map((word,i)=>i===0?word.charAt(0).toUpperCase()+word.slice(1):word).join(' ');
export default function TemplateStyleControls({style,disabled,label,onChange}:{style?:TemplateStyle;disabled:boolean;label:string;onChange:(next:TemplateStyle)=>void}){
 const visual=style??DEFAULT_TEMPLATE_STYLE;
 const change=(patch:Partial<TemplateStyle>)=>onChange({...visual,...patch});
 return <div className={styles.styleControls}>
  <label>Motion<select aria-label={label+' motion'} value={visual.motion} disabled={disabled} onChange={e=>{const motion=e.target.value as TemplateStyle['motion'];change({motion,intensity:motion!=='none'&&visual.intensity===0?.65:visual.intensity})}}>{TEMPLATE_MOTIONS.map(v=><option key={v} value={v}>{pretty(v)}</option>)}</select></label>
  <label>Transition in<select aria-label={label+' transition in'} value={visual.transitionIn} disabled={disabled} onChange={e=>{const transitionIn=e.target.value as TemplateStyle['transitionIn'];change({transitionIn,transitionMs:transitionIn!=='cut'&&visual.transitionMs===0?200:visual.transitionMs,intensity:transitionIn!=='cut'&&visual.intensity===0?.65:visual.intensity})}}>{TEMPLATE_TRANSITIONS_IN.map(v=><option key={v} value={v}>{pretty(v)}</option>)}</select></label>
  <label>Transition out<select aria-label={label+' transition out'} value={visual.transitionOut} disabled={disabled} onChange={e=>{const transitionOut=e.target.value as TemplateStyle['transitionOut'];change({transitionOut,transitionMs:transitionOut!=='cut'&&visual.transitionMs===0?200:visual.transitionMs,intensity:transitionOut!=='cut'&&visual.intensity===0?.65:visual.intensity})}}>{TEMPLATE_TRANSITIONS_OUT.map(v=><option key={v} value={v}>{pretty(v)}</option>)}</select></label>
  <label>Transition · {visual.transitionMs}ms<input aria-label={label+' transition length'} type="range" min={0} max={1000} step={25} disabled={disabled} value={visual.transitionMs} onChange={e=>change({transitionMs:Number(e.target.value)})}/></label>
  <label>Intensity · {Math.round(visual.intensity*100)}%<input aria-label={label+' effect intensity'} type="range" min={0} max={1} step=".05" disabled={disabled} value={visual.intensity} onChange={e=>change({intensity:Number(e.target.value)})}/></label>
  <button type="button" disabled={disabled} onClick={()=>onChange({...DEFAULT_TEMPLATE_STYLE})}>Clear effects</button>
 </div>;
}
