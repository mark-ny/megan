import {inspectMedia,inspectTrackMedia,disposeMedia,type LocalAsset} from '../src/lib/manual-editor/media';
import {planReverse,applyReverse} from '../src/lib/manual-editor/reverse-clip';
import {deriveReverseClip} from '../src/lib/manual-editor/reverse-render';
import {exportOfflineTiming} from '../src/lib/manual-editor/offline/offline-export';
import type {Project,Speed} from '../src/lib/manual-editor/timeline';
type Input={name:string;mime:string;data:number[]};
declare global{interface Window{reverseProof:(raw:Input[])=>Promise<unknown>}}
window.reverseProof=async(raw)=>{
 const assets:LocalAsset[]=[];
 try{
  for(const x of raw){const blob=new Blob([new Uint8Array(x.data)],{type:x.mime});assets.push(await (x.mime.startsWith('video')?inspectMedia:inspectTrackMedia)(blob,[],{name:x.name}))}
  const [source,sfx]=assets;
  const base:Project={version:1,name:'reverse proof',aspect:'16:9',clips:[{id:'clip',assetId:source.meta.id,inMs:1000,outMs:5000,speed:1,volume:0}],captions:[],audioTracks:[{id:'calibration',assetId:sfx.meta.id,startMs:1000,inMs:0,outMs:1000,volume:.5,fadeInMs:100,fadeOutMs:100}]};
  const plan=planReverse(base,'clip',assets.map(a=>a.meta));
  let rejectedUnmuted=false,cancelled=false;
  try{planReverse({...base,clips:[{...base.clips[0],volume:1}]},'clip',assets.map(a=>a.meta))}catch{rejectedUnmuted=true}
  const stop=new AbortController();stop.abort(new DOMException('fixture cancellation','AbortError'));
  try{const unexpected=await deriveReverseClip(source,plan,assets.map(a=>a.meta),{signal:stop.signal});disposeMedia(unexpected)}catch(e){cancelled=e instanceof DOMException&&e.name==='AbortError'}
  if(!cancelled||!rejectedUnmuted)throw Error('Reverse failed mute/cancel gate.');
  const derivative=await deriveReverseClip(source,plan,assets.map(a=>a.meta));assets.push(derivative);
  const project=applyReverse(base,plan,derivative.meta,assets.map(a=>a.meta));
  const map=new Map(assets.map(a=>[a.meta.id,a]));
  const encode=async(speed:Speed,cropped=false)=>{const next={...project,clips:[{...project.clips[0],speed,...(cropped?{crop:{left:0,top:.2,right:0,bottom:0}}:{})}]};const r=await exportOfflineTiming(next,map,{acceptPitchChange:true});return {data:Array.from(new Uint8Array(await r.blob.arrayBuffer())),durationUs:r.durationUs,videoFrames:r.videoFrames}};
  return {derivative:Array.from(new Uint8Array(await derivative.blob.arrayBuffer())),meta:derivative.meta,project,cancelled,rejectedUnmuted,normal:await encode(1),fast:await encode(1.5),cropped:await encode(1,true)};
 }finally{for(const a of assets)disposeMedia(a)}
};
