/** Conservative local-only visual match to original two-source compositor recipes.
 * Stable endpoint samples are essential: moving/occluded sources are deliberately
 * not guessed. Confidence is model fit, not a calibrated probability. */
import {BOUNDARY_TRANSITION_KINDS,planBoundaryTransition,TRANSITION_TICKS,type BoundaryTransitionKind} from '../manual-editor/creative-transition';
import type {TransitionBloodKernel} from '../manual-editor/transition-blood';

export const REFERENCE_SAMPLE_WIDTH=48,REFERENCE_SAMPLE_HEIGHT=27;
const W=REFERENCE_SAMPLE_WIDTH,H=REFERENCE_SAMPLE_HEIGHT,N=W*H;
export type ReferencePixels={timeMs:number;pixels:Uint8ClampedArray};
export type InferredBoundary={startMs:number;endMs:number;kind:BoundaryTransitionKind;fit:'strong'|'tentative';errorPermille:number;separationPermille:number};
function distance(a:Uint8ClampedArray,b:Uint8ClampedArray){
 let error=0;for(let y=0;y<H;y+=2)for(let x=0;x<W;x+=2){const i=(y*W+x)*4;for(let c=0;c<3;c++)error+=Math.abs(a[i+c]-b[i+c])}
 return error/(24*14*3);
}
function match(a:Uint8ClampedArray,b:Uint8ClampedArray,frame:ReferencePixels,kind:BoundaryTransitionKind,p:number,kernel:TransitionBloodKernel){
 const plan=planBoundaryTransition(kind,'linear',p,kernel),q=TRANSITION_TICKS,alpha=plan.incomingAlpha/q,veil=plan.veilAlpha/q;
 let ax=Math.round(plan.outgoingX/q*W),bx=Math.round(plan.incomingX/q*W),left=Math.round(plan.clipLeft/q*W),width=Math.round(plan.clipWidth/q*W);
 if(kind==='push-left'||kind==='push-right'){const shift=Math.round(Math.abs(plan.outgoingX)/q*W);ax=kind==='push-left'?-shift:shift;bx=kind==='push-left'?W-shift:shift-W}
 if(kind==='wipe-right')left=W-width;
 let error=0;for(let y=0;y<H;y+=2)for(let x=0;x<W;x+=2){
  const ai=(y*W+x-ax)*4,bi=(y*W+x-bx)*4,i=(y*W+x)*4;
  const drawA=plan.drawOutgoing&&x-ax>=0&&x-ax<W,drawB=plan.drawIncoming&&x>=left&&x<left+width&&x-bx>=0&&x-bx<W;
  for(let c=0;c<3;c++){let v=drawA?a[ai+c]:0;if(drawB)v=v*(1-alpha)+b[bi+c]*alpha;if(veil)v=v*(1-veil)+(kind==='dip-white'?255:0)*veil;error+=Math.abs(v-frame.pixels[i+c])}
 }
 return error/(24*14*3);
}
export function inferReferenceBoundaries(frames:readonly ReferencePixels[],kernel:TransitionBloodKernel):InferredBoundary[]{
 if(frames.length>480||frames.some((f,i)=>!Number.isSafeInteger(f.timeMs)||f.timeMs<0||f.timeMs>60000||!(f.pixels instanceof Uint8ClampedArray)||f.pixels.length!==N*4||i>0&&f.timeMs<=frames[i-1].timeMs))throw Error('Invalid local transition samples.');
 const stable=frames.map((f,i)=>i?distance(frames[i-1].pixels,f.pixels):Infinity);
 const candidates:InferredBoundary[]=[];
 for(let i=1;i<frames.length-3;i++){
  if(stable[i]>3)continue; // endpoint must have another matching sample
  for(let j=i+3;j<frames.length-1;j++){
   const duration=frames[j].timeMs-frames[i].timeMs;if(duration>1000)break;
   if(duration<300||stable[j+1]>3)continue;
   const a=frames[i].pixels,b=frames[j].pixels,contrast=distance(a,b);if(contrast<35)continue;
   // Every interior frame must significantly differ from both stable endpoint
   // images. Reject hard cuts, frozen frames, holds and single-frame flashes.
   if(frames.slice(i+1,j).some(f=>Math.min(distance(a,f.pixels),distance(b,f.pixels))<5))continue;
   const errors=BOUNDARY_TRANSITION_KINDS.map(kind=>{
    let sum=0,max=0;for(let k=i+1;k<j;k++){const err=match(a,b,frames[k],kind,(frames[k].timeMs-frames[i].timeMs)/duration,kernel);sum+=err;max=Math.max(max,err)}
    return {kind,error:sum/(j-i-1),max};
   }).sort((a,b)=>a.error-b.error);
   const best=errors[0],margin=errors[1].error-best.error;
   if(best.error>Math.min(10,contrast*.16)||best.max>16||margin<Math.max(5,contrast*.08))continue;
   candidates.push({startMs:frames[i].timeMs,endMs:frames[j].timeMs,kind:best.kind,fit:best.error<=4&&margin>=10?'strong':'tentative',errorPermille:Math.round(best.error/255*1000),separationPermille:Math.round(margin/255*1000)});
  }
 }
 // Keep only the best-fitting, non-overlapping interval. No ambiguous double
 // guesses from adjacent sample windows. Stable endpoint and minimum 3 steps
 // keep the scan bounded on the reference extractor's 125ms grid.
 const selected:InferredBoundary[]=[];
 candidates.sort((a,b)=>a.errorPermille-b.errorPermille||b.separationPermille-a.separationPermille||a.startMs-b.startMs);
 for(const c of candidates){if(selected.length===23)break;if(!selected.some(s=>c.startMs<s.endMs&&c.endMs>s.startMs))selected.push(c)}
 return selected.sort((a,b)=>a.startMs-b.startMs);
}
