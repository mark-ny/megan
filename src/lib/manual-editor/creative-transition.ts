/** Isolated two-source overlap planner. Existing sequential timeline and
 * native export path remain unchanged until explicitly integrated. */
import {clipDuration,MAX_CLIPS,MAX_DURATION_MS,type Project,type Clip} from './timeline';
import type {CreativeEasing} from './creative-blood';
import type {TransitionBloodKernel} from './transition-blood';
export const TRANSITION_TICKS=1_000_000;
export const BOUNDARY_TRANSITION_KINDS=['crossfade','dip-black','dip-white','wipe-left','wipe-right','push-left','push-right'] as const;
export const BOUNDARY_EASINGS=['linear','ease-in','ease-out','ease-in-out'] as const;
export type BoundaryTransitionKind=typeof BOUNDARY_TRANSITION_KINDS[number];
export type BoundaryTransition={outgoingId:string;incomingId:string;kind:BoundaryTransitionKind;durationMs:number;easing:CreativeEasing};
export type BoundaryTransitionRecipe={version:1;transitions:BoundaryTransition[]};
const N=TRANSITION_TICKS;
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
export const MAX_TRANSITION_RECIPE_BYTES=16384;
function exact(v:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))throw Error('Invalid transition recipe fields.');
 return v as Record<string,unknown>;
}
function choice<T extends string>(values:readonly T[],v:unknown){const i=values.indexOf(v as T);if(i<0)throw Error('Unknown original transition option.');return i}
export function validateBoundaryTransitionRecipe(input:unknown,project:Project):BoundaryTransitionRecipe{
 const raw=exact(input,['version','transitions']);
 if(raw.version!==1||!Array.isArray(raw.transitions)||raw.transitions.length>MAX_CLIPS-1||project.clips.length>MAX_CLIPS)throw Error('Invalid transition recipe version or count.');
 let previous=-1;
 const transitions=raw.transitions.map(item=>{
  const r=exact(item,['outgoingId','incomingId','kind','durationMs','easing']);
  if(!id(r.outgoingId)||!id(r.incomingId))throw Error('Invalid clip identity.');
  const i=project.clips.findIndex(c=>c.id===r.outgoingId);
  if(i<0||i<=previous||project.clips[i+1]?.id!==r.incomingId)throw Error('Transitions must bind ordered distinct adjacent cuts.');
  previous=i;
  if(!int(r.durationMs,100,Math.min(1000,Math.floor(Math.min(clipDuration(project.clips[i]),clipDuration(project.clips[i+1]))/2))))throw Error('Transition must be 100–1000 ms and at most half either adjacent clip.');
  choice(BOUNDARY_TRANSITION_KINDS,r.kind);choice(BOUNDARY_EASINGS,r.easing);
  return {outgoingId:r.outgoingId,incomingId:r.incomingId,kind:r.kind as BoundaryTransitionKind,durationMs:r.durationMs,easing:r.easing as CreativeEasing};
 });
 return {version:1,transitions};
}
function textLimit(text:unknown):asserts text is string{
 if(typeof text!=='string'||text.length>MAX_TRANSITION_RECIPE_BYTES||new TextEncoder().encode(text).length>MAX_TRANSITION_RECIPE_BYTES)throw Error('Transition recipe exceeds its byte limit.');
}
export function parseBoundaryTransitionRecipe(text:string,project:Project){textLimit(text);let data:unknown;try{data=JSON.parse(text)}catch{throw Error('Invalid recipe JSON.')}return validateBoundaryTransitionRecipe(data,project)}
export function serializeBoundaryTransitionRecipe(recipe:BoundaryTransitionRecipe,project:Project){const text=JSON.stringify(validateBoundaryTransitionRecipe(recipe,project));textLimit(text);return text}
export type BoundaryClipSpan={clip:Clip;index:number;startMs:number;endMs:number};
export type BoundarySpan={transition:BoundaryTransition;outgoing:BoundaryClipSpan;incoming:BoundaryClipSpan;startMs:number;endMs:number};
export type BoundaryTimeline={durationMs:number;clips:BoundaryClipSpan[];boundaries:BoundarySpan[]};
export function buildBoundaryTimeline(project:Project,input:BoundaryTransitionRecipe):BoundaryTimeline{
 const recipe=validateBoundaryTransitionRecipe(input,project);
 if(project.captions.length||project.overlays?.length||project.audioTracks?.length||project.videoOverlays?.length||project.clips.some(c=>c.volume!==0))throw Error('Overlap planning requires a muted, layer-free base timeline.');
 if(!project.clips.length)throw Error('A validated base timeline is required.');
 let cursor=0;const clips:BoundaryClipSpan[]=[],boundaries:BoundarySpan[]=[];
 for(let index=0;index<project.clips.length;index++){
  const clip=project.clips[index],duration=clipDuration(clip),prior=clips[index-1],transition=prior&&recipe.transitions.find(t=>t.outgoingId===prior.clip.id);
  if(!Number.isFinite(duration)||duration<100||duration>MAX_DURATION_MS)throw Error('Invalid source clip duration.');
  if(transition)cursor-=transition.durationMs;
  const span={clip,index,startMs:cursor,endMs:cursor+duration};clips.push(span);
  if(transition)boundaries.push({transition,outgoing:prior,incoming:span,startMs:cursor,endMs:prior.endMs});
  cursor=span.endMs;
 }
 if(cursor<=0||cursor>MAX_DURATION_MS)throw Error('Overlap exceeds its duration limit.');
 return {durationMs:cursor,clips,boundaries};
}
export type BoundaryTimelineFrame={primary:BoundaryClipSpan;localMs:number;secondary?:BoundaryClipSpan;secondaryLocalMs?:number;transition?:BoundaryTransition;progress?:number};
export function locateBoundaryFrame(timeline:BoundaryTimeline,ms:number):BoundaryTimelineFrame{
 if(!Number.isFinite(ms)||ms<0||ms>=timeline.durationMs)throw Error('Time outside overlap timeline.');
 const b=timeline.boundaries.find(r=>ms>=r.startMs&&ms<r.endMs);
 if(b)return {primary:b.outgoing,localMs:ms-b.outgoing.startMs,secondary:b.incoming,secondaryLocalMs:ms-b.incoming.startMs,transition:b.transition,progress:(ms-b.startMs)/(b.endMs-b.startMs)};
 const primary=timeline.clips.find(r=>ms>=r.startMs&&ms<r.endMs);if(!primary)throw Error('No verified source at time.');return {primary,localMs:ms-primary.startMs};
}
export type BoundaryTransitionPlan={kind:BoundaryTransitionKind;engine:'blood'|'local-math';outgoingX:number;incomingX:number;incomingAlpha:number;drawOutgoing:boolean;drawIncoming:boolean;clipLeft:number;clipWidth:number;veilAlpha:number};
function fallback(t:number,kind:number,curve:number):number[]{
 const p0=BigInt(t),q0=1000000n-p0,cube=(x:bigint,f:bigint)=>Number((f*x*x*x+500000000000n)/1000000000000n);
 const p=curve===0?t:curve===1?cube(p0,1n):curve===2?N-cube(q0,1n):p0<500000n?cube(p0,4n):N-cube(q0,4n),q=N-p;
 switch(kind){
  case 0:return [N,N,p,1,1,0,N,0];
  case 1:case 2:return [N,N,N,p<N/2?1:0,p<N/2?0:1,0,N,2*Math.min(p,q)];
  case 3:return [N,N,N,1,1,0,p,0];
  case 4:return [N,N,N,1,1,q,p,0];
  case 5:return [q,N+q,N,1,1,0,N,0];
  case 6:return [N+p,p,N,1,1,0,N,0];
  default:throw Error('Unknown transition.');
 }
}
export function planBoundaryTransition(kind:BoundaryTransitionKind,easing:CreativeEasing,progress:number,kernel?:TransitionBloodKernel):BoundaryTransitionPlan{
 if(!Number.isFinite(progress)||progress<0||progress>1)throw Error('Transition progress must be between 0 and 1.');
 const k=choice(BOUNDARY_TRANSITION_KINDS,kind),c=choice(BOUNDARY_EASINGS,easing),p=Math.round(progress*N);
 const v=kernel?Array.from({length:8},(_,i)=>kernel.value(p,k,c,i)):fallback(p,k,c);
 if(v.some((n,i)=>!int(n,0,i<2?2*N:i===3||i===4?1:N))||v[5]+v[6]>N)throw Error('Invalid transition planner result.');
 return {kind,engine:kernel?'blood':'local-math',outgoingX:v[0]-N,incomingX:v[1]-N,incomingAlpha:v[2],drawOutgoing:!!v[3],drawIncoming:!!v[4],clipLeft:v[5],clipWidth:v[6],veilAlpha:v[7]};
}
export type BoundaryFrameSurface=HTMLCanvasElement|OffscreenCanvas|ImageBitmap;
/** Opaque source surfaces at identical native output dimensions. The caller
 * precomposes source transforms/clip effects. No new allocation, no aliases. */
