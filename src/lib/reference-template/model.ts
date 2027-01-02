import {BOUNDARY_TRANSITION_KINDS,validateBoundaryTransitionRecipe,type BoundaryTransitionRecipe,type BoundaryTransitionKind} from '../manual-editor/creative-transition';
import type {InferredBoundary} from './boundary-inference';
import {createProject,newId,validateAssets,validateProject,sanitizeName,type AssetMetadata,type Aspect,type Project,type Speed,type TemplateStyle,validateTemplateStyle,assetKind} from '../manual-editor/timeline';
export const TEMPLATE_MAX_SHOTS=24,TEMPLATE_MAX_DURATION=60000,TEMPLATE_MAX_SAMPLES=480,TEMPLATE_MAX_BYTES=32000;
export type FrameStatistics={timeMs:number;change:number;returnChange:number};
export type EffectStatistics=FrameStatistics&{luma:number;dark:number;bright:number;centroidX:number;spread:number;energy:number;horizontalChange:number};
export type ReferenceStyle=TemplateStyle;
export type BoundarySuggestion=InferredBoundary&{selected:boolean;durationMs:number;effect:BoundaryTransitionKind};
export type ReferenceShot={
 id:string; referenceStartMs:number; referenceEndMs:number;durationMs:number;
 boundaryStrength:number|null; motionChange:number;style?:ReferenceStyle;boundarySuggestion?:BoundarySuggestion;
};
export type ReferenceTemplate={
 schema:'megan-reference-template-v1'; engine:'blood-0.0.30'; title:string;aspect:Aspect;
 observed:{durationMs:number;width:number;height:number;samplePeriodMs:number;sampleCount:number};
 shots:ReferenceShot[];
};
export type ShotBinding={slotId:string;assetId:string;inMs:number;speed:Speed};
function record(value:unknown,keys:string[],optional:string[]=[]):Record<string,unknown>{
 if(value===null||typeof value!=='object'||Array.isArray(value))throw Error('Invalid reference template object.');
 const obj=value as Record<string,unknown>;
 if(Object.keys(obj).some(k=>!keys.includes(k)&&!optional.includes(k))||keys.some(k=>!Object.hasOwn(obj,k)))throw Error('Unexpected or missing template fields.');
 return obj;
}
function int(v:unknown,min:number,max:number):number{
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)throw Error('Template timing or metadata is outside its supported bounds.');
 return v;
}
function aspect(v:unknown):Aspect{
 if(v!=='9:16'&&v!=='16:9'&&v!=='1:1')throw Error('Unsupported template aspect.');
 return v;
}
export function chooseAspect(w:number,h:number):Aspect{
 if(w/h>1.2)return '16:9';
 if(w/h<.82)return '9:16';
 return '1:1';
}
/** Strict portable recipe: no file names, media bytes, URLs, executable actions, audio or text reproduction. */
export function validateReferenceTemplate(value:unknown):ReferenceTemplate{
 const obj=record(value,['schema','engine','title','aspect','observed','shots']);
 if(obj.schema!=='megan-reference-template-v1'||obj.engine!=='blood-0.0.30')throw Error('Unsupported reference template version or engine.');
 const o=record(obj.observed,['durationMs','width','height','samplePeriodMs','sampleCount']);
 const observed={
  durationMs:int(o.durationMs,250,TEMPLATE_MAX_DURATION),width:int(o.width,1,4096),height:int(o.height,1,4096),
  samplePeriodMs:int(o.samplePeriodMs,125,500),sampleCount:int(o.sampleCount,2,TEMPLATE_MAX_SAMPLES)
 };
 if(!Array.isArray(obj.shots)||!obj.shots.length||obj.shots.length>TEMPLATE_MAX_SHOTS)throw Error('A template supports 1–24 shots.');
 let nextReference=0,total=0;
 const shots:ReferenceShot[]=obj.shots.map((raw,index)=>{
  const r=record(raw,['id','referenceStartMs','referenceEndMs','durationMs','boundaryStrength','motionChange'],['style','boundarySuggestion']);
  const id='shot-'+String(index+1).padStart(2,'0');
  if(r.id!==id)throw Error('Invalid placeholder identifier or shot order.');
  const referenceStartMs=int(r.referenceStartMs,0,observed.durationMs),referenceEndMs=int(r.referenceEndMs,0,observed.durationMs);
  if(referenceStartMs!==nextReference||referenceEndMs-referenceStartMs<100)throw Error('Reference intervals must be contiguous and valid.');
  nextReference=referenceEndMs;
  const durationMs=int(r.durationMs,100,TEMPLATE_MAX_DURATION);
  total+=durationMs;
  if(total>TEMPLATE_MAX_DURATION)throw Error('Template cannot exceed 60 seconds.');
  const boundaryStrength=index===0&&r.boundaryStrength===null?null:int(r.boundaryStrength,1,1000);
  if(index===0&&boundaryStrength!==null)throw Error('First shot cannot claim a preceding cut.');
  const style=Object.hasOwn(r,'style')?validateTemplateStyle(r.style):undefined;
  // Keep portable recipes editable: shortening the target slot caps the
  // effective edge duration at application time, without rewriting its intent.
  let boundarySuggestion:BoundarySuggestion|undefined;
  if(Object.hasOwn(r,'boundarySuggestion')){
   const b=record(r.boundarySuggestion,['startMs','endMs','kind','fit','errorPermille','separationPermille','selected','durationMs','effect']);
   const startMs=int(b.startMs,0,observed.durationMs-1),endMs=int(b.endMs,startMs+300,Math.min(startMs+1000,observed.durationMs));
   if(index===0||referenceStartMs<startMs||referenceStartMs>endMs||!BOUNDARY_TRANSITION_KINDS.includes(b.kind as BoundaryTransitionKind)||!BOUNDARY_TRANSITION_KINDS.includes(b.effect as BoundaryTransitionKind)||(b.fit!=='strong'&&b.fit!=='tentative')||typeof b.selected!=='boolean')throw Error('Invalid inferred boundary suggestion.');
   boundarySuggestion={startMs,endMs,kind:b.kind as BoundaryTransitionKind,fit:b.fit,errorPermille:int(b.errorPermille,0,40),separationPermille:int(b.separationPermille,1,1000),selected:b.selected,durationMs:int(b.durationMs,100,1000),effect:b.effect as BoundaryTransitionKind};
  }
  return {id,referenceStartMs,referenceEndMs,durationMs,boundaryStrength,motionChange:int(r.motionChange,0,1000),...(style?{style}:{}),...(boundarySuggestion?{boundarySuggestion}:{})};
 });
 if(shots.filter(s=>s.style?.transitionIn==='flash-white').length>1)throw Error('A template supports at most one white flash.');
 if(nextReference!==observed.durationMs)throw Error('Reference intervals do not cover the sampled reference.');
 return {schema:'megan-reference-template-v1',engine:'blood-0.0.30',title:sanitizeName(obj.title,'Reference edit template'),aspect:aspect(obj.aspect),observed,shots};
}
export function parseReferenceTemplate(text:string):ReferenceTemplate{
 if(typeof text!=='string'||text.length>TEMPLATE_MAX_BYTES)throw Error('Template JSON exceeds 32 KB.');
 let value:unknown;try{value=JSON.parse(text)}catch{throw Error('Invalid reference template JSON.')}
 return validateReferenceTemplate(value);
}
export function templateDuration(t:ReferenceTemplate){return t.shots.reduce((n,s)=>n+s.durationMs,0)}
/** Make editable cut pacing from actual Blood boundary estimates, and retain observed sample metadata. */
export function buildReferenceTemplate(
 frames:readonly FrameStatistics[],boundaryScores:readonly number[],
 observed:ReferenceTemplate['observed'],title='Reference edit template',styles?:readonly (ReferenceStyle|undefined)[],suggestions?:ReadonlyMap<number,InferredBoundary>,
):ReferenceTemplate{
 if(frames.length!==observed.sampleCount||frames.length!==boundaryScores.length||frames.length<2||frames.length>TEMPLATE_MAX_SAMPLES)throw Error('Blood returned an invalid boundary count.');
 let prior=-1;
 for(let i=0;i<frames.length;i++){
  const f=frames[i],score=boundaryScores[i];int(f.timeMs,0,observed.durationMs-1);int(f.change,0,1000);int(f.returnChange,0,1000);int(score,0,1000);
  if(f.timeMs<=prior||i===0&&(f.timeMs!==0||score!==0))throw Error('Invalid sampled frame order.');
  prior=f.timeMs;
 }
 const cutIndexes=[0,...boundaryScores.map((v,i)=>v>0?i:0).filter(Boolean)];
 if(styles&&styles.length!==cutIndexes.length)throw Error('Blood returned an invalid style count.');
 if(cutIndexes.length>TEMPLATE_MAX_SHOTS)throw Error('The Blood core exceeded the template shot limit.');
 let start=0;
 const shots=cutIndexes.map((frameIndex,index)=>{
  const next=cutIndexes[index+1];
  const end=next===undefined?observed.durationMs:Math.round((frames[next-1].timeMs+frames[next].timeMs)/2);
  const region=frames.slice(frameIndex+1,next??frames.length);const motionChange=region.length?Math.round(region.reduce((n,f)=>n+f.change,0)/region.length):0;
  const suggestion=suggestions?.get(frameIndex);
  const s:ReferenceShot={id:'shot-'+String(index+1).padStart(2,'0'),referenceStartMs:start,referenceEndMs:end,durationMs:end-start,boundaryStrength:index===0?null:boundaryScores[frameIndex],motionChange,...(styles?.[index]?{style:styles[index]}:{}),...(suggestion?{boundarySuggestion:{...suggestion,selected:false,durationMs:suggestion.endMs-suggestion.startMs,effect:suggestion.kind}}:{})};
  start=end;return s;
 });
 return validateReferenceTemplate({schema:'megan-reference-template-v1',engine:'blood-0.0.30',title,aspect:chooseAspect(observed.width,observed.height),observed,shots});
}
/** Apply placeholders to the user's local sources; no media imported or substituted silently. */
export function applyReferenceTemplate(value:ReferenceTemplate,media:readonly AssetMetadata[],bindings:readonly ShotBinding[]):Project{
 const template=validateReferenceTemplate(value),assets=validateAssets(media);
 if(!Array.isArray(bindings)||bindings.length!==template.shots.length)throw Error('Select replacement footage for each shot.');
 const indexed=new Map(assets.map(a=>[a.id,a]));
 const clips=template.shots.map((shot,i)=>{
  const b=record(bindings[i],['slotId','assetId','inMs','speed']);
  if(b.slotId!==shot.id||typeof b.assetId!=='string')throw Error('Missing or mismatched shot binding.');
  const a=indexed.get(b.assetId);if(!a||assetKind(a)!=='video')throw Error('Select local replacement footage for '+shot.id+'.');
  if(b.speed!==.5&&b.speed!==1&&b.speed!==1.5&&b.speed!==2)throw Error('Unsupported playback speed.');
  const speed=b.speed,inMs=int(b.inMs,0,a.durationMs),outMs=inMs+shot.durationMs*speed;
  if(!Number.isSafeInteger(outMs)||outMs-inMs<100||outMs>a.durationMs)throw Error(shot.id+' needs enough replacement source footage for its selected duration and speed.');
  // Local chosen replacement audio is muted by default, user can independently raise volume.
  return {id:newId(),assetId:a.id,inMs,outMs,speed,volume:0,...(shot.style?{templateStyle:{...shot.style,transitionMs:Math.min(shot.style.transitionMs,Math.floor(shot.durationMs/2))}}:{})};
 });
 return validateProject({...createProject(template.title,template.aspect),clips},assets);
}

