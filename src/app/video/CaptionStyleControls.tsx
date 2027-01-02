'use client';
import {useState} from 'react';
import {DEFAULT_CAPTION_STYLE,type CaptionStyle} from '@/lib/manual-editor/timeline';
import {DEFAULT_CAPTION_EXTRAS,CAPTION_FONTS,CAPTION_WEIGHTS,CAPTION_ALIGNMENTS,CAPTION_ANIMATIONS,CAPTION_EASINGS,CAPTION_PRESETS} from '@/lib/manual-editor/caption-style';
import styles from './manual-editor.module.css';
type Props={style:CaptionStyle;disabled:boolean;onChange:(patch:Partial<CaptionStyle>)=>void;engine:'loading'|'blood'|'fallback';onPreview:()=>void};
const title=(v:string)=>v.charAt(0).toUpperCase()+v.slice(1).replaceAll('-',' ');
export default function CaptionStyleControls({style,disabled,onChange,engine,onPreview}:Props){
 const s={...DEFAULT_CAPTION_STYLE,...DEFAULT_CAPTION_EXTRAS,...style},[preset,setPreset]=useState<keyof typeof CAPTION_PRESETS>('clean');
 return <details className={styles.details}>
  <summary>Caption style &amp; animation</summary>
  <button type="button" disabled={disabled} onClick={onPreview}>Preview caption at midpoint</button>
  <label>Original style preset <select aria-label="Caption style preset" value={preset} disabled={disabled} onChange={e=>setPreset(e.target.value as typeof preset)}>{Object.entries(CAPTION_PRESETS).map(([id,p])=><option key={id} value={id}>{p.label}</option>)}</select></label>
  <button type="button" disabled={disabled} onClick={()=>onChange(CAPTION_PRESETS[preset].style)}>Apply caption preset</button>
  <label>Placement<select aria-label="Caption placement" value={s.position} disabled={disabled} onChange={e=>onChange({position:e.target.value as CaptionStyle['position']})}><option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option></select></label>
  <label>Horizontal offset · {Math.round(s.offsetX*100)}%<input aria-label="Caption horizontal offset" type="range" min="-1" max="1" step=".05" value={s.offsetX} disabled={disabled} onChange={e=>onChange({offsetX:Number(e.target.value)})}/></label>
  <label>Vertical offset · {Math.round(s.offsetY*100)}%<input aria-label="Caption vertical offset" type="range" min="-1" max="1" step=".05" value={s.offsetY} disabled={disabled} onChange={e=>onChange({offsetY:Number(e.target.value)})}/></label>
  <small className={styles.micro}>Offsets move within the available safe edges; they preserve readable text on the canvas.</small>
  <label>Font family<select aria-label="Caption font family" value={s.fontFamily} disabled={disabled} onChange={e=>onChange({fontFamily:e.target.value as CaptionStyle['fontFamily']})}>{CAPTION_FONTS.map(k=><option key={k} value={k}>{k==='sans'?'Sans serif':k==='serif'?'Serif':'Monospace'}</option>)}</select></label>
  <label>Font weight<select aria-label="Caption font weight" value={s.fontWeight} disabled={disabled} onChange={e=>onChange({fontWeight:Number(e.target.value) as CaptionStyle['fontWeight']})}>{CAPTION_WEIGHTS.map((n,i)=><option key={n} value={n}>{['Regular','Semibold','Bold','Heavy'][i]}</option>)}</select></label>
  <label>Alignment<select aria-label="Caption alignment" value={s.align} disabled={disabled} onChange={e=>onChange({align:e.target.value as CaptionStyle['align']})}>{CAPTION_ALIGNMENTS.map(k=><option key={k} value={k}>{title(k)}</option>)}</select></label>
  <label>Font size <input aria-label="Caption font size" type="range" value={s.fontScale} min=".5" max="2" step=".1" disabled={disabled} onChange={e=>onChange({fontScale:Number(e.target.value)})}/></label>
  <label>Line spacing <input aria-label="Caption line spacing" type="range" value={s.lineSpacing} min="1" max="1.8" step=".02" disabled={disabled} onChange={e=>onChange({lineSpacing:Number(e.target.value)})}/></label>
  <label>Text color <input aria-label="Caption color" type="color" value={s.color} disabled={disabled} onChange={e=>onChange({color:e.target.value})}/></label>
  <label>Text opacity <input aria-label="Caption text opacity" type="range" value={s.textOpacity} min="0" max="1" step=".05" disabled={disabled} onChange={e=>onChange({textOpacity:Number(e.target.value)})}/></label>
  <label>Outline color <input aria-label="Caption outline color" type="color" value={s.outlineColor} disabled={disabled} onChange={e=>onChange({outlineColor:e.target.value})}/></label>
  <label>Outline width <input aria-label="Caption outline width" type="range" value={s.outlineWidth} min="0" max=".12" step=".01" disabled={disabled} onChange={e=>onChange({outlineWidth:Number(e.target.value)})}/></label>
  <label>Background <input aria-label="Caption background" type="color" value={s.background} disabled={disabled} onChange={e=>onChange({background:e.target.value})}/></label>
  <label>Background opacity <input aria-label="Caption background opacity" type="range" value={s.backgroundOpacity} min="0" max="1" step=".05" disabled={disabled} onChange={e=>onChange({backgroundOpacity:Number(e.target.value)})}/></label>
  <fieldset className={styles.motionInspector}><legend>Animated entry &amp; exit</legend>
   {(['enter','exit'] as const).map(key=><label key={key}>{key==='enter'?'Entry':'Exit'}<select aria-label={'Caption '+(key==='enter'?'entry':'exit')+' animation'} value={s[key]} disabled={disabled} onChange={e=>onChange({[key]:e.target.value as CaptionStyle['enter']})}>{CAPTION_ANIMATIONS.map(k=><option key={k} value={k}>{title(k)}</option>)}</select></label>)}
   <label>Animation duration · {s.animationMs} ms<input aria-label="Caption animation duration" type="range" min="0" max="1500" step="50" value={s.animationMs} disabled={disabled} onChange={e=>onChange({animationMs:Number(e.target.value)})}/></label>
   <label>Easing<select aria-label="Caption animation easing" value={s.easing} disabled={disabled} onChange={e=>onChange({easing:e.target.value as CaptionStyle['easing']})}>{CAPTION_EASINGS.map(k=><option key={k} value={k}>{title(k)}</option>)}</select></label>
   <small className={styles.micro}>Each animation is limited to half the caption duration. Scrub or play the timeline to preview. Curve engine: {engine==='blood'?'Blood WASM verified':engine==='loading'?'Loading local Blood…':'Equivalent deterministic local math'}.</small>
  </fieldset>
  <button type="button" disabled={disabled} onClick={()=>onChange({...DEFAULT_CAPTION_STYLE,...DEFAULT_CAPTION_EXTRAS})}>Reset caption style</button>
 </details>
}
