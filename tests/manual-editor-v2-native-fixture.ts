import {createProject,appendClip,upsertVideoOverlay,DEFAULT_CLIP_VISUAL} from '../src/lib/manual-editor/timeline';
import {inspectMedia,disposeMedia} from '../src/lib/manual-editor/media';
import {loadVideoOverlayFrames,disposeVideoOverlayFrames,drawVideoOverlay} from '../src/lib/manual-editor/video-overlay-render';
const input=document.querySelector<HTMLInputElement>('input')!;
const canvas=document.querySelector<HTMLCanvasElement>('canvas')!;
const output=document.querySelector<HTMLOutputElement>('output')!;
input.onchange=async()=>{
 const file=input.files?.[0];if(!file)return;
 let cache:Awaited<ReturnType<typeof loadVideoOverlayFrames>>=null;
 const asset=await inspectMedia(file,[],{name:file.name});
 const base={...asset.meta,id:'base',durationMs:4000};
 const p=upsertVideoOverlay(appendClip(createProject(),'base',[base,asset.meta]),{id:'v2',assetId:asset.meta.id,startMs:1000,inMs:250,outMs:1750,visual:{...DEFAULT_CLIP_VISUAL,scale:.5}},[base,asset.meta]);
 const ctx=canvas.getContext('2d')!;
 try{
  cache=await loadVideoOverlayFrames(p,new Map([[asset.meta.id,asset]]));
  const colors=[800,1200,2200,2800].map(at=>{
   ctx.fillStyle='red';ctx.fillRect(0,0,canvas.width,canvas.height);drawVideoOverlay(ctx,p,at,cache);
   return {center:[...ctx.getImageData(160,90,1,1).data],edge:[...ctx.getImageData(10,10,1,1).data]};
  });
  output.value=JSON.stringify({colors,count:cache?.frames.length,width:cache?.width,height:cache?.height});
 }catch(e){output.value=String(e)}
 finally{disposeVideoOverlayFrames(cache);disposeMedia(asset)}
};
