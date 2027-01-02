/** Direct V1 ripple trim. These mutations route through the same validated
 * trimClip as the inspector; source and timing recipe are never rewritten. */
import {validateProject,trimClip,clipDuration,projectDuration,audioTrackDuration,videoOverlayDuration,MAX_DURATION_MS,MIN_CLIP_MS,type Clip,type Project,type AssetMetadata} from './timeline';
export type PrimaryTrimEdge='start'|'end';
export type PrimaryTrimSnap={playheadMs:number;toleranceMs:number};
export type PrimaryTrimResult={project:Project;clip:Clip;clipStartMs:number;oldEndMs:number;newEndMs:number;deltaOutputMs:number;snapped:boolean;limited:boolean};
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const finite=(n:number)=>{if(!Number.isFinite(n))throw Error('Invalid primary trim position.');return n};
export function trimPrimaryClipEdge(project:Project,clipId:string,edge:PrimaryTrimEdge,deltaOutputMs:number,assets:readonly AssetMetadata[],snap?:PrimaryTrimSnap):PrimaryTrimResult{
 const p=validateProject(project,assets),index=p.clips.findIndex(c=>c.id===clipId),clip=p.clips[index];
 if(!clip)throw Error('The primary video clip is no longer on the timeline.');
 if(edge!=='start'&&edge!=='end')throw Error('Invalid primary trim edge.');
 finite(deltaOutputMs);
 const asset=assets.find(a=>a.id===clip.assetId)!;
 const clipStartMs=p.clips.slice(0,index).reduce((s,c)=>s+clipDuration(c),0),oldEndMs=clipStartMs+clipDuration(clip);
 const base=edge==='start'?clipStartMs:oldEndMs,otherDuration=projectDuration(p)-clipDuration(clip);
 const requiredEnd=Math.max(0,...(p.overlays??[]).map(o=>o.endMs),...(p.audioTracks??[]).map(a=>a.startMs+audioTrackDuration(a)),...(p.videoOverlays??[]).map(v=>v.startMs+videoOverlayDuration(v)));
 // Keep the existing independent layers in absolute output time, exactly as
 // the established ripple editor does. Captions retain legacy trim/clamp.
 const minSpan=Math.max(MIN_CLIP_MS,Math.ceil((requiredEnd-otherDuration)*clip.speed-1e-8));
 const maxSpan=Math.min(edge==='start'?clip.outMs:asset.durationMs-clip.inMs,Math.floor((MAX_DURATION_MS-otherDuration)*clip.speed+1e-8));
 if(maxSpan<minSpan)throw Error('No valid primary trim interval.');
 const low=edge==='start'?clip.outMs-maxSpan:clip.inMs+minSpan,high=edge==='start'?clip.outMs-minSpan:clip.inMs+maxSpan;
 const oldSource=edge==='start'?clip.inMs:clip.outMs;
 const sourceAt=(delta:number)=>Math.round(oldSource+delta*clip.speed);
 const raw=sourceAt(deltaOutputMs);
 let next=clamp(raw,low,high),snapped=false;
 if(snap){
  const tolerance=finite(snap.toleranceMs),playhead=finite(snap.playheadMs);
  if(tolerance<0||tolerance>200)throw Error('Primary trim snap tolerance outside supported bounds.');
  let cursor=0;const points=[0,playhead,...p.clips.map(c=>cursor+=clipDuration(c))],wanted=base+deltaOutputMs;
  const best=[...new Set(points)].filter(x=>Math.abs(x-wanted)<=tolerance).sort((a,b)=>Math.abs(a-wanted)-Math.abs(b-wanted)||a-b).find(x=>{const n=sourceAt(x-base);return n>=low&&n<=high});
  if(best!==undefined){next=sourceAt(best-base);snapped=true}
 }
 const result=trimClip(p,clip.id,edge==='start'?next:clip.inMs,edge==='end'?next:clip.outMs,assets),updated=result.clips[index];
 return {project:result,clip:updated,clipStartMs,oldEndMs,newEndMs:clipStartMs+clipDuration(updated),deltaOutputMs:(next-oldSource)/clip.speed,snapped,limited:raw!==clamp(raw,low,high)};
}
