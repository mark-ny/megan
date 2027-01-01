/** Server-owned capacity policy. Browser declarations are advisory; the worker independently probes media. */
export type WorkerId='legacy'|'railway'|'render';
export type EditQuality='standard'|'quick';
export type EditProfile='legacy'|'railway-free'|'render-free-light';
export type EditLimits={
  maxAssetBytes:number;maxReferences:number;maxDurationMs:number;maxWidth:number;maxHeight:number;
  maxPixels:number;maxFps:number;maxOutputMs:number;maxSegments:number;maxResolution:360|720;ttlSeconds:number;
};
export type WorkerProfile={workerId:WorkerId;profile:EditProfile;quality:EditQuality;limits:Readonly<EditLimits>};
export const WORKER_PROFILES:Readonly<Record<WorkerId,WorkerProfile>>=Object.freeze({
  legacy:{workerId:'legacy',profile:'legacy',quality:'standard',limits:Object.freeze({maxAssetBytes:67108864,maxReferences:3,maxDurationMs:120000,maxWidth:4096,maxHeight:4096,maxPixels:16777216,maxFps:120,maxOutputMs:30000,maxSegments:12,maxResolution:720,ttlSeconds:86400})},
  railway:{workerId:'railway',profile:'railway-free',quality:'standard',limits:Object.freeze({maxAssetBytes:12582912,maxReferences:2,maxDurationMs:20000,maxWidth:1280,maxHeight:1280,maxPixels:921600,maxFps:30,maxOutputMs:12000,maxSegments:6,maxResolution:720,ttlSeconds:21600})},
  render:{workerId:'render',profile:'render-free-light',quality:'quick',limits:Object.freeze({maxAssetBytes:4194304,maxReferences:1,maxDurationMs:8000,maxWidth:640,maxHeight:640,maxPixels:230400,maxFps:24,maxOutputMs:6000,maxSegments:3,maxResolution:360,ttlSeconds:600})}
});
export function isWorkerId(value:unknown):value is WorkerId{return value==='legacy'||value==='railway'||value==='render';}
export function isEditQuality(value:unknown):value is EditQuality{return value==='standard'||value==='quick';}
export type DeclaredAsset={role:'source'|'reference';bytes:number;durationMs:number;width:number;height:number;fps?:number};
export function fitsDimensions(profile:WorkerProfile,width:number,height:number){
  const {limits}=profile;
  return width<=limits.maxWidth&&height<=limits.maxHeight&&width*height<=limits.maxPixels&&
    (profile.workerId==='legacy'||(Math.min(width,height)>=64&&Math.max(width,height)/Math.min(width,height)<=4));
}
export function fitsDeclaredAssets(profile:WorkerProfile,assets:readonly DeclaredAsset[]){
  const {limits}=profile;
  return assets.filter(a=>a.role==='reference').length<=limits.maxReferences&&assets.every(a=>a.bytes<=limits.maxAssetBytes&&a.durationMs<=limits.maxDurationMs&&fitsDimensions(profile,a.width,a.height)&&(a.fps===undefined||a.fps<=limits.maxFps));
}
