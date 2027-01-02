/** Non-destructive single-CC lane editing, independent of media decode. */
import {clipDuration,projectDuration,validateProject,upsertCaption,newId,MAX_CAPTIONS,MIN_CLIP_MS,type Project,type Caption,type AssetMetadata} from './timeline';
type Range={min:number;max:number};
export type CaptionEdge='start'|'end';
export type CaptionEdit={project:Project;caption:Caption;snapped:boolean};
export type CaptionSnapOptions={playheadMs:number;toleranceMs:number};
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const ms=(v:number)=>{if(!Number.isFinite(v))throw Error('Invalid caption position.');return Math.round(v)};
function context(project:Project,id:string,assets:readonly AssetMetadata[]){
 const p=validateProject(project,assets),caption=p.captions.find(c=>c.id===id);
 if(!caption)throw Error('Caption is no longer on the timeline.');
 return {p,caption,others:p.captions.filter(c=>c.id!==id),limit:Math.floor(projectDuration(p)+1e-8)};
}
function gaps(cues:ReadonlyArray<Caption>,limit:number,length:number):Range[]{
 const windows:Range[]=[];let start=0;
 for(const cue of cues){if(cue.startMs-start>=length)windows.push({min:start,max:cue.startMs-length});start=Math.max(start,cue.endMs)}
 if(limit-start>=length)windows.push({min:start,max:limit-length});
 return windows;
}
function markers(p:Project,others:readonly Caption[],snap:CaptionSnapOptions|undefined){
 if(!snap)return [];
 const point=ms(snap.playheadMs),tol=ms(snap.toleranceMs);
 if(tol<0||tol>200)throw Error('Caption snap tolerance outside supported bounds.');
 const values=[0,Math.floor(projectDuration(p)+1e-8),point];let cursor=0;
 for(const clip of p.clips){cursor+=clipDuration(clip);values.push(ms(cursor))}
 for(const cue of others)values.push(cue.startMs,cue.endMs);
 return [...new Set(values)].sort((a,b)=>a-b);
}
function nearest(wanted:number,ranges:readonly Range[],targets:readonly number[],tolerance:number){
 if(!ranges.length)throw Error('No free caption interval.');
 const fits=(n:number)=>ranges.some(r=>n>=r.min&&n<=r.max);
 let v=ranges.map(r=>clamp(wanted,r.min,r.max)).sort((a,b)=>Math.abs(a-wanted)-Math.abs(b-wanted)||a-b)[0];
 const near=targets.filter(n=>fits(n)&&Math.abs(n-wanted)<=tolerance).sort((a,b)=>Math.abs(a-wanted)-Math.abs(b-wanted)||a-b);
 // Only snap to a valid boundary, never across a cue or beyond the base.
 if(near.length&&Math.abs(near[0]-wanted)<=Math.abs(v-wanted)+tolerance)return {value:near[0],snapped:true};
 return {value:v,snapped:false};
}
export function moveCaption(project:Project,id:string,wantedStartMs:number,assets:readonly AssetMetadata[],snap?:CaptionSnapOptions):CaptionEdit{
 const {p,caption,others,limit}=context(project,id,assets),length=caption.endMs-caption.startMs,wanted=ms(wantedStartMs);
 const points=markers(p,others,snap),target=nearest(wanted,gaps(others,limit,length),points.flatMap(n=>[n,n-length]),snap?ms(snap.toleranceMs):0);
 const next={...caption,startMs:target.value,endMs:target.value+length};
 return {project:upsertCaption(p,next,assets),caption:next,snapped:target.snapped};
}
export function trimCaptionEdge(project:Project,id:string,edge:CaptionEdge,wantedMs:number,assets:readonly AssetMetadata[],snap?:CaptionSnapOptions):CaptionEdit{
 const {p,caption,others,limit}=context(project,id,assets),wanted=ms(wantedMs);
 if(edge!=='start'&&edge!=='end')throw Error('Invalid caption trim edge.');
 const previous=others.filter(c=>c.endMs<=caption.startMs).at(-1)?.endMs??0;
 const following=others.find(c=>c.startMs>=caption.endMs)?.startMs??limit;
 const range=edge==='start'?{min:previous,max:caption.endMs-MIN_CLIP_MS}:{min:caption.startMs+MIN_CLIP_MS,max:following};
 const t=nearest(wanted,[range],markers(p,others,snap),snap?ms(snap.toleranceMs):0);
 const next={...caption,[edge==='start'?'startMs':'endMs']:t.value};
 return {project:upsertCaption(p,next,assets),caption:next,snapped:t.snapped};
}
export function duplicateCaption(project:Project,id:string,assets:readonly AssetMetadata[]):{project:Project;caption:Caption}{
 const {p,caption,limit}=context(project,id,assets),length=caption.endMs-caption.startMs;
 if(p.captions.length>=MAX_CAPTIONS)throw Error('A project supports up to 20 captions.');
 const after=gaps(p.captions,limit,length).find(r=>r.max>=caption.endMs);
 if(!after)throw Error('No following gap fits a duplicate. Shorten a caption or move it to free space.');
 const startMs=Math.max(after.min,caption.endMs),next={...caption,id:newId(),startMs,endMs:startMs+length,...(caption.style?{style:{...caption.style}}:{})};
 return {project:upsertCaption(p,next,assets),caption:next};
}
