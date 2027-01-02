'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {LocalAsset} from '@/lib/manual-editor/media';
import {extractThumbnails,analyzeAudioWaveform,clipPeakEnvelope,type Thumbnail,type AudioAnalysis} from '@/lib/manual-editor/media-analysis';

export type MediaAnalysisEntry={
 thumbnails?:Thumbnail[];thumbnailError?:string;audio?:AudioAnalysis;
};
type Cached=MediaAnalysisEntry&{blob:Blob;scope:string|null};
/** Call once per editor, never once per timeline clip. Enable only in idle
 * manual mode. Cached images/peaks are tiny, never stored beyond this session.
 * Prefer explicit waveform analysis on modest devices; abort on teardown,
 * preview playback/export or tab switch (native audio decode settles first). */
export function useLocalMediaAnalysis(assets:readonly LocalAsset[],options:{
 enabled:boolean;includeAudio?:boolean;scope:string|null;
}):{entries:ReadonlyMap<string,MediaAnalysisEntry>;analyzing:boolean}{
 const cache=useRef(new Map<string,Cached>()),generation=useRef(0);
 const [revision,setRevision]=useState(0),[analyzing,setAnalyzing]=useState(false);
 const {enabled,includeAudio=false,scope}=options;
 useEffect(()=>{
  const runId=++generation.current,controller=new AbortController(),signal=controller.signal;
  // A restored or removed file must never reuse analysis from another Blob.
  const byId=new Map(assets.map(a=>[a.meta.id,a.blob]));
  let changed=false;
  for(const [k,v] of cache.current)if(v.scope!==scope||byId.get(k)!==v.blob){cache.current.delete(k);changed=true}
  if(changed)setRevision(n=>n+1);
  const current=()=>generation.current===runId&&!signal.aborted;
  if(!enabled||!assets.length){setAnalyzing(false);return()=>controller.abort()}
  const needs=assets.filter(asset=>{const prior=cache.current.get(asset.meta.id);return !prior||(!prior.thumbnails&&!prior.thumbnailError)||(includeAudio&&!prior.audio)});
  if(!needs.length){setAnalyzing(false);return()=>controller.abort()}
  // Debounce in case the user quickly scrubs, starts preview or hits export.
  const timer=setTimeout(()=>{
   if(!current())return;setAnalyzing(true);
   void (async()=>{
    for(const asset of needs){
     if(!current())break;
     const id=asset.meta.id;
     const old=cache.current.get(id);
     const entry:Cached=old&&old.blob===asset.blob&&old.scope===scope?{...old}:{blob:asset.blob,scope};
     const publish=()=>{if(current()){cache.current.set(id,{...entry});setRevision(n=>n+1)}};
     if(!entry.thumbnails&&!entry.thumbnailError){
      try{entry.thumbnails=await extractThumbnails(asset,{count:5,signal})}
      catch(e){if(!current())break;entry.thumbnailError=e instanceof Error?e.message:'Thumbnail analysis unavailable.'}
      publish();
     }
     if(!current())break;
     if(includeAudio&&!entry.audio){
      try{entry.audio=await analyzeAudioWaveform(asset,{bins:240,signal})}
      catch(e){if(!current())break;entry.audio={status:'unavailable',reason:e instanceof Error?e.message:'Waveform analysis unavailable.'}}
      publish();
     }
    }
   })().finally(()=>{if(current())setAnalyzing(false)});
  },250);
  return()=>{clearTimeout(timer);controller.abort()};
 },[assets,enabled,includeAudio,scope]);
 const entries=useMemo(()=>{
  const out=new Map<string,MediaAnalysisEntry>();
  for(const asset of assets){const item=cache.current.get(asset.meta.id);if(item?.blob===asset.blob&&item.scope===scope){const {blob:_,scope:__,...analysis}=item;out.set(asset.meta.id,analysis)}}
  return out;
 },[assets,scope,revision]);
 return {entries,analyzing:enabled&&analyzing};
}

function nearestThumbnails(thumbs:readonly Thumbnail[],from:number,to:number){
 const inside=thumbs.filter(t=>t.timeMs>=from&&t.timeMs<to);
 if(inside.length||!thumbs.length)return inside;
 // Short trims may lie between sampled positions; do not imply the chosen
 // image is precisely the trim boundary.
 const mid=(from+to)/2;
 return [thumbs.reduce((best,t)=>Math.abs(t.timeMs-mid)<Math.abs(best.timeMs-mid)?t:best)];
}
/** Fits inside a clip's existing visual strip; parent still provides all
 * keyboard, drag, selection and timing controls. No independent interaction. */
