'use client';
import {useEffect,useState} from 'react';
import {ImageIcon,Music2,Trash2} from 'lucide-react';
import {DEFAULT_CLIP_VISUAL,audioTrackDuration,type AudioTrack,type ImageOverlay,type ClipVisual,type AssetMetadata} from '@/lib/manual-editor/timeline';
import styles from './manual-editor.module.css';

export type TrackSelection={kind:'image'|'audio';id:string};
const sec=(v:number)=>(v/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const ms=(v:string)=>{
 if(!v.trim()||!Number.isFinite(Number(v)))throw Error('Enter valid seconds.');
 return Math.round(Number(v)*1000);
};
type Common={asset:AssetMetadata;duration:number;disabled:boolean;onRemove:()=>void;onError:(error:unknown)=>void};
type OverlayProps=Common&{overlay:ImageOverlay;onApply:(next:ImageOverlay)=>void;onVisual:(patch:Partial<ClipVisual>)=>void;colorSupported:boolean};
type AudioProps=Common&{track:AudioTrack;onApply:(next:AudioTrack)=>void};
const visualControls=([['scale','Scale',.25,3,.05],['x','Horizontal position',-1,1,.05],['y','Vertical position',-1,1,.05],['rotation','Rotation',-180,180,5],['opacity','Opacity',0,1,.05],['brightness','Brightness',0,2,.05],['contrast','Contrast',0,2,.05],['saturation','Saturation',0,2,.05]] as const);

export function ImageTrackInspector({overlay,asset,duration,disabled,onApply,onVisual,colorSupported,onRemove,onError}:OverlayProps){
 const [start,setStart]=useState(sec(overlay.startMs)),[end,setEnd]=useState(sec(overlay.endMs));
 useEffect(()=>{setStart(sec(overlay.startMs));setEnd(sec(overlay.endMs))},[overlay.id,overlay.startMs,overlay.endMs]);
 const visual=overlay.visual??DEFAULT_CLIP_VISUAL;
 const apply=()=>{try{onApply({...overlay,startMs:ms(start),endMs:ms(end)})}catch(e){onError(e)}};
 return <>
  <strong className={styles.assetName}><ImageIcon size={13}/> {asset.name}</strong>
  <p className={styles.micro}>Image overlay · above video, below captions · {asset.width}×{asset.height}</p>
  <div className={styles.trimFields}>
   <label>Start (s)<input aria-label="Overlay start seconds" type="number" min={0} max={sec(duration)} step=".001" value={start} disabled={disabled} onChange={e=>setStart(e.target.value)}/></label>
   <label>End (s)<input aria-label="Overlay end seconds" type="number" min={.1} max={sec(duration)} step=".001" value={end} disabled={disabled} onChange={e=>setEnd(e.target.value)}/></label>
  </div>
  <button disabled={disabled} onClick={apply}>Apply overlay timing</button>
  <label>Fit <select aria-label="Overlay fit" value={visual.fit} disabled={disabled} onChange={e=>onVisual({fit:e.target.value as ClipVisual['fit']})}><option value="contain">Contain</option><option value="cover">Fill / crop</option></select></label>
  {visualControls.map(([k,label,min,max,step])=><label key={k}>{label} · {visual[k]}<input aria-label={'Overlay '+label.toLowerCase()} type="range" min={min} max={max} step={step} value={visual[k]} disabled={disabled||!colorSupported&&['brightness','contrast','saturation'].includes(k)} onChange={e=>onVisual({[k]:Number(e.target.value)})}/></label>)}
  {!colorSupported&&<small>Color controls need Canvas filter support in this browser.</small>}
  <button disabled={disabled} onClick={()=>onVisual({...DEFAULT_CLIP_VISUAL})}>Reset overlay transform</button>
  <small className={styles.micro}>Output {sec(overlay.startMs)}–{sec(overlay.endMs)}s · independent of the video cuts</small>
  <button disabled={disabled} onClick={onRemove}><Trash2 size={14}/> Remove overlay</button>
 </>;
}

export function AudioTrackInspector({track,asset,duration,disabled,onApply,onRemove,onError}:AudioProps){
 const [start,setStart]=useState(sec(track.startMs)),[inMs,setIn]=useState(sec(track.inMs)),[outMs,setOut]=useState(sec(track.outMs)),[volume,setVolume]=useState(String(track.volume)),[fadeIn,setFadeIn]=useState(sec(track.fadeInMs)),[fadeOut,setFadeOut]=useState(sec(track.fadeOutMs));
 useEffect(()=>{setStart(sec(track.startMs));setIn(sec(track.inMs));setOut(sec(track.outMs));setVolume(String(track.volume));setFadeIn(sec(track.fadeInMs));setFadeOut(sec(track.fadeOutMs))},[track.id,track.startMs,track.inMs,track.outMs,track.volume,track.fadeInMs,track.fadeOutMs]);
 const apply=()=>{try{if(!volume.trim()||!Number.isFinite(Number(volume)))throw Error('Enter a valid volume.');onApply({...track,startMs:ms(start),inMs:ms(inMs),outMs:ms(outMs),volume:Number(volume),fadeInMs:ms(fadeIn),fadeOutMs:ms(fadeOut)})}catch(e){onError(e)}};
 return <>
  <strong className={styles.assetName}><Music2 size={13}/> {asset.name}</strong>
  <p className={styles.micro}>Mix with video source audio · source {sec(asset.durationMs)}s</p>
  <label>Timeline start (s)<input aria-label="Audio timeline start seconds" type="number" min={0} max={sec(duration)} step=".001" value={start} disabled={disabled} onChange={e=>setStart(e.target.value)}/></label>
  <div className={styles.trimFields}>
   <label>Source in (s)<input aria-label="Audio source in seconds" type="number" min={0} max={sec(asset.durationMs)} step=".001" value={inMs} disabled={disabled} onChange={e=>setIn(e.target.value)}/></label>
   <label>Source out (s)<input aria-label="Audio source out seconds" type="number" min={.1} max={sec(asset.durationMs)} step=".001" value={outMs} disabled={disabled} onChange={e=>setOut(e.target.value)}/></label>
  </div>
  <label>Volume · {Math.round(Number(volume)*100)}%<input aria-label="Audio layer volume" type="range" min={0} max={1} step=".05" value={volume} disabled={disabled} onChange={e=>setVolume(e.target.value)}/></label>
  <div className={styles.trimFields}>
   <label>Fade in (s)<input aria-label="Audio fade in seconds" type="number" min={0} max={sec(duration)} step=".001" value={fadeIn} disabled={disabled} onChange={e=>setFadeIn(e.target.value)}/></label>
   <label>Fade out (s)<input aria-label="Audio fade out seconds" type="number" min={0} max={sec(duration)} step=".001" value={fadeOut} disabled={disabled} onChange={e=>setFadeOut(e.target.value)}/></label>
  </div>
  <button disabled={disabled} onClick={apply}>Apply audio settings</button>
  <small className={styles.micro}>Output {sec(track.startMs)}–{sec(track.startMs+audioTrackDuration(track))}s · trim and fades stay within the video duration</small>
  <button disabled={disabled} onClick={onRemove}><Trash2 size={14}/> Remove audio layer</button>
 </>;
}
