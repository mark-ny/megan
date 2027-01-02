'use client';
import {useEffect,useState} from 'react';
import {audioTrackDuration,type AudioTrack} from '@/lib/manual-editor/timeline';
import {audioVolumeAt,audioVolumeTick,AUDIO_VOLUME_TICKS,MAX_AUDIO_VOLUME_KEYS,type AudioVolumeKey} from '@/lib/manual-editor/audio-volume-keyframes';
import styles from './manual-editor.module.css';
type Props={track:AudioTrack;position:number;disabled:boolean;onUpsert:(key:AudioVolumeKey,previousAt?:number)=>boolean;onRemove:(at:number)=>void;onClear:()=>void;onSeek:(ms:number)=>void;onError:(e:unknown)=>void};
const text=(n:number)=>String(Number(n.toFixed(6)));
export default function AudioVolumeKeyframes({track,position,disabled,onUpsert,onRemove,onClear,onSeek,onError}:Props){
 const keys=track.volumeKeys??[],duration=audioTrackDuration(track),elapsed=position-track.startMs,inside=elapsed>=-.001&&elapsed<=duration+.001;
 const [selected,setSelected]=useState<number|null>(null),[time,setTime]=useState('0'),[gain,setGain]=useState('100');
 const current=keys.find(k=>k.at===selected);
 useEffect(()=>{if(current){setTime(text(current.at/AUDIO_VOLUME_TICKS*duration/1000));setGain(text(current.volume*100))}else if(selected!==null)setSelected(null)},[current?.at,current?.volume,duration,selected]);
 const select=(key:AudioVolumeKey)=>{setSelected(key.at);setTime(text(key.at/AUDIO_VOLUME_TICKS*duration/1000));setGain(text(key.volume*100));onSeek(track.startMs+key.at/AUDIO_VOLUME_TICKS*duration)};
 const add=()=>{try{const at=audioVolumeTick(elapsed,duration);if(onUpsert({at,volume:audioVolumeAt(track,elapsed)}))setSelected(at)}catch(e){onError(e)}};
 const apply=()=>{try{if(!current||!time.trim()||!gain.trim())throw Error('Choose a keyframe and enter a time and gain.');const ms=Number(time)*1000,volume=Number(gain)/100;if(!Number.isFinite(volume)||volume<0||volume>2)throw Error('Choose gain from 0–200%.');const original=current.at/AUDIO_VOLUME_TICKS*duration/1000;
 const at=time===text(original)?current.at:audioVolumeTick(ms,duration);
 if(onUpsert({at,volume},current.at))setSelected(at);}catch(e){onError(e)}};
 const playTick=inside?audioVolumeTick(elapsed,duration):null,atCapacity=keys.length>=MAX_AUDIO_VOLUME_KEYS&&!keys.some(k=>k.at===playTick);
 return <div className={styles.audioKeyframes} role="group" aria-label="Audio volume keyframes">
  <header><strong>Volume keyframes</strong><small>{keys.length}/{MAX_AUDIO_VOLUME_KEYS}</small></header>
  <small className={styles.micro}>Linear gain changes · 0–200% · fades multiply the curve. Keys retime with the audio layer; mute remains independent.</small>
  <div className={styles.audioKeyRail} aria-label="Audio volume keyframe timeline">
   {keys.map(key=><button type="button" key={key.at} className={styles.audioKeyMarker} style={{left:key.at/AUDIO_VOLUME_TICKS*100+'%'}} aria-label={'Volume key at '+text(key.at/AUDIO_VOLUME_TICKS*duration/1000)+' seconds'} aria-pressed={selected===key.at} disabled={disabled} onClick={()=>select(key)}>◆</button>)}
   {inside&&<i aria-hidden="true" style={{left:Math.max(0,Math.min(1,elapsed/duration))*100+'%'}}/>}
  </div>
  <small className={styles.micro}>{keys.length?inside?'Playhead gain '+Math.round(audioVolumeAt(track,elapsed)*100)+'% before fades.':'Move the playhead inside the audio layer.':'Static gain '+Math.round(track.volume*100)+'%; add a keyframe to animate gain.'}</small>
  <button type="button" disabled={disabled||!inside||atCapacity} onClick={add}>Add volume key at playhead</button>
  {current&&<>
   <div className={styles.trimFields}><label>Key time (s)<input aria-label="Audio volume key time seconds" type="number" min={0} max={duration/1000} step="any" disabled={disabled} value={time} onChange={e=>setTime(e.target.value)}/></label><label>Gain (%)<input aria-label="Audio volume key gain percent" type="number" min={0} max={200} step="any" disabled={disabled} value={gain} onChange={e=>setGain(e.target.value)}/></label></div>
   <button type="button" disabled={disabled} onClick={apply}>Apply volume key</button>
   <button type="button" disabled={disabled} onClick={()=>{onRemove(current.at);setSelected(null)}}>Remove volume key</button>
  </>}
  {!!keys.length&&<button type="button" disabled={disabled} onClick={()=>{onClear();setSelected(null)}}>Clear volume keys (restore static gain)</button>}
 </div>
}
