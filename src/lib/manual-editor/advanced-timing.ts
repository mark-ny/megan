/** Non-destructive native stepped rates and editable derived freeze clips. */
import {validateProject,locatePlayhead,clipDuration,projectDuration,newId,DEFAULT_CLIP_VISUAL,MAX_ASSETS,MAX_CLIPS,MAX_DURATION_MS,MIN_CLIP_MS,SPEEDS,videoOverlayDuration,audioTrackDuration,type Project,type Clip,type Speed,type AssetMetadata} from './timeline';
import {motionVisualAt,sliceMotionKeys} from './motion-keyframes';
import type {CreativeBloodKernel,CreativeEasing} from './creative-blood';
export const FREEZE_DURATIONS=[500,1000,2000,3000] as const;
export type FreezePlan={clipId:string;assetId:string;sourceMs:number;splitMs:number;durationMs:number};
export type RampDirection='rise'|'fall';
export function suggestedRamp(kernel:CreativeBloodKernel,easing:CreativeEasing,direction:RampDirection,count:3|4):Speed[]{
 if(![3,4].includes(count)||!['rise','fall'].includes(direction))throw Error('Unsupported ramp shape.');
 return Array.from({length:count},(_,i)=>{const t=i/(count-1),want=.5+1.5*kernel.ease(direction==='rise'?t:1-t,easing);return SPEEDS.reduce((a,b)=>Math.abs(b-want)<Math.abs(a-want)?b:a)});
}
function piece(c:Clip,start:number,end:number,speed:Speed,first:boolean,last:boolean):Clip{
 const base=c.visual??DEFAULT_CLIP_VISUAL,elapsed=(start-c.inMs)/c.speed,finish=(end-c.inMs)/c.speed,keys=sliceMotionKeys(c.motionKeys,base,elapsed,finish,clipDuration(c));
 const out:Clip={...c,id:first?c.id:newId(),inMs:start,outMs:end,speed};
 if(keys)out.motionKeys=keys;else delete out.motionKeys;
 if(c.templateStyle){
  // The original entrance/exit stays on original outer boundaries; trim
  // transition time to at most half each output duration. Interior cuts stay cuts.
  out.templateStyle={...c.templateStyle,transitionIn:first?c.templateStyle.transitionIn:'cut',transitionOut:last?c.templateStyle.transitionOut:'cut',transitionMs:Math.min(c.templateStyle.transitionMs,Math.floor(clipDuration(out)/2))};
 }
 return out;
}
function complete(p:Project,clips:Clip[],assets:readonly AssetMetadata[]):Project{
 const end=Math.floor(clips.reduce((a,c)=>a+clipDuration(c),0)+1e-8);
 if(p.overlays?.some(o=>o.endMs>end)||p.audioTracks?.some(t=>t.startMs+audioTrackDuration(t)>end)||p.videoOverlays?.some(t=>t.startMs+videoOverlayDuration(t)>end))throw Error('This ramp would shorten the base before an independent track ends. Move or trim that track first.');
 if(p.captions.some(c=>c.endMs>end))throw Error('This ramp would shorten the base before a caption ends. Move or trim it first.');
 return validateProject({...p,clips,localExportMode:'offline-timing'},assets);
}
export function applySteppedRamp(input:Project,id:string,steps:readonly Speed[],assets:readonly AssetMetadata[]):Project{
 const p=validateProject(input,assets),i=p.clips.findIndex(c=>c.id===id),c=p.clips[i];
 if(!c||![3,4].includes(steps.length)||steps.some(v=>!SPEEDS.includes(v)))throw Error('Select a video and three or four supported speed steps.');
 if(c.outMs-c.inMs<MIN_CLIP_MS*steps.length||p.clips.length+steps.length-1>MAX_CLIPS)throw Error('The selected clip or sequence cannot fit this ramp.');
 const spans=steps.map((rate,j)=>piece(c,Math.round(c.inMs+(c.outMs-c.inMs)*j/steps.length),Math.round(c.inMs+(c.outMs-c.inMs)*(j+1)/steps.length),rate,j===0,j===steps.length-1));
 return complete(p,[...p.clips.slice(0,i),...spans,...p.clips.slice(i+1)],assets);
}
export function planFreeze(input:Project,at:number,durationMs:number,assets:readonly AssetMetadata[]):FreezePlan{
 const p=validateProject(input,assets),total=projectDuration(p);
 if(!FREEZE_DURATIONS.some(v=>v===durationMs)||!Number.isFinite(at)||at<0||at>total||total+durationMs>MAX_DURATION_MS||assets.length>=MAX_ASSETS)throw Error('Freeze exceeds project duration/media limits.');
 const l=locatePlayhead(p,Math.min(at,Math.max(0,total-.001)));
 if(!l)throw Error('Choose a source frame at the playhead.');
 const c=l.clip;let splitMs=Math.round(l.sourceMs);if(splitMs-c.inMs<MIN_CLIP_MS)splitMs=c.inMs;else if(c.outMs-splitMs<MIN_CLIP_MS)splitMs=c.outMs;
 const parts=1+(splitMs>c.inMs?1:0)+(splitMs<c.outMs?1:0);
 if(p.clips.length+parts-1>MAX_CLIPS)throw Error('Freeze would exceed the clip count.');
 return {clipId:c.id,assetId:c.assetId,sourceMs:Math.min(c.outMs-1,Math.max(c.inMs,Math.round(l.sourceMs))),splitMs,durationMs};
}
export function insertFreeze(input:Project,plan:FreezePlan,derived:AssetMetadata,assets:readonly AssetMetadata[]){
 const p=validateProject(input,assets),i=p.clips.findIndex(c=>c.id===plan.clipId),c=p.clips[i];
 if(!c||c.assetId!==plan.assetId||plan.splitMs<c.inMs||plan.splitMs>c.outMs||!FREEZE_DURATIONS.some(v=>v===plan.durationMs)||derived.durationMs<plan.durationMs)throw Error('The source timeline changed during freeze preparation.');
 const freeze:Clip={id:newId(),assetId:derived.id,inMs:0,outMs:plan.durationMs,speed:1,volume:0,...(c.crop?{crop:c.crop}:{}),visual:motionVisualAt(c.visual??DEFAULT_CLIP_VISUAL,c.motionKeys,(plan.sourceMs-c.inMs)/c.speed,clipDuration(c))};
 const spans:Clip[]=[];if(plan.splitMs>c.inMs)spans.push(piece(c,c.inMs,plan.splitMs,c.speed,true,plan.splitMs===c.outMs));spans.push(freeze);
 if(plan.splitMs<c.outMs)spans.push(piece(c,plan.splitMs,c.outMs,c.speed,plan.splitMs===c.inMs,true));
 return {project:complete(p,[...p.clips.slice(0,i),...spans,...p.clips.slice(i+1)],assets),clipId:freeze.id,startMs:p.clips.slice(0,i).reduce((n,c)=>n+clipDuration(c),0)+(plan.splitMs-c.inMs)/c.speed};
}
