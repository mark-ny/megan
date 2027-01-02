/** Normalized output-time transform keys. Pure deterministic evaluation; no
 * media, URLs, executable data or async dependency in saved projects. */
import type {ClipVisual} from './timeline';
export const MOTION_TICKS=1_000_000;
export const MAX_LAYER_MOTION_KEYS=12,MAX_PROJECT_MOTION_KEYS=96;
export const MOTION_EASINGS=['linear','ease-in','ease-out','ease-in-out'] as const;
export type MotionEasing=typeof MOTION_EASINGS[number];
export type MotionTransform=Pick<ClipVisual,'x'|'y'|'scale'|'rotation'|'opacity'>;
/** Ease domain is only used after splitting a partially eased segment; the
 * effective curve is normalized over this subinterval to preserve its shape. */
export type MotionKeyframe=MotionTransform&{at:number;easing:MotionEasing;easeFrom?:number;easeTo?:number};
export const MOTION_FIELDS=['x','y','scale','rotation','opacity'] as const;
const clamp=(v:number,min=0,max=1)=>Math.max(min,Math.min(max,v));
export function motionTransform(visual:ClipVisual):MotionTransform{return {x:visual.x,y:visual.y,scale:visual.scale,rotation:visual.rotation,opacity:visual.opacity}}
export function motionTick(elapsed:number,duration:number){
 if(!Number.isFinite(elapsed)||!Number.isFinite(duration)||duration<=0)throw Error('Keyframe time needs a valid layer duration.');
 return Math.round(clamp(elapsed/duration)*MOTION_TICKS)
}
export function motionTime(at:number,duration:number){return at/MOTION_TICKS*duration}
export function easeMotionTS(progress:number,easing:MotionEasing):number{
 // Exact fixed-point fallback for the compiled Blood cubic kernel.
 const p=BigInt(Math.round(clamp(progress)*MOTION_TICKS)),q=1_000_000n-p;
 const cube=(x:bigint,f:bigint)=>Number((f*x*x*x+500_000_000_000n)/1_000_000_000_000n);
 switch(easing){
  case 'ease-in':return cube(p,1n)/MOTION_TICKS;
  case 'ease-out':return (MOTION_TICKS-cube(q,1n))/MOTION_TICKS;
  case 'ease-in-out':return (p<500_000n?cube(p,4n):MOTION_TICKS-cube(q,4n))/MOTION_TICKS;
  default:return Number(p)/MOTION_TICKS;
 }
}
type Ease=(progress:number,kind:MotionEasing)=>number;
let verifiedBloodEase:Ease|undefined;
/** Install only a parity-checked deterministic Blood runtime. The state is a
 * stateless curve function, not project/media/user data. TS fallback always
 * remains available and has the same bounded semantics. */
