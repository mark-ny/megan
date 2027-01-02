'use client';
import {useEffect,useRef,useState} from 'react';
import {ImageIcon,Music2,Trash2} from 'lucide-react';
import AudioVolumeKeyframes from "./AudioVolumeKeyframes";
import {audioVolumeAt} from "@/lib/manual-editor/audio-volume-keyframes";
import {DEFAULT_CLIP_VISUAL,editAudioVolumeAt,upsertAudioVolumeKey,removeAudioVolumeKey,clearAudioVolumeKeys,DEFAULT_IMAGE_CROP,MIN_IMAGE_OVERLAY_SCALE,MAX_IMAGE_OVERLAY_SCALE,validateImageCrop,audioTrackDuration,audioTrackRate,stretchAudioTrackEdge,MAX_AUDIO_TRACK_VOLUME,type Project,type AudioTrack,type ImageOverlay,type ImageCrop,type ClipVisual,type AssetMetadata} from '@/lib/manual-editor/timeline';
import styles from './manual-editor.module.css';
import CreativeLookPresets from './CreativeLookPresets';
import type {AudioEditMode} from './ManualTrackRows';

export type TrackSelection={kind:'image'|'audio'|'video';id:string};
const sec=(v:number)=>(v/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const ms=(v:string)=>{
 if(!v.trim()||!Number.isFinite(Number(v)))throw Error('Enter valid seconds.');
 return Math.round(Number(v)*1000);
};
type Common={asset:AssetMetadata;duration:number;disabled:boolean;onRemove:()=>void;onError:(error:unknown)=>void};
type OverlayProps=Common&{overlay:ImageOverlay;displayVisual?:ClipVisual;onApply:(next:ImageOverlay)=>void;onVisual:(patch:Partial<ClipVisual>)=>void;colorSupported:boolean};
type AudioProps=Common&{track:AudioTrack;onApply:(next:AudioTrack)=>void;mode:AudioEditMode;onMode:(mode:AudioEditMode)=>void;project:Project;assets:readonly AssetMetadata[];onProject:(project:Project)=>void;position:number;onSeek:(ms:number)=>void};
const visualControls=([['scale','Scale',MIN_IMAGE_OVERLAY_SCALE,MAX_IMAGE_OVERLAY_SCALE,.05],['x','Horizontal position',-1,1,.05],['y','Vertical position',-1,1,.05],['rotation','Rotation',-180,180,5],['opacity','Opacity',0,1,.05],['brightness','Brightness',0,2,.05],['contrast','Contrast',0,2,.05],['saturation','Saturation',0,2,.05]] as const);

export function ImageTrackInspector({overlay,displayVisual,asset,duration,disabled,onApply,onVisual,colorSupported,onRemove,onError}:OverlayProps){
 const [start,setStart]=useState(sec(overlay.startMs)),[end,setEnd]=useState(sec(overlay.endMs));
 useEffect(()=>{setStart(sec(overlay.startMs));setEnd(sec(overlay.endMs))},[overlay.id,overlay.startMs,overlay.endMs]);
 const visual=displayVisual??overlay.visual??DEFAULT_CLIP_VISUAL;
 const crop=overlay.crop??DEFAULT_IMAGE_CROP;
 const cropText=(c:Readonly<ImageCrop>)=>({left:String(Math.round(c.left*10000)/100),top:String(Math.round(c.top*10000)/100),right:String(Math.round(c.right*10000)/100),bottom:String(Math.round(c.bottom*10000)/100)});
 const [cropDraft,setCropDraft]=useState(()=>cropText(crop));
 useEffect(()=>{setCropDraft(cropText(crop))},[overlay.id,crop.left,crop.top,crop.right,crop.bottom]);
 const applyCrop=()=>{try{
  const read=(edge:keyof ImageCrop)=>{const v=cropDraft[edge];if(!v.trim()||!Number.isFinite(Number(v)))throw Error('Enter valid crop percentages.');return Number(v)/100};
  const next=validateImageCrop({left:read('left'),top:read('top'),right:read('right'),bottom:read('bottom')});
  if(Object.keys(next).some(k=>next[k as keyof ImageCrop]!==crop[k as keyof ImageCrop]))onApply({...overlay,crop:next});
 }catch(e){onError(e)}};
 const apply=()=>{try{onApply({...overlay,startMs:ms(start),endMs:ms(end)})}catch(e){onError(e)}};
 return <>
  <strong className={styles.assetName}><ImageIcon size={13}/> {asset.name}</strong>
  <p className={styles.micro}>Image overlay · above video, below captions · {asset.width}×{asset.height}</p>
  <small className={styles.micro}>While paused within this layer, drag the image on the preview canvas, use its corner handles to resize, or its round handle to rotate. Crop and color controls below apply to the same image.</small>
  <div className={styles.trimFields}>
   <label>Start (s)<input aria-label="Overlay start seconds" type="number" min={0} max={sec(duration)} step=".001" value={start} disabled={disabled} onChange={e=>setStart(e.target.value)}/></label>
   <label>End (s)<input aria-label="Overlay end seconds" type="number" min={.1} max={sec(duration)} step=".001" value={end} disabled={disabled} onChange={e=>setEnd(e.target.value)}/></label>
  </div>
  <button disabled={disabled} onClick={apply}>Apply overlay timing</button>
  <small className={styles.micro}>Drag the image on its timeline row to move it. Select it to reveal both resize handles. Arrow keys adjust by 50 ms, Shift+arrow by 500 ms, Home/End to the boundary, Escape cancels a drag. Timing edits never crop or replace the image.</small>
  <button type="button" disabled={disabled||duration<100||overlay.startMs===0&&overlay.endMs===Math.floor(duration)} onClick={()=>{try{onApply({...overlay,startMs:0,endMs:Math.floor(duration)})}catch(e){onError(e)}}}>Fill video duration</button>
  <label>Fit <select aria-label="Overlay fit" value={visual.fit} disabled={disabled} onChange={e=>onVisual({fit:e.target.value as ClipVisual['fit']})}><option value="contain">Contain</option><option value="cover">Fill / crop</option></select></label>
  <details>
   <summary>Crop source image</summary>
   <p className={styles.micro}>Remove a percentage from each source edge. The remaining image fits the canvas without changing timing or the original file.</p>
   <div className={styles.trimFields}>{(['left','right','top','bottom'] as const).map(edge=><label key={edge}>{edge[0].toUpperCase()+edge.slice(1)} (%)<input aria-label={'Crop image '+edge+' percent'} type="number" min="0" max="95" step="1" value={cropDraft[edge]} disabled={disabled} onChange={e=>setCropDraft(d=>({...d,[edge]:e.target.value}))}/></label>)}</div>
   <button type="button" disabled={disabled} onClick={applyCrop}>Apply image crop</button>
   <button type="button" disabled={disabled} onClick={()=>{setCropDraft(cropText(DEFAULT_IMAGE_CROP));if(Object.values(crop).some(v=>v!==0))onApply({...overlay,crop:{...DEFAULT_IMAGE_CROP}})}}>Reset image crop</button>
   <small className={styles.micro}>Keep at least 5% of the image in each direction.</small>
  </details>
  {visualControls.map(([k,label,min,max,step])=><label key={k}>{label} · {visual[k]}<input aria-label={'Overlay '+label.toLowerCase()} type="range" min={min} max={max} step={step} value={visual[k]} disabled={disabled||!colorSupported&&['brightness','contrast','saturation'].includes(k)} onChange={e=>onVisual({[k]:Number(e.target.value)})}/></label>)}
  <CreativeLookPresets key={overlay.id} disabled={disabled} colorSupported={colorSupported} onApply={onVisual} onError={onError}/>
  {!colorSupported&&<small>Color controls need Canvas filter support in this browser.</small>}
  <button disabled={disabled} onClick={()=>onVisual({...DEFAULT_CLIP_VISUAL})}>{overlay.motionKeys?.length?'Reset pose at playhead':'Reset overlay transform'}</button>
  <small className={styles.micro}>Output {sec(overlay.startMs)}–{sec(overlay.endMs)}s · independent of the video cuts</small>
  <button disabled={disabled} onClick={onRemove}><Trash2 size={14}/> Remove overlay</button>
 </>;
}

export function AudioTrackInspector({track,asset,duration,disabled,onApply,onRemove,onError,mode,onMode,project,assets,onProject,position,onSeek}:AudioProps){
 const [start,setStart]=useState(sec(track.startMs)),[inMs,setIn]=useState(sec(track.inMs)),[outMs,setOut]=useState(sec(track.outMs)),[volume,setVolume]=useState(track.volume),[fadeIn,setFadeIn]=useState(sec(track.fadeInMs)),[fadeOut,setFadeOut]=useState(sec(track.fadeOutMs)),[length,setLength]=useState(sec(audioTrackDuration(track)));
 const dragVolume=useRef<{pointer:number;last:number}|null>(null);
 const elapsed=position-track.startMs,keyed=!!track.volumeKeys?.length,inside=elapsed>=-.001&&elapsed<=audioTrackDuration(track)+.001,currentVolume=keyed?audioVolumeAt(track,elapsed):track.volume;
 useEffect(()=>{setStart(sec(track.startMs));setIn(sec(track.inMs));setOut(sec(track.outMs));setFadeIn(sec(track.fadeInMs));setFadeOut(sec(track.fadeOutMs));setLength(sec(audioTrackDuration(track)))},[track.id,track.startMs,track.inMs,track.outMs,track.fadeInMs,track.fadeOutMs,track.outputDurationMs]);
 useEffect(()=>{if(!dragVolume.current)setVolume(currentVolume)},[track.id,currentVolume]);
 const commitVolume=(next:number)=>{if(next===currentVolume)return;try{onProject(editAudioVolumeAt(project,track.id,elapsed,next,assets))}catch(e){setVolume(currentVolume);onError(e)}};
 const apply=()=>{try{
  const sourceIn=ms(inMs),sourceOut=ms(outMs),next={...track,startMs:ms(start),inMs:sourceIn,outMs:sourceOut,volume:track.volume,fadeInMs:ms(fadeIn),fadeOutMs:ms(fadeOut)};
  if(track.outputDurationMs!==undefined&&(sourceIn!==track.inMs||sourceOut!==track.outMs))next.outputDurationMs=Math.round((sourceOut-sourceIn)/audioTrackRate(track));
  onApply(next)
 }catch(e){onError(e)}};
 const stretch=()=>{try{const next=stretchAudioTrackEdge(project,track.id,'end',track.startMs+ms(length),assets);onProject(next)}catch(e){onError(e)}};
 const endVolume=()=>{const gesture=dragVolume.current;dragVolume.current=null;if(gesture)commitVolume(gesture.last)};
 const cancelVolume=()=>{dragVolume.current=null;setVolume(currentVolume)};
 return <>
  <strong className={styles.assetName}><Music2 size={13}/> {asset.name}</strong>
  <p className={styles.micro}>Mix with video source audio · source {sec(asset.durationMs)}s · {audioTrackRate(track).toFixed(2)}× playback</p>
  <div className={styles.audioEditModes}><button type="button" disabled={disabled} aria-pressed={mode==='trim'} onClick={()=>onMode('trim')}>Trim edges</button><button type="button" disabled={disabled} aria-pressed={mode==='stretch'} onClick={()=>onMode('stretch')}>Stretch edges</button></div>
  <small className={styles.micro}>{mode==='stretch'?'Drag either clip handle to change duration without changing source trim. Stretch changes pitch (0.25–4×).':'Drag either edge to trim or recover available source audio. Drag the clip body to reposition.'}</small>
  <label>Timeline start (s)<input aria-label="Audio timeline start seconds" type="number" min={0} max={sec(duration)} step=".001" value={start} disabled={disabled} onChange={e=>setStart(e.target.value)}/></label>
  <div className={styles.trimFields}>
   <label>Source in (s)<input aria-label="Audio source in seconds" type="number" min={0} max={sec(asset.durationMs)} step=".001" value={inMs} disabled={disabled} onChange={e=>setIn(e.target.value)}/></label>
   <label>Source out (s)<input aria-label="Audio source out seconds" type="number" min={.1} max={sec(asset.durationMs)} step=".001" value={outMs} disabled={disabled} onChange={e=>setOut(e.target.value)}/></label>
  </div>
  <label>{keyed?'Playhead volume before fades':'Volume'} · {Math.round(volume*100)}%<input aria-label="Audio layer volume" type="range" min={0} max={MAX_AUDIO_TRACK_VOLUME} step=".05" value={volume} disabled={disabled||keyed&&!inside} onPointerDown={e=>{dragVolume.current={pointer:e.pointerId,last:volume};e.currentTarget.setPointerCapture(e.pointerId)}} onPointerUp={endVolume} onPointerCancel={cancelVolume} onLostPointerCapture={()=>{if(dragVolume.current)cancelVolume()}} onKeyDown={e=>{if(e.key==='Escape'&&dragVolume.current){e.preventDefault();cancelVolume()}}} onChange={e=>{const next=Number(e.target.value);setVolume(next);if(dragVolume.current)dragVolume.current.last=next;else commitVolume(next)}}/></label>

  <small className={styles.micro}>Gain above 100% may clip when mixed with other audio.</small>
  <AudioVolumeKeyframes key={track.id} track={track} position={position} disabled={disabled} onUpsert={(key,previous)=>{try{onProject(upsertAudioVolumeKey(project,track.id,key,assets,previous));return true}catch(e){onError(e);return false}}} onRemove={at=>{try{onProject(removeAudioVolumeKey(project,track.id,at,assets))}catch(e){onError(e)}}} onClear={()=>{try{onProject(clearAudioVolumeKeys(project,track.id,assets))}catch(e){onError(e)}}} onSeek={onSeek} onError={onError}/>
  <div className={styles.trimFields}>
   <label>Fade in (s)<input aria-label="Audio fade in seconds" type="number" min={0} max={sec(duration)} step=".001" value={fadeIn} disabled={disabled} onChange={e=>setFadeIn(e.target.value)}/></label>
   <label>Fade out (s)<input aria-label="Audio fade out seconds" type="number" min={0} max={sec(duration)} step=".001" value={fadeOut} disabled={disabled} onChange={e=>setFadeOut(e.target.value)}/></label>
  </div>
  <button disabled={disabled} onClick={apply}>Apply audio settings</button>
  <div className={styles.trimFields}><label>Output length (s)<input aria-label="Audio output length seconds" type="number" min={.1} max={sec(duration-track.startMs)} step=".001" value={length} disabled={disabled} onChange={e=>setLength(e.target.value)}/></label><button type="button" disabled={disabled} onClick={stretch}>Stretch length</button></div>
  <small className={styles.micro}>Output {sec(track.startMs)}–{sec(track.startMs+audioTrackDuration(track))}s · trim and fades stay within the video duration</small>
  <button disabled={disabled} onClick={onRemove}><Trash2 size={14}/> Remove audio layer</button>
 </>;
}