export function TimelineMediaStrip({entry,inMs,outMs,showTransients=false}:{
 entry:MediaAnalysisEntry|undefined;inMs:number;outMs:number;showTransients?:boolean;
}){
 if(!entry||!Number.isFinite(inMs)||!Number.isFinite(outMs)||outMs<=inMs)return null;
 const thumbs=nearestThumbnails(entry.thumbnails??[],inMs,outMs),audio=entry.audio;
 const peaks=audio?.status==='ready'?clipPeakEnvelope(audio,inMs,outMs):[];
 if(!thumbs.length&&!peaks.length)return null;
 return <span aria-hidden="true" title="Sampled source previews and audio peak estimates" style={{display:'flex',flexDirection:'column',width:'100%',maxHeight:42,minHeight:15,overflow:'hidden',flexShrink:0,gap:2,pointerEvents:'none'}}>
  {thumbs.length>0&&<span style={{display:'flex',height:peaks.length?24:32,overflow:'hidden',gap:1,background:'#101014'}}>{thumbs.map(t=><img key={t.timeMs} src={t.dataUrl} alt="" draggable={false} style={{flex:'1 1 0',minWidth:0,width:0,height:'100%',objectFit:'cover',display:'block'}}/>)}</span>}
  {peaks.length>0&&<svg viewBox="0 0 240 16" preserveAspectRatio="none" style={{height:15,width:'100%',display:'block',background:'#18131e'}} aria-hidden="true">
   <path d={peaks.map((p,i)=>{const x=(i+.5)*240/peaks.length,amp=Math.max(.12,7.6*p);return 'M'+x.toFixed(2)+' '+(8-amp).toFixed(2)+'V'+(8+amp).toFixed(2)}).join(' ')} fill="none" stroke="#c4a1d9" strokeWidth={Math.max(.8,160/peaks.length)}/>
   {showTransients&&audio?.status==='ready'&&audio.transientCandidatesMs.filter(t=>t>=inMs&&t<outMs).map(t=><line key={t} x1={(t-inMs)/(outMs-inMs)*240} x2={(t-inMs)/(outMs-inMs)*240} y1="0" y2="16" stroke="#f2c879" strokeWidth="1"/>)}
  </svg>}
 </span>;
}

/** A user-triggered request captures the current local Blob identities. Newly
 * imported/restored assets are not silently analyzed. Pausing preserves small
 * completed entries but aborts any current browser seek/decode result. */
export function useManualTimelineAnalysis(assets:readonly LocalAsset[],options:{
 scope:string|null;active:boolean;blocked:boolean;playing:boolean;
}){
 const {scope,active,blocked,playing}=options;
 const [request,setRequest]=useState<{scope:string|null;targets:Map<string,Blob>;paused:boolean}|null>(null);
 useEffect(()=>{
  // Release references immediately after a source leaves the media bin or
  // the active identity changes; no old file is retained by a request.
  setRequest(old=>{
   if(!old||old.scope!==scope)return null;
   const targets=new Map([...old.targets].filter(([id,blob])=>assets.some(a=>a.meta.id===id&&a.blob===blob)));
   return targets.size===old.targets.size?old:{...old,targets};
  });
 },[assets,scope]);
 const selected=useMemo(()=>request?.scope===scope?assets.filter(a=>request.targets.get(a.meta.id)===a.blob):[],[request,scope,assets]);
 const idle=active&&!blocked&&!playing,enabled=idle&&request?.scope===scope&&!request.paused;
 const local=useLocalMediaAnalysis(selected,{enabled,includeAudio:true,scope});
 const complete=selected.filter(a=>{const e=local.entries.get(a.meta.id);return Boolean((e?.thumbnails||e?.thumbnailError)&&e?.audio)}).length;
 const unavailable=selected.filter(a=>{const e=local.entries.get(a.meta.id);return Boolean(e?.thumbnailError||e?.audio?.status==='unavailable')}).length;
 const limitations=selected.flatMap(a=>{
  const e=local.entries.get(a.meta.id);
  return [e?.thumbnailError,e?.audio?.status==='unavailable'?e.audio.reason:undefined].filter((v):v is string=>Boolean(v)).map(reason=>a.meta.name+': '+reason);
 });
 const pending=complete<selected.length;
 return {
  entries:local.entries,analyzing:local.analyzing,complete,limitations,total:selected.length,unavailable,pending,hasMedia:assets.length>0,canRequest:assets.length>selected.length||Boolean(request?.paused&&pending),
  paused:Boolean(request?.paused),idle,requested:selected.length>0,
  request:()=>setRequest({scope,targets:new Map(assets.map(a=>[a.meta.id,a.blob])),paused:false}),
  cancel:()=>setRequest(r=>r?.scope===scope?{...r,paused:true}:null),
 };
}
export function TimelineAnalysisControl({analysis,disabled=false}:{
 analysis:ReturnType<typeof useManualTimelineAnalysis>;disabled?:boolean;
}){
 const status=analysis.requested?analysis.pending
  ?analysis.paused?'Analysis paused.':!analysis.idle?'Analysis paused during editing.':analysis.analyzing?'Analyzing locally…':'Preparing local analysis…'
  :analysis.unavailable?analysis.complete+' analyzed · '+analysis.unavailable+' limited by format/size.':analysis.complete+' analyzed locally.'
  :'Optional local thumbnails and audio peaks.';
 return <span style={{display:'inline-flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
  {analysis.pending&&!analysis.paused?
   <button type="button" onClick={analysis.cancel} title="Pause pending local media analysis">Pause analysis</button>:
   <button type="button" disabled={disabled||!analysis.hasMedia||!analysis.canRequest} onClick={analysis.request} title="Analyze current local sources without uploading them">{analysis.paused&&analysis.pending?'Resume analysis':analysis.canRequest||!analysis.hasMedia?'Analyze media':'Media analyzed'}</button>}
  <small aria-live="polite" aria-atomic="true" title={analysis.limitations.length?analysis.limitations.join('\n'):'Audio peaks and transient candidates are estimates, not automatic beat detection. No media is uploaded.'}>{status}</small>
 </span>;
}
