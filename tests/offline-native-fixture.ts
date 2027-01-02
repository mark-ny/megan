import {inspectMedia,inspectTrackMedia,disposeMedia,type LocalAsset} from '../src/lib/manual-editor/media';
import {applySteppedRamp,planFreeze,insertFreeze} from '../src/lib/manual-editor/advanced-timing';
import {deriveFreezeFrame} from '../src/lib/manual-editor/freeze-frame';
import {exportOfflineTiming} from '../src/lib/manual-editor/offline/offline-export';
import {DEFAULT_CLIP_VISUAL,DEFAULT_CAPTION_STYLE,type Project} from '../src/lib/manual-editor/timeline';
type Bytes={name:string;mime:string;data:number[]};
declare global{interface Window{runOffline:(kind:string,raw:Bytes[])=>Promise<unknown>}}
window.runOffline=async(kind,raw)=>{
 const assets:LocalAsset[]=[],c=new AbortController();
 try{
  for(const x of raw){const blob=new Blob([new Uint8Array(x.data)],{type:x.mime});assets.push(await (x.mime.startsWith('video')?inspectMedia:inspectTrackMedia)(blob,[],{name:x.name,signal:c.signal}))}
  let p:Project={version:1,name:'native proof',aspect:'1:1',clips:[{id:'base',assetId:assets[0].meta.id,inMs:0,outMs:6000,speed:1,volume:1}],captions:[]};
  if(kind==='layered'||kind==='keyed-layered'){
   const [base,v2,image,sfx,muted]=assets;p={...p,clips:[{...p.clips[0],visual:{...DEFAULT_CLIP_VISUAL,saturation:0}}],videoOverlays:[{id:'v2',assetId:v2.meta.id,startMs:1000,inMs:0,outMs:1000,visual:{...DEFAULT_CLIP_VISUAL,scale:.4,x:.25,y:-.2}}],overlays:[{id:'image',assetId:image.meta.id,startMs:3000,endMs:5000,visual:{...DEFAULT_CLIP_VISUAL,scale:.25,x:-.2,y:0},motionKeys:[{at:0,x:-.2,y:0,scale:.25,rotation:0,opacity:1,easing:'linear'},{at:1000000,x:.2,y:0,scale:.25,rotation:0,opacity:1,easing:'linear'}]}],captions:[{id:'caption',text:'TEST',startMs:3200,endMs:4200,style:{...DEFAULT_CAPTION_STYLE,position:'bottom'}}],audioTracks:[{id:'sfx',assetId:sfx.meta.id,startMs:3000,inMs:0,outMs:2000,volume:kind==='keyed-layered'?0:1,fadeInMs:400,fadeOutMs:400,...(kind==='keyed-layered'?{volumeKeys:[{at:0,volume:0},{at:500000,volume:1},{at:1000000,volume:0}]}:{})},{id:'muted',assetId:muted.meta.id,startMs:3000,inMs:0,outMs:2000,volume:1,fadeInMs:0,fadeOutMs:0,muted:true}]};
  }
  if(kind==='ramp')p=applySteppedRamp(p,'base',[.5,.5,1,2],assets.map(a=>a.meta));
  else{const at=kind==='freeze-start'?0:kind==='freeze-end'?6000:3000,plan=planFreeze(p,at,1000,assets.map(a=>a.meta)),derived=await deriveFreezeFrame(assets[0],plan,p.aspect,assets.map(a=>a.meta),c.signal);assets.push(derived);p=insertFreeze(p,plan,derived.meta,assets.map(a=>a.meta)).project;}
  const result=await exportOfflineTiming(p,new Map(assets.map(a=>[a.meta.id,a])),{acceptPitchChange:true,signal:c.signal});
  return {project:p,videoFrames:result.videoFrames,audioPackets:result.audioPackets,durationUs:result.durationUs,discardPaddingNs:result.discardPaddingNs,width:result.width,height:result.height,data:Array.from(new Uint8Array(await result.blob.arrayBuffer()))};
 }finally{for(const a of assets)disposeMedia(a)}
};
