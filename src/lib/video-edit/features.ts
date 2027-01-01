import type {WorkerProfile} from './profiles';
export type EditPlanVersion=1|2;
export type EditFeatures={editPlanVersions:EditPlanVersion[];captions:boolean;speedRamps:boolean;beatHints:boolean};
export function v1Features():EditFeatures{return {editPlanVersions:[1],captions:false,speedRamps:false,beatHints:true};}
/** Trust no advertised features unless the entire optional capability contract matches. */
export function workerFeatures(value:unknown,profile:WorkerProfile):EditFeatures {
  if(profile.workerId==='legacy'||!value||typeof value!=='object'||Array.isArray(value))return v1Features();
  const v=value as Record<string,unknown>;
  if(Object.keys(v).sort().join(',')!=='beatHints,captions,editPlanVersions,speedRamps'||v.beatHints!==true||
    !Array.isArray(v.editPlanVersions)||typeof v.captions!=='boolean'||typeof v.speedRamps!=='boolean')return v1Features();
  if(v.editPlanVersions.length!==2||v.editPlanVersions[0]!==1||v.editPlanVersions[1]!==2||v.captions!==true||
     (profile.workerId==='render'&&v.speedRamps!==false))return v1Features();
  return {editPlanVersions:[1,2],captions:true,speedRamps:v.speedRamps,beatHints:true};
}
