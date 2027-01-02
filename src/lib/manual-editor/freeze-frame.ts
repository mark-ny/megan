import {inspectTrackMedia,disposeMedia,validateStoredAssets,type LocalAsset} from './media';
import type {Aspect,AssetMetadata} from './timeline';
import type {FreezePlan} from './advanced-timing';
import {convertTemplateStill} from '../reference-template/stills';
import {attachedVideo,waitMedia,warmVideo,seekFrame,bounded,check} from './offline/native';
export async function deriveFreezeFrame(source:LocalAsset,plan:FreezePlan,aspect:Aspect,existing:readonly AssetMetadata[],signal:AbortSignal){
 validateStoredAssets([source]);if(source.meta.id!==plan.assetId||plan.sourceMs<0||plan.sourceMs>=source.meta.durationMs)throw Error('Invalid freeze source.');
 const video=attachedVideo(),url=URL.createObjectURL(source.blob),canvas=document.createElement('canvas');let image:LocalAsset|undefined;
 try{
  await waitMedia(video,'loadedmetadata',signal,()=>{video.src=url;video.load()});
  if(video.videoWidth!==source.meta.width||video.videoHeight!==source.meta.height||Math.abs(video.duration*1000-source.meta.durationMs)>120)throw Error('Source metadata no longer matches.');
  await warmVideo(video,signal);await seekFrame(video,plan.sourceMs,signal);const scale=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=Math.max(2,2*Math.round(video.videoWidth*scale/2));canvas.height=Math.max(2,2*Math.round(video.videoHeight*scale/2));const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Local freeze canvas unavailable.');
  ctx.drawImage(video,0,0,canvas.width,canvas.height);
  const png=await bounded(new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Freeze bitmap encoding failed.')),'image/png')),signal,'Freeze PNG encoding');
  image=await inspectTrackMedia(png,[],{name:'Freeze '+source.meta.name+'.png',signal});check(signal);
  return await convertTemplateStill(image,plan.durationMs,aspect,existing,{signal,transient:true});
 }finally{if(image)disposeMedia(image);video.pause();video.removeAttribute('src');video.load();video.remove();URL.revokeObjectURL(url);canvas.width=0;canvas.height=0}
}
