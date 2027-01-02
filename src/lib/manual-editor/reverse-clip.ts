/** Real source reversal derives a silent native video; existing positive-rate
 * timeline operations remain exact. The user explicitly mutes before reversal. */
import {validateProject,validateAssets,assetKind,MAX_ASSETS,MAX_TOTAL_BYTES,MIN_CLIP_MS,clipDuration,type Project,type AssetMetadata,type Speed} from './timeline';
import {planFrames,type VideoFramePlan} from './offline/plan';
export const MAX_REVERSE_SOURCE_MS=12000;
export const MAX_REVERSE_LONG_EDGE=720;
export type ReversePlan={clipId:string;assetId:string;inMs:number;outMs:number;speed:Speed;spanMs:number};
export function planReverse(input:Project,clipId:string,assets:readonly AssetMetadata[]):ReversePlan{
 const p=validateProject(input,assets),c=p.clips.find(c=>c.id===clipId);
 if(!c)throw Error('Select the base video clip to reverse.');
 if(c.volume!==0)throw Error('Mute the original source first. Reverse creates silent video; source audio is not reversed.');
 if(c.outMs-c.inMs>MAX_REVERSE_SOURCE_MS)throw Error('Reverse supports up to 12 seconds of source trim. Trim or split the clip first.');
 if(assets.length>=MAX_ASSETS||assets.reduce((n,a)=>n+a.size,0)>MAX_TOTAL_BYTES-65536)throw Error('Free a local media slot and storage space for the reversed derivative.');
 return {clipId:c.id,assetId:c.assetId,inMs:c.inMs,outMs:c.outMs,speed:c.speed,spanMs:c.outMs-c.inMs};
}
/** Every authored output timestamp is increasing; the source seek time is
 * decreasing. Sample at frame centers and clamp the last partial frame to
 * the trim. This avoids sampling immediately beyond an original cut. */
export function reverseFramePlan(plan:ReversePlan):VideoFramePlan[]{
 if(!Number.isSafeInteger(plan.inMs)||!Number.isSafeInteger(plan.outMs)||plan.inMs<0||plan.spanMs!==plan.outMs-plan.inMs||plan.spanMs<MIN_CLIP_MS||plan.spanMs>MAX_REVERSE_SOURCE_MS||!plan.assetId)throw Error('Invalid reverse source trim.');
 return planFrames([{assetId:plan.assetId,inMs:0,outMs:plan.spanMs,speed:1,volume:0}]).map(f=>({...f,sourceMs:Math.max(plan.inMs,Math.min(plan.outMs-1e-6,plan.outMs-f.timestampUs/1000-f.durationUs/2000))}));
}
export function reverseDimensions(width:number,height:number){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>4096||height>4096)throw Error('Unsupported native source dimensions.');
 const scale=Math.min(1,MAX_REVERSE_LONG_EDGE/Math.max(width,height));
 return {width:Math.max(2,Math.min(MAX_REVERSE_LONG_EDGE,2*Math.round(width*scale/2))),height:Math.max(2,Math.min(MAX_REVERSE_LONG_EDGE,2*Math.round(height*scale/2)))};
}
export function applyReverse(input:Project,plan:ReversePlan,derived:AssetMetadata,assets:readonly AssetMetadata[]):Project{
 const validated=validateAssets(assets),p=validateProject(input,validated),c=p.clips.find(c=>c.id===plan.clipId),source=validated.find(a=>a.id===plan.assetId);
 if(!source||!c||c.assetId!==plan.assetId||c.inMs!==plan.inMs||c.outMs!==plan.outMs||c.speed!==plan.speed||c.volume!==0||plan.spanMs!==c.outMs-c.inMs)throw Error('Source clip changed during reverse preparation.');
 const known=validated.find(a=>a.id===derived.id),dim=reverseDimensions(source.width,source.height);
 if(!known||JSON.stringify(known)!==JSON.stringify(derived)||derived.id===source.id||assetKind(known)!=='video'||known.mime!=='video/webm'||known.durationMs<plan.spanMs||known.durationMs>plan.spanMs+2||known.width!==dim.width||known.height!==dim.height)throw Error('Verified reversed derivative does not match the selected trim.');
 const next={...c,assetId:derived.id,inMs:0,outMs:plan.spanMs,volume:0};
 if(clipDuration(c)!==clipDuration(next))throw Error('Reverse must preserve the authored clip duration.');
 return validateProject({...p,clips:p.clips.map(a=>a.id===c.id?next:a),localExportMode:'offline-timing'},validated);
}
