import type {Limits,Quality} from './edit-capabilities';
export type Aspect='9:16'|'16:9'|'1:1';
export type Speed=0.5|0.75|1|1.25|1.5|2;
export type Grade='neutral'|'warm'|'cool'|'contrast'|'mono';
export type Segment={startMs:number,endMs:number,speed:Speed,grade:Grade,transition:'cut'|'fade',speedRamp?:Speed[]};
export type Caption={startMs:number,endMs:number,text:string,style:'clean'|'kinetic'};
type CommonPlan={sourceId:string,aspect:Aspect,segments:Segment[],rationale:string};
export type EditPlan=CommonPlan&({version:1;captions?:never}|{version:2;captions:Caption[]});
export type EditVersion=1|2;
export type WorkerFeatures={editPlanVersions:EditVersion[],captions:boolean,speedRamps:boolean,beatHints:boolean};
export const basicFeatures:WorkerFeatures={editPlanVersions:[1],captions:false,speedRamps:false,beatHints:true};
export const speeds:Speed[]=[0.5,0.75,1,1.25,1.5,2];
export const grades:Grade[]=['neutral','warm','cool','contrast','mono'];
const tickBySpeed:Record<Speed,number>={0.5:60,0.75:40,1:30,1.25:24,1.5:20,2:15};
const record=(p:unknown):p is Record<string,unknown>=>!!p&&typeof p==='object'&&!Array.isArray(p);
const keys=(p:Record<string,unknown>,expected:string[])=>Object.keys(p).length===expected.length&&expected.every(k=>Object.hasOwn(p,k));
/** Absent feature fields denote the original v1 worker, never implicit v2. */
export function parseWorkerFeatures(value:unknown,quality:Quality,legacy:boolean):WorkerFeatures{
 if(value===undefined)return {...basicFeatures,editPlanVersions:[1]};
 if(!record(value)||!keys(value,['editPlanVersions','captions','speedRamps','beatHints'])||!Array.isArray(value.editPlanVersions)||
   (JSON.stringify(value.editPlanVersions)!=='[1]'&&JSON.stringify(value.editPlanVersions)!=='[1,2]')||
   typeof value.captions!=='boolean'||typeof value.speedRamps!=='boolean'||value.beatHints!==true)throw Error('Invalid worker creative features.');
 const v2=value.editPlanVersions.length===2;
 if(value.captions!==v2||value.speedRamps&&(!v2||quality==='quick'||legacy)||legacy&&v2)throw Error('Unsupported worker creative features.');
 return {editPlanVersions:v2?[1,2]:[1],captions:v2,speedRamps:value.speedRamps,beatHints:true};
}
export function rampSteps(segment:Segment){const ramp=segment.speedRamp;if(!ramp)return [{startMs:segment.startMs,endMs:segment.endMs,speed:segment.speed}];
 const span=segment.endMs-segment.startMs,n=ramp.length;
 return ramp.map((speed,i)=>({startMs:segment.startMs+Math.floor(span*i/n),endMs:segment.startMs+Math.floor(span*(i+1)/n),speed}));
}
/** Exact integer units of 1/30 ms for the discrete speed enum. */
export function durationUnits(plan:EditPlan){return plan.segments.reduce((total,seg)=>total+rampSteps(seg).reduce((n,s)=>n+(s.endMs-s.startMs)*tickBySpeed[s.speed],0),0)}
export const duration=(plan:EditPlan)=>durationUnits(plan)/30;
/** Native output rounds each retimed step to 24 fps, ties to the even frame. */
export function outputFrames(plan:EditPlan){return plan.segments.reduce((total,seg)=>total+rampSteps(seg).reduce((n,s)=>{
 const units=(s.endMs-s.startMs)*tickBySpeed[s.speed]*24,q=Math.floor(units/30000),rem=units%30000;
 return n+q+(rem>15000||rem===15000&&q%2===1?1:0);
 },0),0)}
