export type Quality='standard'|'quick';
export type WorkerId='legacy'|'railway'|'render';
export type Profile='legacy'|'railway-free'|'render-free-light';
export type Limits={maxAssetBytes:number,maxReferences:number,maxDurationMs:number,maxWidth:number,maxHeight:number,maxPixels:number,maxFps:number,maxOutputMs:number,maxSegments:number,maxResolution:360|720,ttlSeconds:number};
export type Capability={workerId:WorkerId,profile:Profile,quality:Quality,available:boolean,limits:Limits};
export type Capabilities={configured:boolean,workers:Capability[],defaultQuality:'standard'};
export type DeclaredAsset={role:'source'|'reference',bytes:number,durationMs:number,width:number,height:number,fps?:number};
export type LocalAsset={file:File,role:'source'|'reference',metadata:Omit<DeclaredAsset,'role'|'bytes'>|null};
const MiB=1024*1024;
const maxima:Record<WorkerId,{profile:Profile;quality:Quality;limits:Limits}>={
 legacy:{profile:'legacy',quality:'standard',limits:{maxAssetBytes:64*MiB,maxReferences:3,maxDurationMs:120000,maxWidth:4096,maxHeight:4096,maxPixels:4096*4096,maxFps:120,maxOutputMs:30000,maxSegments:12,maxResolution:720,ttlSeconds:86400}},
 railway:{profile:'railway-free',quality:'standard',limits:{maxAssetBytes:12*MiB,maxReferences:2,maxDurationMs:20000,maxWidth:1280,maxHeight:1280,maxPixels:921600,maxFps:30,maxOutputMs:12000,maxSegments:6,maxResolution:720,ttlSeconds:21600}},
 render:{profile:'render-free-light',quality:'quick',limits:{maxAssetBytes:4*MiB,maxReferences:1,maxDurationMs:8000,maxWidth:640,maxHeight:640,maxPixels:230400,maxFps:24,maxOutputMs:6000,maxSegments:3,maxResolution:360,ttlSeconds:600}}
};
export function validateCapability(value:unknown):Capability{
 if(!value||typeof value!=='object')throw Error('Invalid worker capability.');
 const v=value as Capability;if(!Object.hasOwn(maxima,v.workerId))throw Error('Unknown editing worker.');const max=maxima[v.workerId];
 if(!max||v.profile!==max.profile||v.quality!==max.quality||typeof v.available!=='boolean'||!v.limits||Object.keys(max.limits).some(raw=>{const k=raw as keyof Limits,n=v.limits[k];return !Number.isInteger(n)||n<=0||n>max.limits[k]})||v.limits.maxResolution!==max.limits.maxResolution)throw Error('Unsupported editing worker limits.');
 const limits=Object.fromEntries(Object.keys(max.limits).map(k=>[k,v.limits[k as keyof Limits]])) as Limits;
 return {workerId:v.workerId,profile:v.profile,quality:v.quality,available:v.available,limits};
}
export function validateCapabilities(value:unknown):Capabilities{
 if(!value||typeof value!=='object')throw Error('Invalid worker availability response.');
 const v=value as Capabilities;
 if(typeof v.configured!=='boolean'||v.defaultQuality!=='standard'||!Array.isArray(v.workers)||v.workers.length>3)throw Error('Invalid worker availability response.');
 const workers=v.workers.map(validateCapability);
 if(new Set(workers.map(w=>w.workerId)).size!==workers.length||workers.some(w=>w.available)!==v.configured)throw Error('Invalid worker availability response.');
 return {configured:v.configured,workers,defaultQuality:'standard'};
}
export function workerForQuality(value:Capabilities|null,quality:Quality):Capability|undefined{
 return quality==='quick'?value?.workers.find(w=>w.workerId==='render'&&w.available):value?.workers.find(w=>w.workerId==='railway'&&w.available)??value?.workers.find(w=>w.workerId==='legacy'&&w.available);
}
export const workerName=(id:WorkerId)=>id==='railway'?'Railway · Standard':id==='render'?'Render · Quick (experimental)':'Standalone renderer';
export const workerLimits=(l:Limits)=>`${l.maxAssetBytes/MiB} MiB per file · ${l.maxReferences} reference${l.maxReferences===1?'':'s'} · ${l.maxDurationMs/1000}s per input · ${l.maxWidth}×${l.maxHeight} max dimensions · ${l.maxPixels.toLocaleString()} px · ${l.maxFps} fps max · ${l.maxOutputMs/1000}s output · ${l.maxSegments} clips · ${l.maxResolution}p export`;
export const ttlLabel=(l:Limits)=>l.ttlSeconds<3600?`${Math.floor(l.ttlSeconds/60)} min`:`${Math.floor(l.ttlSeconds/3600)} h`;
export function declaration(a:LocalAsset):DeclaredAsset|null{return a.metadata?{role:a.role,bytes:a.file.size,...a.metadata}:null}
export function assetBounds(a:{bytes:number,durationMs?:number,width?:number,height?:number,fps?:number},l:Limits):string|undefined{
 if(a.bytes>l.maxAssetBytes||a.bytes<1)return 'File exceeds this worker’s size limit.';
 if(a.durationMs!==undefined&&(a.durationMs<1||a.durationMs>l.maxDurationMs))return 'Duration exceeds this worker’s input limit.';
 if(a.width!==undefined&&a.height!==undefined&&(a.width>l.maxWidth||a.height>l.maxHeight||a.width*a.height>l.maxPixels||a.width<1||a.height<1))return 'Dimensions or pixel count exceed this worker’s input limit.';
 if(a.fps!==undefined&&a.fps>l.maxFps)return 'Frame rate exceeds this worker’s input limit.';
}
/** No network transfer: native video metadata from a local object URL only. Frame
 * rate is not reliably available from HTMLVideoElement; the worker verifies it. */
export function inspectLocalVideo(file:File,role:LocalAsset['role'],signal:AbortSignal):Promise<LocalAsset>{
 return new Promise(resolve=>{
  if(signal.aborted){resolve({file,role,metadata:null});return}
  const video=document.createElement('video'),url=URL.createObjectURL(file);
  let done=false,timer:ReturnType<typeof setTimeout>;
  function finish(metadata:LocalAsset['metadata']){
   if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',stop);video.onloadedmetadata=null;video.onerror=null;
   video.removeAttribute('src');video.load();URL.revokeObjectURL(url);resolve({file,role,metadata});
  }
  function stop(){finish(null)}
  video.preload='metadata';video.muted=true;video.playsInline=true;
  video.onloadedmetadata=()=>{const durationMs=Math.ceil(video.duration*1000),width=video.videoWidth,height=video.videoHeight;
   finish(Number.isSafeInteger(durationMs)&&durationMs>0&&width>0&&height>0?{durationMs,width,height}:null)};
  video.onerror=stop;signal.addEventListener('abort',stop,{once:true});timer=setTimeout(stop,4000);video.src=url;
 });
}
