'use client';
import {useState} from 'react';
import {BookmarkPlus,Trash2} from 'lucide-react';
import type {TimelineMarker} from '@/lib/manual-editor/timeline';
import {MAX_TIMELINE_MARKERS} from '@/lib/manual-editor/timeline';
import styles from './manual-editor.module.css';

export const markerTime=(atUs:number)=>(atUs/1e6).toFixed(3)+'s';
const markerName=(m:TimelineMarker)=>m.label??'Marker';
const reachable=(m:TimelineMarker,duration:number)=>duration>0&&m.atUs<=Math.round(duration*1000);

export function MarkerLane({markers,duration,disabled,onSeek}:{markers:TimelineMarker[];duration:number;disabled:boolean;onSeek:(ms:number)=>void}){
 const groups=new Map<number,TimelineMarker>();
 for(const m of markers){if(reachable(m,duration)&&!groups.has(m.atUs))groups.set(m.atUs,m)}
 if(!groups.size)return null;
 return <div className={styles.markerLane} aria-label="Timeline marker lane"><span className={styles.trackLabel}>M</span>{[...groups.values()].map(m=><button type="button" key={m.id} aria-label={`Seek marker ${markerName(m)} at ${markerTime(m.atUs)}`} title={`${markerName(m)} · ${markerTime(m.atUs)}`} style={{left:Math.min(100,m.atUs/(duration*1000)*100)+'%'}} disabled={disabled} onClick={()=>onSeek(m.atUs/1000)}><span aria-hidden="true">◆</span></button>)}</div>
}
export function MarkerList({markers,duration,disabled,onAdd,onSeek,onRemove}:{markers:TimelineMarker[];duration:number;disabled:boolean;onAdd:(label:string)=>boolean;onSeek:(ms:number)=>void;onRemove:(id:string)=>void}){
 const [label,setLabel]=useState('');
 const add=()=>{if(onAdd(label))setLabel('')};
 return <section className={styles.markerList} aria-label="Timeline markers"><div className={styles.markerControls}><label>Marker label (optional)<input aria-label="Marker label" maxLength={80} value={label} disabled={disabled||!duration} onChange={e=>setLabel(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();add()}}}/></label><button type="button" disabled={disabled||!duration||markers.length>=MAX_TIMELINE_MARKERS} onClick={add}><BookmarkPlus size={15}/> Add marker at playhead</button><small>{markers.length}/{MAX_TIMELINE_MARKERS}</small></div><small>Local output-time notes, never exported as pixels. Markers stay at their original timeline time after edits; those beyond the end remain saved.</small>{markers.length>0&&<ul>{markers.map(m=><li key={m.id}><button type="button" disabled={disabled||!reachable(m,duration)} aria-label={`Jump to ${markerName(m)} at ${markerTime(m.atUs)}`} onClick={()=>onSeek(m.atUs/1000)}><span>{markerName(m)}</span><small>{markerTime(m.atUs)}{!reachable(m,duration)?' · beyond current end':''}</small></button><button type="button" aria-label={`Delete marker ${markerName(m)} at ${markerTime(m.atUs)}`} disabled={disabled} onClick={()=>onRemove(m.id)}><Trash2 size={15}/></button></li>)}</ul>}</section>
}