export const captionEndBound=(plan:EditPlan)=>Math.min(Math.floor(durationUnits(plan)/30),Math.floor(outputFrames(plan)*1000/24));
export const maxCaptionCount=(quality:Quality)=>quality==='quick'?2:3;
export function validPlan(p:unknown,source:{id:string,durationMs:number}|undefined,aspect:Aspect,limits:Limits|undefined,version:EditVersion,features:WorkerFeatures|undefined,quality:Quality):p is EditPlan{
 if(!record(p)||!source||!limits||p.version!==version||!features?.editPlanVersions.includes(version)||!keys(p,version===2?['version','sourceId','aspect','segments','rationale','captions']:['version','sourceId','aspect','segments','rationale'])||
 p.sourceId!==source.id||p.aspect!==aspect||typeof p.rationale!=='string'||!p.rationale.trim()||p.rationale.length>1800||!Array.isArray(p.segments)||p.segments.length<1||p.segments.length>limits.maxSegments)return false;
 let rampCount=0;
 for(const s of p.segments){
  if(!record(s)||!keys(s,Object.hasOwn(s,'speedRamp')?['startMs','endMs','speed','grade','transition','speedRamp']:['startMs','endMs','speed','grade','transition'])||
    !Number.isInteger(s.startMs)||!Number.isInteger(s.endMs)||Number(s.startMs)<0||Number(s.endMs)>source.durationMs||Number(s.endMs)-Number(s.startMs)<300||!speeds.includes(s.speed as Speed)||!grades.includes(s.grade as Grade)||!['cut','fade'].includes(String(s.transition)))return false;
  if(Object.hasOwn(s,'speedRamp')){
   if(version!==2||quality==='quick'||!features.speedRamps||++rampCount>1||!Array.isArray(s.speedRamp)||![3,4].includes(s.speedRamp.length)||!s.speedRamp.every(x=>speeds.includes(x)))return false;
   const r=s.speedRamp as Speed[];
   if(new Set(r).size<2||!(r.every((x,i)=>i===0||x>=r[i-1])||r.every((x,i)=>i===0||x<=r[i-1]))||rampSteps(s as unknown as Segment).some(x=>x.endMs-x.startMs<300))return false;
  }
 }
 const typed=p as unknown as EditPlan;
 const ticks=durationUnits(typed);if(!Number.isSafeInteger(ticks)||ticks<=0||ticks>limits.maxOutputMs*30)return false;
 if(version===2){
  if(outputFrames(typed)*1000>limits.maxOutputMs*24)return false;
  if(!features.captions||!Array.isArray(p.captions)||p.captions.length>maxCaptionCount(quality))return false;
  let last=0;for(const c of p.captions){
   if(!record(c)||!keys(c,['startMs','endMs','text','style'])||!Number.isInteger(c.startMs)||!Number.isInteger(c.endMs)||Number(c.startMs)<last||Number(c.endMs)-Number(c.startMs)<400||Number(c.endMs)>captionEndBound(typed)||typeof c.text!=='string'||!c.text.trim()||Array.from(c.text).length>36||/[^\p{L}\p{N} .,'?!:\-]/u.test(c.text)||!['clean','kinetic'].includes(String(c.style)))return false;
   last=Number(c.endMs);
  }
 }
 return true;
}
function canonical(p:EditPlan){return {version:p.version,sourceId:p.sourceId,aspect:p.aspect,segments:p.segments.map(s=>({startMs:s.startMs,endMs:s.endMs,speed:s.speed,grade:s.grade,transition:s.transition,...(s.speedRamp?{speedRamp:[...s.speedRamp]}:{})})),rationale:p.rationale,...(p.version===2?{captions:p.captions.map(c=>({startMs:c.startMs,endMs:c.endMs,text:c.text,style:c.style}))}:{})}}
export function samePlan(a:EditPlan|null|undefined,b:EditPlan|null|undefined){return !!a&&!!b&&JSON.stringify(canonical(a))===JSON.stringify(canonical(b))}
export function nearestCue(value:number,cues:number[],maxDistance=150){
 let best:number|undefined,distance=Math.min(150,maxDistance)+1;
 for(const cue of cues){const d=Math.abs(cue-value);if(Number.isInteger(cue)&&d<distance&&d<=Math.min(150,maxDistance)){best=cue;distance=d;}}
 return best;
}
