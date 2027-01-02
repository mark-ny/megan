'use client';
import VideoCropControls from './VideoCropControls';
import ChromaKeyControls from './ChromaKeyControls';
import type {ChromaKey,ChromaProcessor} from '@/lib/manual-editor/chroma-key';
import {useEffect,useState} from 'react';
import {Film,Trash2} from 'lucide-react';
import {DEFAULT_CLIP_VISUAL,videoOverlayDuration,MAX_VIDEO_OVERLAY_MS,MIN_CLIP_MS,moveVideoOverlay,type AssetMetadata,type ClipVisual,type Project,type VideoOverlay,type ImageCrop} from '@/lib/manual-editor/timeline';
import styles from './manual-editor.module.css';
const seconds=(ms:number)=>(ms/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const millis=(s:string)=>{if(!s.trim()||!Number.isFinite(Number(s)))throw Error('Enter valid seconds.');return Math.round(Number(s)*1000)};
export function VideoOverlayInspector({layer,asset,duration,disabled,onApply,onCrop,onChroma,chromaEngine,onRemove,onError}:{layer:VideoOverlay;asset:AssetMetadata;duration:number;disabled:boolean;onApply:(next:VideoOverlay)=>void;onCrop:(crop:ImageCrop|null)=>void;onChroma:(key:ChromaKey|null)=>void;chromaEngine?:ChromaProcessor['engine'];onRemove:()=>void;onError:(error:unknown)=>void}){
 const [start,setStart]=useState(seconds(layer.startMs)),[sourceIn,setIn]=useState(seconds(layer.inMs)),[sourceOut,setOut]=useState(seconds(layer.outMs)),[visual,setVisual]=useState<ClipVisual>(layer.visual??DEFAULT_CLIP_VISUAL);
 useEffect(()=>{setStart(seconds(layer.startMs));setIn(seconds(layer.inMs));setOut(seconds(layer.outMs));setVisual(layer.visual??DEFAULT_CLIP_VISUAL)},[layer]);
 function apply(){try{onApply({...layer,startMs:millis(start),inMs:millis(sourceIn),outMs:millis(sourceOut),visual})}catch(e){onError(e)}}
 return <>
  <strong className={styles.assetName}><Film size={14}/> {asset.name}</strong>
  <p className={styles.micro}>V2 picture-in-picture · over V1, below images and captions. Source audio is always muted. One clip, 0.1–6s, sampled at 24 fps, up to 480px cached long edge (48 MiB budget). Original file unchanged.</p>
  <label>Timeline start (s)<input aria-label="Video overlay start seconds" type="number" min={0} max={seconds(duration-MIN_CLIP_MS)} step=".001" value={start} onChange={e=>setStart(e.target.value)} disabled={disabled}/></label>
  <div className={styles.trimFields}><label>Source in (s)<input aria-label="Video overlay source in seconds" type="number" min={0} max={seconds(asset.durationMs-MIN_CLIP_MS)} step=".001" value={sourceIn} onChange={e=>setIn(e.target.value)} disabled={disabled}/></label><label>Source out (s)<input aria-label="Video overlay source out seconds" type="number" min=".1" max={seconds(asset.durationMs)} step=".001" value={sourceOut} onChange={e=>setOut(e.target.value)} disabled={disabled}/></label></div>
  <label>Fit<select aria-label="Video overlay fit" value={visual.fit} onChange={e=>setVisual({...visual,fit:e.target.value as ClipVisual['fit']})} disabled={disabled}><option value="contain">Contain</option><option value="cover">Fill</option></select></label>
  {([['scale','Scale',.25,3,.05],['x','Horizontal position',-1,1,.05],['y','Vertical position',-1,1,.05],['rotation','Rotation',-180,180,5],['opacity','Opacity',0,1,.05]] as const).map(([key,label,min,max,step])=><label key={key}>{label} · {visual[key]}<input aria-label={'Video overlay '+label.toLowerCase()} type="range" min={min} max={max} step={step} value={visual[key]} onChange={e=>setVisual({...visual,[key]:Number(e.target.value)})} disabled={disabled}/></label>)}
  <button type="button" disabled={disabled} onClick={()=>setVisual({...DEFAULT_CLIP_VISUAL,scale:.5})}>Reset V2 transform</button>
  <button type="button" disabled={disabled} onClick={apply}>Apply video overlay settings</button>
  <VideoCropControls kind="overlay" crop={layer.crop} disabled={disabled} onApply={onCrop} onError={onError}/>
  <ChromaKeyControls value={layer.chromaKey} hidden={!!layer.hidden} disabled={disabled} engine={chromaEngine} onApply={onChroma} onError={onError}/>
  <small className={styles.micro}>Output {seconds(layer.startMs)}–{seconds(layer.startMs+videoOverlayDuration(layer))}s · source trim max {MAX_VIDEO_OVERLAY_MS/1000}s. Apply changes to preview them; arrow keys on the V2 clip adjust placement.</small>
  <button type="button" disabled={disabled} onClick={onRemove}><Trash2 size={14}/> Remove video overlay</button>
 </>
}
export function VideoOverlayRow({project,assets,duration,selected,disabled,onSelect,onCommit,onError}:{project:Project;assets:readonly AssetMetadata[];duration:number;selected:boolean;disabled:boolean;onSelect:(layer:VideoOverlay)=>void;onCommit:(project:Project)=>void;onError:(error:unknown)=>void}){
 const layer=project.videoOverlays?.[0],asset=assets.find(a=>a.id===layer?.assetId);
 return <div className={styles.extraTrack+' '+styles.videoOverlayRow} role="group" aria-label="Independent video overlay lane"><span className={styles.trackLabel}>V2</span>{layer?<button className={styles.extraBlock} style={{left:layer.startMs/Math.max(1,duration)*100+'%',width:videoOverlayDuration(layer)/Math.max(1,duration)*100+'%'}} aria-label={'Select video overlay '+asset?.name} aria-pressed={selected} data-layer-locked={!!layer.locked} data-layer-inactive={!!layer.hidden} disabled={disabled} onClick={()=>onSelect(layer)} onKeyDown={e=>{if(disabled||e.ctrlKey||e.metaKey||e.altKey||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();e.stopPropagation();onSelect(layer);if(layer.locked)return;const delta=e.shiftKey?500:50;try{const next=moveVideoOverlay(project,layer.id,e.key==='Home'?0:e.key==='End'?duration:layer.startMs+(e.key==='ArrowLeft'?-delta:delta),assets);if(next.videoOverlays![0].startMs!==layer.startMs)onCommit(next)}catch(error){onError(error)}}}><Film size={12}/><span>{asset?.name??'Video overlay'}</span><small>{layer.hidden?'Hidden':'Muted'}{layer.locked?' · Locked':''}</small></button>:<small>Import a video to the bin, then place it on V2.</small>}</div>
}