export function compositeBoundaryTransition(ctx:CanvasRenderingContext2D,outgoing:BoundaryFrameSurface,incoming:BoundaryFrameSurface,plan:BoundaryTransitionPlan){
 const {width:w,height:h}=ctx.canvas;
 if(!int(w,1,1920)||!int(h,1,1920)||w*h>2073600||outgoing===ctx.canvas||incoming===ctx.canvas||outgoing===incoming||outgoing.width!==w||outgoing.height!==h||incoming.width!==w||incoming.height!==h)throw Error('Transition needs distinct complete bounded frame surfaces.');
 choice(BOUNDARY_TRANSITION_KINDS,plan.kind);
 if(!int(plan.outgoingX,-N,N)||!int(plan.incomingX,-N,N)||!int(plan.incomingAlpha,0,N)||!int(plan.clipLeft,0,N)||!int(plan.clipWidth,0,N)||plan.clipLeft+plan.clipWidth>N||!int(plan.veilAlpha,0,N)||typeof plan.drawOutgoing!=='boolean'||typeof plan.drawIncoming!=='boolean')throw Error('Invalid transition compositor plan.');
 let ax=Math.round(plan.outgoingX/N*w),bx=Math.round(plan.incomingX/N*w),left=Math.round(plan.clipLeft/N*w),width=Math.round(plan.clipWidth/N*w);
 if(plan.kind==='push-left'||plan.kind==='push-right'){const shift=Math.round(Math.abs(plan.outgoingX)/N*w);ax=plan.kind==='push-left'?-shift:shift;bx=plan.kind==='push-left'?w-shift:shift-w}
 if(plan.kind==='wipe-right')left=w-width;
 ctx.save();try{
  ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';if('filter' in ctx)ctx.filter='none';
  ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
  if(plan.drawOutgoing)ctx.drawImage(outgoing,ax,0,w,h);
  if(plan.drawIncoming&&plan.incomingAlpha>0&&width>0){ctx.save();try{
   if(left!==0||width!==w){ctx.beginPath();ctx.rect(left,0,width,h);ctx.clip()}
   ctx.globalAlpha=plan.incomingAlpha/N;ctx.drawImage(incoming,bx,0,w,h);
  }finally{ctx.restore()}}
  if(plan.veilAlpha){ctx.globalAlpha=plan.veilAlpha/N;ctx.fillStyle=plan.kind==='dip-white'?'#fff':'#000';ctx.fillRect(0,0,w,h)}
 }finally{ctx.restore()}
}
