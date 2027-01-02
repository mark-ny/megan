'use client';
import {ImageIcon,Music2} from 'lucide-react';
import {audioTrackDuration,type Project,type AssetMetadata} from '@/lib/manual-editor/timeline';
import type {TrackSelection} from './ManualTrackInspector';
import styles from './manual-editor.module.css';
const sec=(v:number)=>(v/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
export default function ManualTrackRows({project,assets,duration,selected,disabled,onSelect}:{project:Project;assets:readonly AssetMetadata[];duration:number;selected:TrackSelection|null;disabled:boolean;onSelect:(selection:TrackSelection,startMs:number)=>void}){
 const overlays=project.overlays??[],audio=project.audioTracks??[],safeDuration=Math.max(1,duration);
 return <div className={styles.extraTracks} role="group" aria-label="Independent image and audio tracks">
  {overlays.length?overlays.map((c,i)=>{const name=assets.find(a=>a.id===c.assetId)?.name??'Image';return <div className={styles.extraTrack+' '+styles.overlayTrack} key={c.id}><span className={styles.trackLabel}>I{i+1}</span><button className={styles.extraBlock} aria-label={'Select overlay '+(i+1)+' '+name} aria-pressed={selected?.kind==='image'&&selected.id===c.id} disabled={disabled} style={{left:c.startMs/safeDuration*100+'%',width:(c.endMs-c.startMs)/safeDuration*100+'%'}} onClick={()=>onSelect({kind:'image',id:c.id},c.startMs)} title={name+' · '+sec(c.startMs)+'–'+sec(c.endMs)+'s'}><ImageIcon size={13}/><span>{name}</span></button></div>}):<div className={styles.extraTrack+' '+styles.overlayTrack}><span className={styles.trackLabel}>I</span><small>Import an image, then place it at the playhead.</small></div>}
  {audio.length?audio.map((c,i)=>{const name=assets.find(a=>a.id===c.assetId)?.name??'Audio',len=audioTrackDuration(c);return <div className={styles.extraTrack+' '+styles.audioTrack} key={c.id}><span className={styles.trackLabel}>A{i+1}</span><button className={styles.extraBlock} aria-label={'Select audio '+(i+1)+' '+name} aria-pressed={selected?.kind==='audio'&&selected.id===c.id} disabled={disabled} style={{left:c.startMs/safeDuration*100+'%',width:len/safeDuration*100+'%'}} onClick={()=>onSelect({kind:'audio',id:c.id},c.startMs)} title={name+' · '+sec(c.startMs)+'–'+sec(c.startMs+len)+'s · '+Math.round(c.volume*100)+'% volume'}><Music2 size={13}/><span>{name}</span></button></div>}):<div className={styles.extraTrack+' '+styles.audioTrack}><span className={styles.trackLabel}>A</span><small>Import a sound effect or audio to mix with video.</small></div>}
 </div>;
}