/** Map only explicitly selected suggestions to the actual muted base clips.
 * Keep duration/effect editing separate from immutable measured fit evidence.
 * A selected overlap supersedes the conflicting single-source entry/exit
 * veils; never silently export the ordinary base in lieu of the overlap. */
export function prepareTemplateBoundaries(value:ReferenceTemplate,base:Project):{project:Project;recipe:BoundaryTransitionRecipe}{
 const template=validateReferenceTemplate(value);
 if(template.shots.length!==base.clips.length)throw Error('Template slot identity changed.');
 const rows=template.shots.flatMap((s,i)=>s.boundarySuggestion?.selected?[{outgoingId:base.clips[i-1].id,incomingId:base.clips[i].id,kind:s.boundarySuggestion.effect,durationMs:s.boundarySuggestion.durationMs,easing:'linear' as const}]:[]);
 const recipe=validateBoundaryTransitionRecipe({version:1,transitions:rows},base);
 const incoming=new Set(rows.map(t=>t.incomingId)),outgoing=new Set(rows.map(t=>t.outgoingId));
 const project={...base,clips:base.clips.map(c=>c.templateStyle?{...c,templateStyle:{...c.templateStyle,...(incoming.has(c.id)?{transitionIn:'cut' as const}:{}),...(outgoing.has(c.id)?{transitionOut:'cut' as const}:{})}}:c)};
 return {recipe,project};
}
