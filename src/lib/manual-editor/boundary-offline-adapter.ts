import {buildBoundaryTimeline,locateBoundaryFrame,planBoundaryTransition,compositeBoundaryTransition,type BoundaryFrameSurface,type BoundaryTransition} from './creative-transition';
import {validateBoundaryEditDocument,type BoundaryEditDocument,type BoundarySourceRef,type VerifiedSourceDigests} from './boundary-edit-document';
import type {AssetMetadata,Clip} from './timeline';
import type {TransitionBloodKernel} from './transition-blood';

export type BoundarySourceFrameRequest={clip:Clip;clipIndex:number;assetId:string;sourceMs:number;localMs:number;timestampUs:number;source:BoundarySourceRef};
export type BoundaryFramePlan={index:number;timestampUs:number;durationUs:number;clipIndex:number;assetId:string;sourceMs:number;primary:BoundarySourceFrameRequest;secondary?:BoundarySourceFrameRequest;transition?:BoundaryTransition;progress?:number};
export type BoundaryOfflinePlan={document:BoundaryEditDocument;durationUs:number;frames:BoundaryFramePlan[]};
function frameRequest(clip:Clip,index:number,localMs:number,timestampUs:number,sources:Map<string,BoundarySourceRef>):BoundarySourceFrameRequest{
 const source=sources.get(clip.assetId),sourceMs=clip.inMs+localMs*clip.speed;
 if(!source||!Number.isFinite(sourceMs)||sourceMs<clip.inMs||sourceMs>=clip.outMs)throw Error('Transition frame exceeds verified source trim.');
 return {clip,clipIndex:index,assetId:clip.assetId,sourceMs,localMs,timestampUs,source};
}
/** Exact 24 fps authored preview/export timestamps; overlap reduces total.
 * No audio/layers are silently lost: document validation rejects them. */
export function planBoundaryOfflineFrames(input:BoundaryEditDocument,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests):BoundaryOfflinePlan{
 const document=validateBoundaryEditDocument(input,assets,hashes);if(!document.recipe.transitions.length)throw Error('Apply at least one transition first.');
 const timeline=buildBoundaryTimeline(document.base,document.recipe),durationUs=Math.round(timeline.durationMs*1000),byId=new Map(document.sources.map(s=>[s.assetId,s])),frames:BoundaryFramePlan[]=[];
 if(durationUs<=0||durationUs>60_000_000)throw Error('Transition duration outside bound.');
 for(let i=0;i<1440;i++){
  const timestampUs=Math.round(i*1_000_000/24);if(timestampUs>=durationUs)break;
  const durationUsFrame=Math.min(durationUs,Math.round((i+1)*1_000_000/24))-timestampUs;
  const f=locateBoundaryFrame(timeline,timestampUs/1000),primary=frameRequest(f.primary.clip,f.primary.index,f.localMs,timestampUs,byId),secondary=f.secondary?frameRequest(f.secondary.clip,f.secondary.index,f.secondaryLocalMs!,timestampUs,byId):undefined;
  frames.push({index:i,timestampUs,durationUs:durationUsFrame,clipIndex:primary.clipIndex,assetId:primary.assetId,sourceMs:primary.sourceMs,primary,...(secondary?{secondary,transition:f.transition,progress:f.progress}:{})});
 }
 if(!frames.length||frames.at(-1)!.timestampUs+frames.at(-1)!.durationUs!==durationUs)throw Error('Transition frame clock incomplete.');
 return {document,durationUs,frames};
}
export function boundaryFrameAt(plan:BoundaryOfflinePlan,us:number){
 if(!Number.isFinite(us)||us<0||us>plan.durationUs)throw Error('Time outside transition output.');
 let lo=0,hi=plan.frames.length-1;while(lo<hi){const mid=Math.ceil((hi+lo)/2);if(plan.frames[mid].timestampUs<=us)lo=mid;else hi=mid-1}return plan.frames[lo];
}
export type CompleteBoundarySurface={surface:BoundaryFrameSurface;assetId:string;clipId:string;sha256:string;seekTimeMs:number;complete:true};
export type BoundaryFrameProvider={decode:(request:BoundarySourceFrameRequest,slot:'primary'|'secondary',signal:AbortSignal)=>Promise<CompleteBoundarySurface>};
function verified(v:CompleteBoundarySurface,r:BoundarySourceFrameRequest,target:HTMLCanvasElement){
 if(!v||v.complete!==true||v.assetId!==r.assetId||v.clipId!==r.clip.id||v.sha256!==r.source.sha256||!Number.isFinite(v.seekTimeMs)||Math.abs(v.seekTimeMs-r.sourceMs)>80||v.seekTimeMs<r.clip.inMs||v.seekTimeMs>=r.clip.outMs||!v.surface||v.surface===target||v.surface.width!==target.width||v.surface.height!==target.height)throw Error('Native source is incomplete, changed, or outside scheduled seek.');
 return v.surface;
}
/** Await/validate all required source surfaces before changing target. No
 * stale frame fallback, no ordinary sequential export. */
export async function renderBoundaryOfflineFrame(ctx:CanvasRenderingContext2D,frame:BoundaryFramePlan,provider:BoundaryFrameProvider,signal:AbortSignal,kernel?:TransitionBloodKernel){
 signal.throwIfAborted();const {width:w,height:h}=ctx.canvas;
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<=0||h<=0||w>1920||h>1920||w*h>2073600)throw Error('Transition output bound exceeded.');
 const first=verified(await provider.decode(frame.primary,'primary',signal),frame.primary,ctx.canvas);signal.throwIfAborted();
 if(frame.secondary){
  if(!frame.transition||frame.progress===undefined)throw Error('Missing boundary metadata.');
  const second=verified(await provider.decode(frame.secondary,'secondary',signal),frame.secondary,ctx.canvas);signal.throwIfAborted();
  if(first===second)throw Error('Adjacent sources require distinct frame surfaces.');
  const plan=planBoundaryTransition(frame.transition.kind,frame.transition.easing,frame.progress,kernel);compositeBoundaryTransition(ctx,first,second,plan);return plan.engine;
 }
 if(frame.transition||frame.progress!==undefined)throw Error('Missing secondary source.');
 ctx.save();try{ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';if('filter' in ctx)ctx.filter='none';ctx.drawImage(first,0,0,w,h)}finally{ctx.restore()}
 return 'single-source' as const;
}