export function installMotionBloodEase(ease:Ease):void{
 for(const kind of MOTION_EASINGS)for(let i=0;i<=257;i++){
  const t=i/257,result=ease(t,kind);
  if(!Number.isFinite(result)||result!==easeMotionTS(t,kind))throw Error('Blood motion curve parity failed.');
 }
 verifiedBloodEase=ease;
}
export function motionBloodReady(){return !!verifiedBloodEase}
export function easeMotion(t:number,kind:MotionEasing){
 const bounded=clamp(t);
 if(verifiedBloodEase){try{const value=verifiedBloodEase(bounded,kind);if(Number.isFinite(value)&&value>=-1e-8&&value<=1+1e-8)return clamp(value)}catch{/* Verified TS fallback. */}}
 return easeMotionTS(bounded,kind);
}
function domainEase(t:number,left:MotionKeyframe){
 const from=left.easeFrom??0,to=left.easeTo??1;
 if(from===0&&to===1)return easeMotion(t,left.easing);
 const a=easeMotion(from,left.easing),b=easeMotion(to,left.easing),delta=b-a;
 return delta>1e-12?clamp((easeMotion(from+(to-from)*t,left.easing)-a)/delta):t;
}
export function motionTransformAt(keys:readonly MotionKeyframe[]|undefined,base:ClipVisual,elapsed:number,duration:number):MotionTransform{
 if(!keys?.length||!Number.isFinite(elapsed)||!Number.isFinite(duration)||duration<=0)return motionTransform(base);
 // Do not round the sampled time: renderer uses its exact output frame clock.
 const at=clamp(elapsed/duration)*MOTION_TICKS;
 if(at<=keys[0].at)return motionTransform({...base,...keys[0]});
 const last=keys[keys.length-1];if(at>=last.at)return motionTransform({...base,...last});
 let i=1;while(i<keys.length-1&&at>keys[i].at)i++;
 const a=keys[i-1],b=keys[i];
 const progress=domainEase((at-a.at)/(b.at-a.at),a);
 const out={} as MotionTransform;
 for(const field of MOTION_FIELDS)out[field]=a[field]+(b[field]-a[field])*progress;
 return out;
}
export function motionVisualAt(base:ClipVisual,keys:readonly MotionKeyframe[]|undefined,elapsed:number,duration:number):ClipVisual{
 return {...base,...motionTransformAt(keys,base,elapsed,duration)}
}
export function validateMotionKeys(input:unknown,minScale:number,maxScale:number):MotionKeyframe[]{
 if(!Array.isArray(input)||input.length>MAX_LAYER_MOTION_KEYS)throw Error('A layer supports up to 12 motion keyframes.');
 let last=-1;
 const bounded=(value:unknown,min:number,max:number)=>{if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error('Motion keyframe value outside supported bounds.');return value};
 return input.map(item=>{
  if(!item||typeof item!=='object'||Array.isArray(item))throw Error('Invalid motion keyframe.');
  const v=item as Record<string,unknown>,required=['at','easing',...MOTION_FIELDS],optional=['easeFrom','easeTo'];
  if(Object.keys(v).some(k=>!required.includes(k)&&!optional.includes(k))||required.some(k=>!Object.hasOwn(v,k)))throw Error('Invalid motion keyframe fields.');
  const at=bounded(v.at,0,MOTION_TICKS);
  if(!Number.isSafeInteger(at)||at<=last)throw Error('Motion keyframe times must be unique and ordered.');last=at;
  if(!MOTION_EASINGS.includes(v.easing as MotionEasing))throw Error('Unsupported keyframe easing.');
  const from=Object.hasOwn(v,'easeFrom')?bounded(v.easeFrom,0,1):undefined,to=Object.hasOwn(v,'easeTo')?bounded(v.easeTo,0,1):undefined;
  if((from===undefined)!==(to===undefined)||from!==undefined&&to!==undefined&&from>=to)throw Error('Invalid motion easing subinterval.');
  return {at,x:bounded(v.x,-1,1),y:bounded(v.y,-1,1),scale:bounded(v.scale,minScale,maxScale),rotation:bounded(v.rotation,-180,180),opacity:bounded(v.opacity,0,1),easing:v.easing as MotionEasing,...(from!==undefined&&to!==undefined?{easeFrom:from,easeTo:to}:{})}
 })
}
function rebase(key:MotionKeyframe,start:number,end:number):MotionKeyframe{return {...key,at:Math.round((key.at-start)/(end-start)*MOTION_TICKS)}}
const domain=(key:MotionKeyframe,from:number,to:number)=>{if(!(to>from)){const {easeFrom:_,easeTo:__,...rest}=key;return {...rest,easing:'linear' as const}}return {...key,easeFrom:from,easeTo:to}};
/** Split a layer-relative animation without restarting a whole easing curve.
 * Timing trims/speed changes naturally scale normalized key positions. Split
 * preserves the exact retained subcurves (within tick quantization). */
export function splitMotionKeys(keys:readonly MotionKeyframe[]|undefined,base:ClipVisual,splitElapsed:number,duration:number):[MotionKeyframe[]|undefined,MotionKeyframe[]|undefined]{
 if(!keys?.length)return [undefined,undefined];
 const split=motionTick(splitElapsed,duration);if(split<=0||split>=MOTION_TICKS)throw Error('Split lies outside motion keyframe range.');
 const first=keys[0],last=keys[keys.length-1],constant=(v:MotionKeyframe)=>[{at:0,...motionTransform({...base,...v}),easing:'linear' as const}];
 if(split<first.at)return [constant(first),keys.map(k=>rebase(k,split,MOTION_TICKS))];
 if(split>last.at)return [keys.map(k=>rebase(k,0,split)),constant(last)];
 const exact=keys.find(k=>k.at===split);
 if(exact)return [keys.filter(k=>k.at<=split).map(k=>rebase(k,0,split)),keys.filter(k=>k.at>=split).map(k=>rebase(k,split,MOTION_TICKS))];
 const nextIndex=keys.findIndex(k=>k.at>split),a=keys[nextIndex-1],b=keys[nextIndex],ts=(split-a.at)/(b.at-a.at);
 const from=a.easeFrom??0,to=a.easeTo??1,mid=from+(to-from)*ts;
 const pose=motionTransformAt(keys,base,split,MOTION_TICKS);
 const boundary:MotionKeyframe={...pose,at:split,easing:a.easing};
 const left=keys.slice(0,nextIndex).map((k,i)=>i===nextIndex-1?domain(k,from,mid):k);left.push({...boundary,easing:'linear'});
 const right=[domain(boundary,mid,to),...keys.slice(nextIndex)];
 return [left.map(k=>rebase(k,0,split)),right.map(k=>rebase(k,split,MOTION_TICKS))];
}
/** Use for speed-ramp/ripple pieces derived from a source interval. Preserve
 * the original animated subcurve, then normalized ticks retime with the new
 * piece's own output duration. */
export function sliceMotionKeys(keys:readonly MotionKeyframe[]|undefined,base:ClipVisual,start:number,end:number,duration:number):MotionKeyframe[]|undefined{
 if(!keys?.length)return undefined;
 if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(duration)||start<0||end<=start||end>duration+.001)throw Error('Invalid motion slice interval.');
 let remaining=[...keys.map(k=>({...k}))],remainingDuration=duration;
 if(start>0){const [,right]=splitMotionKeys(remaining,base,start,duration);remaining=right??[];remainingDuration-=start}
 if(end<duration){const [left]=splitMotionKeys(remaining,base,end-start,remainingDuration);remaining=left??[]}
 return remaining.length?remaining:undefined;
}
