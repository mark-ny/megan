/** Pure, immutable, source-only manual video timeline. No network or executable inputs. */
import {validateAssetAttribution,type AssetAttribution} from "./asset-attribution";
import {validateAudioVolumeKeys,validateAudioVolumeKey,audioVolumeTick,type AudioVolumeKey} from "./audio-volume-keyframes";
import {validateMotionKeys,splitMotionKeys,motionTransformAt,motionTick,MOTION_FIELDS,MAX_PROJECT_MOTION_KEYS,type MotionKeyframe} from "./motion-keyframes";
import {DEFAULT_CAPTION_EXTRAS,CAPTION_FONTS,CAPTION_WEIGHTS,CAPTION_ALIGNMENTS,CAPTION_ANIMATIONS,CAPTION_EASINGS,type CaptionExtras} from './caption-style';
import {validateChromaKey,type ChromaKey} from './chroma-key';
export type Aspect='9:16'|'16:9'|'1:1';
export type Speed=0.5|1|1.5|2;
export type ClipVisual={fit:'contain'|'cover';scale:number;x:number;y:number;rotation:number;opacity:number;brightness:number;contrast:number;saturation:number};
export type CaptionStyle={fontScale:number;position:'top'|'center'|'bottom';color:string;background:string;backgroundOpacity:number}&Partial<CaptionExtras>;
export const DEFAULT_CLIP_VISUAL:Readonly<ClipVisual>=Object.freeze({fit:'contain',scale:1,x:0,y:0,rotation:0,opacity:1,brightness:1,contrast:1,saturation:1});
export const DEFAULT_CAPTION_STYLE:Readonly<CaptionStyle>=Object.freeze({fontScale:1,position:'bottom',color:'#ffffff',background:'#080a0f',backgroundOpacity:.88});
export const TEMPLATE_MOTIONS=['none','zoom-in','zoom-out','pan-left','pan-right','shake'] as const;
export const TEMPLATE_TRANSITIONS_IN=['cut','fade-black','fade-white','flash-white','wipe-left','wipe-right'] as const;
export const TEMPLATE_TRANSITIONS_OUT=['cut','fade-black','fade-white'] as const;
export type TemplateStyle={motion:typeof TEMPLATE_MOTIONS[number];transitionIn:typeof TEMPLATE_TRANSITIONS_IN[number];transitionOut:typeof TEMPLATE_TRANSITIONS_OUT[number];transitionMs:number;intensity:number};
export const DEFAULT_TEMPLATE_STYLE:Readonly<TemplateStyle>=Object.freeze({motion:'none',transitionIn:'cut',transitionOut:'cut',transitionMs:0,intensity:0});
export type Clip={crop?:ImageCrop;id:string;assetId:string;inMs:number;outMs:number;speed:Speed;volume:number;visual?:ClipVisual;templateStyle?:TemplateStyle;motionKeys?:MotionKeyframe[]};
export type Caption={id:string;text:string;startMs:number;endMs:number;style?:CaptionStyle};
/** Non-destructive source fractions removed from each edge. Omitted is the entire image. */
export type ImageCrop={left:number;top:number;right:number;bottom:number};
export const MIN_IMAGE_OVERLAY_SCALE=.1,MAX_IMAGE_OVERLAY_SCALE=5;
export const DEFAULT_IMAGE_CROP:Readonly<ImageCrop>=Object.freeze({left:0,top:0,right:0,bottom:0});
export type ImageOverlay={hidden?:boolean;locked?:boolean;id:string;assetId:string;startMs:number;endMs:number;visual?:ClipVisual;crop?:ImageCrop;motionKeys?:MotionKeyframe[]};
export type VideoOverlay={chromaKey?:ChromaKey;crop?:ImageCrop;hidden?:boolean;locked?:boolean;id:string;assetId:string;startMs:number;inMs:number;outMs:number;visual?:ClipVisual};
export const MAX_VIDEO_OVERLAYS=1,MAX_VIDEO_OVERLAY_MS=6000;
export function videoOverlayDuration(layer:VideoOverlay){return layer.outMs-layer.inMs}
export type AudioTrack={volumeKeys?:AudioVolumeKey[];muted?:boolean;locked?:boolean;id:string;assetId:string;startMs:number;inMs:number;outMs:number;volume:number;fadeInMs:number;fadeOutMs:number;outputDurationMs?:number};
export type TimelineMarker={id:string;atUs:number;label?:string};
export const MAX_TIMELINE_MARKERS=64;
export type Project={markers?:TimelineMarker[];version:1;localExportMode?:'offline-timing';name:string;aspect:Aspect;clips:Clip[];captions:Caption[];overlays?:ImageOverlay[];audioTracks?:AudioTrack[];videoOverlays?:VideoOverlay[]};
export type AssetMetadata={id:string;name:string;durationMs:number;width:number;height:number;mime:string;size:number;attribution?:AssetAttribution};
export const MAX_ASSETS=8,MAX_ASSET_BYTES=100*1024*1024,MAX_TOTAL_BYTES=200*1024*1024,
  MAX_CLIPS=24,MAX_DURATION_MS=60000,MAX_CAPTIONS=20,MIN_CLIP_MS=100;
export const MAX_SOURCE_DURATION_MS=60*60*1000,MAX_SOURCE_DIMENSION=4096;
// Preserve the legacy video-only import allowlist; supplemental media has its
// own native decoder path. MIME is not trusted as a substitute for decoding.
export const MEDIA_MIMES=['video/mp4','video/webm','video/quicktime'] as const;
export const IMAGE_MIMES=['image/jpeg','image/png','image/webp'] as const;
export const AUDIO_MIMES=['audio/mpeg','audio/ogg','audio/wav'] as const;
export const TRACK_MIMES=[...IMAGE_MIMES,...AUDIO_MIMES] as const;
export const ALL_MEDIA_MIMES=[...MEDIA_MIMES,...TRACK_MIMES] as const;
export const MAX_TRACK_ASSET_BYTES=25*1024*1024,MAX_AUDIO_SOURCE_DURATION_MS=120000,
 MAX_IMAGE_OVERLAYS=4,MAX_AUDIO_TRACKS=4,MAX_USED_AUDIO_SOURCE_MS=180000,MAX_USED_IMAGE_PIXELS=16000000;
export function assetKind(meta:Pick<AssetMetadata,'mime'>):'video'|'image'|'audio'{
 if((MEDIA_MIMES as readonly string[]).includes(meta.mime))return 'video';
 if((IMAGE_MIMES as readonly string[]).includes(meta.mime))return 'image';
 if((AUDIO_MIMES as readonly string[]).includes(meta.mime))return 'audio';
 return fail('Unsupported local media type.');
}
export const MIN_AUDIO_TRACK_RATE=.25,MAX_AUDIO_TRACK_RATE=4,MAX_AUDIO_TRACK_VOLUME=2;
export function audioTrackDuration(track:AudioTrack):number{return track.outputDurationMs??track.outMs-track.inMs}
/** Source milliseconds per output millisecond (resampling changes pitch). */
export function audioTrackRate(track:AudioTrack):number{return (track.outMs-track.inMs)/audioTrackDuration(track)}
export function assetIsUsed(project:Project,assetId:string):boolean{
 return project.clips.some(c=>c.assetId===assetId)||!!project.overlays?.some(o=>o.assetId===assetId)||!!project.audioTracks?.some(t=>t.assetId===assetId)||!!project.videoOverlays?.some(t=>t.assetId===assetId);
}
export const ASPECTS=['9:16','16:9','1:1'] as const;
export const SPEEDS=[0.5,1,1.5,2] as const;
type Located={clip:Clip;index:number;startMs:number;endMs:number;sourceMs:number};
const fail=(message:string):never=>{throw Error(message)};
function record(value:unknown,keys:readonly string[],optional:readonly string[]=[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))return fail('Expected a valid local project object.');
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>!keys.includes(k)&&!optional.includes(k))||keys.some(k=>!Object.hasOwn(v,k)))return fail('Unexpected or missing project fields.');
 return v;
}
function id(value:unknown):string{
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(value)||['__proto__','constructor','prototype'].includes(value))
  return fail('Invalid local identifier.');
 return value;
}
export function newId():string{
 const bytes=new Uint8Array(16);globalThis.crypto.getRandomValues(bytes);
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
export function sanitizeName(value:unknown,fallback='Untitled edit'):string{
 if(typeof value!=='string')return fail('Invalid name.');
 const name=Array.from(value.replace(/[\x00-\x1f\x7f<>\\/]/g,' ').replace(/[\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim()).slice(0,120).join('');
 return name||fallback;
}
function integer(value:unknown,min:number,max:number):number{
 if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)return fail('Timeline value outside its supported bounds.');
 return value;
}
function member<T extends string|number>(value:unknown,choices:readonly T[]):T{
 if(!choices.includes(value as T))return fail('Unsupported editing option.');
 return value as T;
}
function boundedNumber(value:unknown,min:number,max:number):number{
 if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)return fail('Visual adjustment outside its supported bounds.');
 return value;
}
function rgbHex(value:unknown):string{
 if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))return fail('Choose a six-digit RGB hex color.');
 return value.toLowerCase();
}
function validateVisual(value:unknown,minScale:number,maxScale:number):ClipVisual{
 const v=record(value,Object.keys(DEFAULT_CLIP_VISUAL));
 return {fit:member(v.fit,['contain','cover']),scale:boundedNumber(v.scale,minScale,maxScale),x:boundedNumber(v.x,-1,1),y:boundedNumber(v.y,-1,1),
  rotation:boundedNumber(v.rotation,-180,180),opacity:boundedNumber(v.opacity,0,1),brightness:boundedNumber(v.brightness,0,2),contrast:boundedNumber(v.contrast,0,2),saturation:boundedNumber(v.saturation,0,2)};
}
export function validateClipVisual(value:unknown):ClipVisual{return validateVisual(value,.25,3)}
export function validateImageOverlayVisual(value:unknown):ClipVisual{return validateVisual(value,MIN_IMAGE_OVERLAY_SCALE,MAX_IMAGE_OVERLAY_SCALE)}
export function validateImageCrop(value:unknown):ImageCrop{
 const c=record(value,Object.keys(DEFAULT_IMAGE_CROP));
 const crop={left:boundedNumber(c.left,0,.95),top:boundedNumber(c.top,0,.95),right:boundedNumber(c.right,0,.95),bottom:boundedNumber(c.bottom,0,.95)};
 if(crop.left+crop.right>.95+1e-9||crop.top+crop.bottom>.95+1e-9)return fail('Image crop must retain at least 5% of each source axis.');
 return crop;
}
export function validateVideoCrop(value:unknown):ImageCrop{
 const c=record(value,Object.keys(DEFAULT_IMAGE_CROP));
 const crop={left:boundedNumber(c.left,0,.95),top:boundedNumber(c.top,0,.95),right:boundedNumber(c.right,0,.95),bottom:boundedNumber(c.bottom,0,.95)};
 if(crop.left+crop.right>.95+1e-9||crop.top+crop.bottom>.95+1e-9)return fail('Video crop must retain at least 5% of each source axis.');
 return crop;
}
export function validateTemplateStyle(value:unknown):TemplateStyle{
 const v=record(value,Object.keys(DEFAULT_TEMPLATE_STYLE));
 return {motion:member(v.motion,TEMPLATE_MOTIONS),transitionIn:member(v.transitionIn,TEMPLATE_TRANSITIONS_IN),transitionOut:member(v.transitionOut,TEMPLATE_TRANSITIONS_OUT),transitionMs:integer(v.transitionMs,0,1000),intensity:boundedNumber(v.intensity,0,1)};
}
export function validateCaptionStyle(value:unknown):CaptionStyle{
 const s=record(value,Object.keys(DEFAULT_CAPTION_STYLE),Object.keys(DEFAULT_CAPTION_EXTRAS));
 // Preserve the exact legacy style shape unless a new field was supplied.
 const style:CaptionStyle={fontScale:boundedNumber(s.fontScale,.5,2),position:member(s.position,['top','center','bottom']),color:rgbHex(s.color),background:rgbHex(s.background),backgroundOpacity:boundedNumber(s.backgroundOpacity,0,1)};
 if(Object.hasOwn(s,'fontFamily'))style.fontFamily=member(s.fontFamily,CAPTION_FONTS);
 if(Object.hasOwn(s,'fontWeight'))style.fontWeight=member(s.fontWeight,CAPTION_WEIGHTS);
 if(Object.hasOwn(s,'align'))style.align=member(s.align,CAPTION_ALIGNMENTS);
 for(const key of ['offsetX','offsetY'] as const)if(Object.hasOwn(s,key))style[key]=boundedNumber(s[key],-1,1);
 if(Object.hasOwn(s,'lineSpacing'))style.lineSpacing=boundedNumber(s.lineSpacing,1,1.8);
 if(Object.hasOwn(s,'textOpacity'))style.textOpacity=boundedNumber(s.textOpacity,0,1);
 if(Object.hasOwn(s,'outlineColor'))style.outlineColor=rgbHex(s.outlineColor);
 if(Object.hasOwn(s,'outlineWidth'))style.outlineWidth=boundedNumber(s.outlineWidth,0,.12);
 if(Object.hasOwn(s,'enter'))style.enter=member(s.enter,CAPTION_ANIMATIONS);
 if(Object.hasOwn(s,'exit'))style.exit=member(s.exit,CAPTION_ANIMATIONS);
 if(Object.hasOwn(s,'animationMs'))style.animationMs=integer(s.animationMs,0,1500);
 if(Object.hasOwn(s,'easing'))style.easing=member(s.easing,CAPTION_EASINGS);
 return style;
}
function visualPatch<T extends object>(value:unknown,defaults:T):Partial<T>{
 const supplied=record(value,[],Object.keys(defaults));
 if(Object.values(supplied).some(v=>v===undefined))return fail('Visual adjustment must have a value.');
 return supplied as Partial<T>;
}
export function validateAssetMetadata(value:unknown):AssetMetadata{
 const a=record(value,['id','name','durationMs','width','height','mime','size'],['attribution']);
 const mime=member(a.mime,ALL_MEDIA_MIMES),kind=assetKind({mime});
 const width=integer(a.width,1,MAX_SOURCE_DIMENSION),height=integer(a.height,1,MAX_SOURCE_DIMENSION);
 const durationMs=integer(a.durationMs,MIN_CLIP_MS,kind==='audio'?MAX_AUDIO_SOURCE_DURATION_MS:kind==='image'?MAX_DURATION_MS:MAX_SOURCE_DURATION_MS);
 if(kind==='audio'&&(width!==1||height!==1))return fail('Audio sources must use dimension-free metadata.');
 if(kind==='image'&&(durationMs!==MAX_DURATION_MS||width*height>MAX_USED_IMAGE_PIXELS))return fail('Image sources must use bounded native dimensions and virtual duration.');
 return {id:id(a.id),name:sanitizeName(a.name,kind==='video'?'Imported video':kind==='image'?'Imported image':'Imported audio'),durationMs,
  width,height,mime,size:integer(a.size,1,kind==='video'?MAX_ASSET_BYTES:MAX_TRACK_ASSET_BYTES),...(a.attribution!==undefined?{attribution:validateAssetAttribution(a.attribution,kind)}:{})};
}
export function validateAssets(value:unknown):AssetMetadata[]{
 if(!Array.isArray(value)||value.length>MAX_ASSETS)return fail('A project supports up to eight local media files.');
 const assets=value.map(validateAssetMetadata);
 if(new Set(assets.map(a=>a.id)).size!==assets.length)return fail('Duplicate local media identifiers.');
 if(assets.reduce((sum,a)=>sum+a.size,0)>MAX_TOTAL_BYTES)return fail('Local media exceeds the 200 MiB project budget.');
 return assets;
}
/** Milliseconds of output time; fractional milliseconds are preserved for 1.5×. */
export function clipDuration(clip:Clip):number{return (clip.outMs-clip.inMs)/clip.speed}
export function projectDuration(project:Project):number{return project.clips.reduce((s,c)=>s+clipDuration(c),0)}
export function createProject(name='Untitled edit',aspect:Aspect='9:16'):Project{
 return {version:1,name:sanitizeName(name),aspect:member(aspect,ASPECTS),clips:[],captions:[]};
}
function captionText(value:unknown):string{
 if(typeof value!=='string'||!value.trim()||Array.from(value).length>100||
  /[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/.test(value))
  return fail('Caption must contain 1–100 printable characters on one line.');
 return value.trim();
}
export function validateProject(value:unknown,assetInput:readonly AssetMetadata[]):Project{
 const assets=validateAssets(assetInput),byId=new Map(assets.map(a=>[a.id,a]));
 const p=record(value,['version','name','aspect','clips','captions'],['overlays','audioTracks','videoOverlays','localExportMode','markers']);
 if(p.version!==1)return fail('Unsupported local project version.');
 if(Object.hasOwn(p,'localExportMode')&&p.localExportMode!=='offline-timing')return fail('Unsupported local export mode.');
 if(!Array.isArray(p.clips)||p.clips.length>MAX_CLIPS)return fail('A project supports up to 24 clips.');
 const clips:Clip[]=p.clips.map(c=>{
  const v=record(c,['id','assetId','inMs','outMs','speed','volume'],['visual','templateStyle','motionKeys','crop']),assetId=id(v.assetId),asset=byId.get(assetId);
  if(!asset||assetKind(asset)!=='video')return fail('A clip refers to a missing local video. Attach its original video first.');
  const inMs=integer(v.inMs,0,asset.durationMs),outMs=integer(v.outMs,0,asset.durationMs);
  if(outMs-inMs<MIN_CLIP_MS)return fail('Every clip needs at least 100 ms of source video.');
  if(typeof v.volume!=='number'||!Number.isFinite(v.volume)||v.volume<0||v.volume>1)return fail('Volume must be between zero and one.');
  return {id:id(v.id),assetId,inMs,outMs,speed:member(v.speed,SPEEDS),volume:v.volume,...(Object.hasOwn(v,'visual')?{visual:validateClipVisual(v.visual)}:{}),...(Object.hasOwn(v,'templateStyle')?{templateStyle:validateTemplateStyle(v.templateStyle)}:{}),...(Object.hasOwn(v,'motionKeys')?{motionKeys:validateMotionKeys(v.motionKeys,.25,3)}:{}),...(Object.hasOwn(v,'crop')?{crop:validateVideoCrop(v.crop)}:{})};
 });
 if(new Set(clips.map(c=>c.id)).size!==clips.length)return fail('Duplicate clip identifiers.');
 const total=clips.reduce((sum,c)=>sum+clipDuration(c),0);
 if(total>MAX_DURATION_MS+1e-8)return fail('Manual projects are limited to 60 seconds.');
 if(!Array.isArray(p.captions)||p.captions.length>MAX_CAPTIONS)return fail('A project supports up to 20 captions.');
 const maxCaption=Math.floor(total+1e-8);
 const captions:Caption[]=p.captions.map(c=>{
  const v=record(c,['id','text','startMs','endMs'],['style']),startMs=integer(v.startMs,0,maxCaption),endMs=integer(v.endMs,0,maxCaption);
  if(endMs-startMs<MIN_CLIP_MS)return fail('Captions need at least 100 ms of output time.');
  return {id:id(v.id),text:captionText(v.text),startMs,endMs,...(Object.hasOwn(v,'style')?{style:validateCaptionStyle(v.style)}:{})};
 }).sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs);
 if(new Set(captions.map(c=>c.id)).size!==captions.length)return fail('Duplicate caption identifiers.');
 for(let i=1;i<captions.length;i++)if(captions[i].startMs<captions[i-1].endMs)return fail('Captions cannot overlap in the single caption lane.');
 const markers=Object.hasOwn(p,'markers')?validateTimelineMarkers(p.markers):undefined;
 const overlays:ImageOverlay[]|undefined=Object.hasOwn(p,'overlays')?validateOverlays(p.overlays,byId,maxCaption):undefined;
 const videoOverlays:VideoOverlay[]|undefined=Object.hasOwn(p,'videoOverlays')?validateVideoOverlays(p.videoOverlays,byId,maxCaption):undefined;
 const audioTracks:AudioTrack[]|undefined=Object.hasOwn(p,'audioTracks')?validateAudioTracks(p.audioTracks,byId,maxCaption):undefined;
 if([...clips,...(overlays??[])].reduce((n,c)=>n+(c.motionKeys?.length??0),0)>MAX_PROJECT_MOTION_KEYS)return fail('A project supports up to 96 motion keyframes.');
 return {version:1,...(p.localExportMode==='offline-timing'?{localExportMode:'offline-timing' as const}:{}),name:sanitizeName(p.name),aspect:member(p.aspect,ASPECTS),clips,captions,
  ...(markers===undefined?{}:{markers}),...(overlays===undefined?{}:{overlays}),...(audioTracks===undefined?{}:{audioTracks}),...(videoOverlays===undefined?{}:{videoOverlays})};
}
/** Markers are absolute authored timeline locations, not source/clip attached.
 * Keep markers beyond a shortened timeline so duration edits do not lose notes.
 * Such markers remain visible in the list but cannot be sought until in range. */
function validateTimelineMarkers(value:unknown):TimelineMarker[]{
 if(!Array.isArray(value)||value.length>MAX_TIMELINE_MARKERS)return fail('A project supports up to 64 timeline markers.');
 const markers:TimelineMarker[]=value.map(raw=>{
  const v=record(raw,['id','atUs'],['label']);
  const label=v.label;
  if(Object.hasOwn(v,'label')&&(typeof label!=='string'||!label.trim()||Array.from(label).length>80||/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/.test(label)))return fail('Marker labels must contain 1–80 printable characters.');
  return {id:id(v.id),atUs:integer(v.atUs,0,MAX_DURATION_MS*1000),...(typeof label==='string'?{label:label.trim()}:{} )};
 }).sort((a,b)=>a.atUs-b.atUs||a.id.localeCompare(b.id));
 if(new Set(markers.map(m=>m.id)).size!==markers.length)return fail('Duplicate timeline marker identifiers.');
 return markers;
}
export function addTimelineMarker(project:Project,positionMs:number,label:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);
 if(!Number.isFinite(positionMs)||!p.clips.length||positionMs<0||positionMs>projectDuration(p)+1e-8)return fail('Place the playhead within the timeline first.');
 if(typeof label!=='string')return fail('Invalid marker label.');
 const marker:TimelineMarker={id:newId(),atUs:Math.round(positionMs*1000),...(label.trim()?{label:label.trim()}:{})};
 return validateProject({...p,markers:[...(p.markers??[]),marker]},assets);
}
export function removeTimelineMarker(project:Project,markerId:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);
 if(!p.markers?.some(m=>m.id===markerId))return fail('Timeline marker no longer exists.');
 return validateProject({...p,markers:p.markers.filter(m=>m.id!==markerId)},assets);
}
/** Array order is the image compositing order. Independent elements may
 * overlap each other, but they must fit on the base video sequence. */
/** Optional flags are absent in legacy records and canonicalize false to
 * absence. Locks protect edits, not visibility/mute toggles or explicit undo. */
function layerFlag(value:Record<string,unknown>,key:'locked'|'hidden'|'muted'):boolean{
 if(!Object.hasOwn(value,key))return false;
 if(typeof value[key]!=='boolean')return fail('Invalid independent layer flag.');
 return value[key]===true;
}
function assertLayerUnlocked(layer?:{locked?:boolean}){if(layer?.locked)return fail('Unlock this layer before editing it.')}
function preserveLayerFlags<T extends {locked?:boolean;hidden?:boolean;muted?:boolean}>(next:T,previous?:T):T{
 if(!previous)return next;
 assertLayerUnlocked(previous);
 const result={...next};delete result.locked;delete result.hidden;delete result.muted;
 if(previous.hidden)result.hidden=true;if(previous.muted)result.muted=true;
 return result;
}
export type IndependentLayerKind='image'|'video'|'audio';
export type IndependentLayerFlag='locked'|'hidden'|'muted';
export function setIndependentLayerFlag(project:Project,kind:IndependentLayerKind,layerId:string,flag:IndependentLayerFlag,value:boolean,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);
 if(!['image','video','audio'].includes(kind)||typeof value!=='boolean'||flag!=='locked'&&flag!==(kind==='audio'?'muted':'hidden'))return fail('Invalid independent layer control.');
 const key=kind==='image'?'overlays':kind==='video'?'videoOverlays':'audioTracks',layers=p[key]??[];
 if(!layers.some(t=>t.id===layerId))return fail('The independent layer no longer exists.');
 return validateProject({...p,[key]:layers.map(t=>{if(t.id!==layerId)return t;const next={...t};if(value)Object.assign(next,{[flag]:true});else delete (next as Record<string,unknown>)[flag];return next})},assets);
}
/** Image compositing order follows array order. Swaps cannot cross a locked
 * layer, and never move the V2 base/CC/audio lanes or alter timing. */
export function moveImageOverlayStack(project:Project,layerId:string,direction:-1|1,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),layers=[...(p.overlays??[])],index=layers.findIndex(t=>t.id===layerId);
 if(index<0||![-1,1].includes(direction))return fail('Invalid image stack move.');
 assertLayerUnlocked(layers[index]);const target=index+direction;if(target<0||target>=layers.length)return p;
 assertLayerUnlocked(layers[target]);
 [layers[index],layers[target]]=[layers[target],layers[index]];
 return validateProject({...p,overlays:layers},assets);
}
function validateOverlays(value:unknown,byId:Map<string,AssetMetadata>,limit:number):ImageOverlay[]{
 if(!Array.isArray(value)||value.length>MAX_IMAGE_OVERLAYS)return fail('A project supports up to four image overlays.');
 const used=new Set<string>();let pixels=0;
 const overlays=value.map(o=>{
  const v=record(o,['id','assetId','startMs','endMs'],['visual','crop','motionKeys','hidden','locked']),assetId=id(v.assetId),asset=byId.get(assetId);
  if(!asset||assetKind(asset)!=='image')return fail('An overlay requires an attached local image.');
  if(!used.has(assetId)){used.add(assetId);pixels+=asset.width*asset.height;}
  const startMs=integer(v.startMs,0,limit),endMs=integer(v.endMs,0,limit);
  if(endMs-startMs<MIN_CLIP_MS)return fail('Image overlays need at least 100 ms of output time.');
  return {id:id(v.id),assetId,startMs,endMs,...(Object.hasOwn(v,'visual')?{visual:validateImageOverlayVisual(v.visual)}:{}),...(Object.hasOwn(v,'crop')?{crop:validateImageCrop(v.crop)}:{}),...(Object.hasOwn(v,'motionKeys')?{motionKeys:validateMotionKeys(v.motionKeys,MIN_IMAGE_OVERLAY_SCALE,MAX_IMAGE_OVERLAY_SCALE)}:{}),...(layerFlag(v,'hidden')?{hidden:true}:{}),...(layerFlag(v,'locked')?{locked:true}:{})};
 });
 if(pixels>MAX_USED_IMAGE_PIXELS)return fail('Used image sources exceed the 16-million-pixel rendering budget.');
 if(new Set(overlays.map(o=>o.id)).size!==overlays.length)return fail('Duplicate image overlay identifiers.');
 return overlays;
}
function validateVideoOverlays(value:unknown,byId:Map<string,AssetMetadata>,limit:number):VideoOverlay[]{
 if(!Array.isArray(value)||value.length>MAX_VIDEO_OVERLAYS)return fail('A project supports one independent video overlay.');
 return value.map(o=>{
  const v=record(o,['id','assetId','startMs','inMs','outMs'],['visual','hidden','locked','crop','chromaKey']),assetId=id(v.assetId),asset=byId.get(assetId);
  if(!asset||assetKind(asset)!=='video')return fail('Video overlay requires an attached local video.');
  const startMs=integer(v.startMs,0,limit),inMs=integer(v.inMs,0,asset.durationMs),outMs=integer(v.outMs,0,asset.durationMs),span=outMs-inMs;
  if(span<MIN_CLIP_MS||span>MAX_VIDEO_OVERLAY_MS||startMs+span>limit)return fail('Video overlay must span 0.1–6 seconds within the base video timeline.');
  return {id:id(v.id),assetId,startMs,inMs,outMs,...(Object.hasOwn(v,'chromaKey')?{chromaKey:validateChromaKey(v.chromaKey)}:{}),...(Object.hasOwn(v,'crop')?{crop:validateVideoCrop(v.crop)}:{}),...(Object.hasOwn(v,'visual')?{visual:validateClipVisual(v.visual)}:{}),...(layerFlag(v,'hidden')?{hidden:true}:{}),...(layerFlag(v,'locked')?{locked:true}:{})};
 });
}
export function upsertVideoOverlay(project:Project,layer:VideoOverlay,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),layers=p.videoOverlays??[],previous=layers.find(o=>o.id===layer.id),next=preserveLayerFlags({...layer,...(previous?.visual&&!Object.hasOwn(layer,'visual')?{visual:previous.visual}:{}),...(previous?.crop&&!Object.hasOwn(layer,'crop')?{crop:previous.crop}:{}),...(previous?.chromaKey&&!Object.hasOwn(layer,'chromaKey')?{chromaKey:previous.chromaKey}:{})},previous);
 return validateProject({...p,videoOverlays:previous?layers.map(o=>o.id===layer.id?next:o):[...layers,next]},assets);
}
export function updateVideoOverlayChromaKey(project:Project,layerId:string,key:ChromaKey|null,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),layer=p.videoOverlays?.find(o=>o.id===layerId);
 if(!layer)return fail('Video overlay is no longer on the timeline.');
 assertLayerUnlocked(layer);
 const {chromaKey:_,...rest}=layer,next=key===null?rest:{...rest,chromaKey:validateChromaKey(key)};
 return validateProject({...p,videoOverlays:p.videoOverlays?.map(o=>o.id===layerId?next:o)},assets);
}
/** Cropping is static source geometry, independent of timing or motion keys. */
export function updateVideoOverlayCrop(project:Project,layerId:string,crop:ImageCrop|null,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),layer=p.videoOverlays?.find(o=>o.id===layerId);
 if(!layer)return fail('Video overlay is no longer on the timeline.');
 assertLayerUnlocked(layer);
 const {crop:_,...rest}=layer,next=crop===null?rest:{...rest,crop:validateVideoCrop(crop)};
 return validateProject({...p,videoOverlays:p.videoOverlays?.map(o=>o.id===layerId?next:o)},assets);
}
export function removeVideoOverlay(project:Project,layerId:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);
 assertLayerUnlocked(p.videoOverlays?.find(o=>o.id===layerId));
 return validateProject({...p,videoOverlays:(p.videoOverlays??[]).filter(o=>o.id!==layerId)},assets);
}
export function moveVideoOverlay(project:Project,layerId:string,startMs:number,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),layer=p.videoOverlays?.find(o=>o.id===layerId);
 if(!layer)return fail('Video overlay is no longer on the timeline.');
 if(!Number.isFinite(startMs))return fail('Invalid video overlay position.');
 return upsertVideoOverlay(p,{...layer,startMs:Math.max(0,Math.min(Math.floor(projectDuration(p)+1e-8)-videoOverlayDuration(layer),Math.round(startMs)))},assets);
}
function validateAudioTracks(value:unknown,byId:Map<string,AssetMetadata>,limit:number):AudioTrack[]{
 if(!Array.isArray(value)||value.length>MAX_AUDIO_TRACKS)return fail('A project supports up to four independent audio clips.');
 const used=new Set<string>();let sourceMs=0;
 const tracks=value.map(t=>{
  const v=record(t,['id','assetId','startMs','inMs','outMs','volume','fadeInMs','fadeOutMs'],['outputDurationMs','muted','locked','volumeKeys']),assetId=id(v.assetId),asset=byId.get(assetId);
  if(!asset||assetKind(asset)!=='audio')return fail('An independent audio clip requires an attached local sound.');
  if(!used.has(assetId)){used.add(assetId);sourceMs+=asset.durationMs;}
  const startMs=integer(v.startMs,0,limit),inMs=integer(v.inMs,0,asset.durationMs),outMs=integer(v.outMs,0,asset.durationMs);
  const span=outMs-inMs;
  const duration=Object.hasOwn(v,'outputDurationMs')?integer(v.outputDurationMs,MIN_CLIP_MS,MAX_DURATION_MS):span;
  if(span<MIN_CLIP_MS||duration<MIN_CLIP_MS||startMs+duration>limit)return fail('Audio clips need at least 100 ms and must fit inside the video timeline.');
  if(span/duration<MIN_AUDIO_TRACK_RATE||span/duration>MAX_AUDIO_TRACK_RATE)return fail('Audio stretch rate must be between 0.25× and 4×.');
  const fadeInMs=integer(v.fadeInMs,0,duration),fadeOutMs=integer(v.fadeOutMs,0,duration);
  if(fadeInMs+fadeOutMs>duration)return fail('Audio fades cannot overlap or exceed the audio clip.');
  if(typeof v.volume!=='number'||!Number.isFinite(v.volume)||v.volume<0||v.volume>MAX_AUDIO_TRACK_VOLUME)return fail('Audio volume must be between zero and two (0–200%).');
  const volumeKeys=Object.hasOwn(v,'volumeKeys')?validateAudioVolumeKeys(v.volumeKeys):[];
  return {id:id(v.id),assetId,startMs,inMs,outMs,volume:v.volume,fadeInMs,fadeOutMs,...(volumeKeys.length?{volumeKeys}:{}),...(Object.hasOwn(v,'outputDurationMs')?{outputDurationMs:duration}:{}),...(layerFlag(v,'muted')?{muted:true}:{}),...(layerFlag(v,'locked')?{locked:true}:{})};
 });
 if(sourceMs>MAX_USED_AUDIO_SOURCE_MS)return fail('Used audio sources exceed the three-minute decoded-source budget.');
 if(new Set(tracks.map(t=>t.id)).size!==tracks.length)return fail('Duplicate independent audio identifiers.');
 return tracks;
}
export function parseProjectJson(text:string,assets:readonly AssetMetadata[]):Project{
 if(typeof text!=='string'||text.length>64_000)return fail('Project JSON is limited to 64 KB.');
 let value:unknown;try{value=JSON.parse(text)}catch{return fail('Invalid local project JSON.')}
 return validateProject(value,assets);
}
export function locatePlayhead(project:Project,ms:number):Located|null{
 if(!project.clips.length||!Number.isFinite(ms))return null;
 const time=Math.max(0,Math.min(ms,projectDuration(project)));let startMs=0;
 for(let index=0;index<project.clips.length;index++){
  const clip=project.clips[index],endMs=startMs+clipDuration(clip);
  if(time<endMs||index===project.clips.length-1)return {clip,index,startMs,endMs,sourceMs:Math.min(clip.outMs,clip.inMs+Math.max(0,time-startMs)*clip.speed)};
  startMs=endMs;
 }
 return null;
}
function clipIndex(project:Project,clipId:string){
 const i=project.clips.findIndex(c=>c.id===clipId);if(i<0)return fail('Clip is no longer on the timeline.');return i;
}
/** Caption lane is independent output time. Shrinking the sequence clamps or removes out-of-range captions. */
function changeClips(project:Project,clips:Clip[],assets:readonly AssetMetadata[]):Project{
 const next={...project,clips},end=Math.floor(projectDuration(next)+1e-8);
 if(project.overlays?.some(o=>o.endMs>end)||project.audioTracks?.some(t=>t.startMs+audioTrackDuration(t)>end)||project.videoOverlays?.some(t=>t.startMs+videoOverlayDuration(t)>end))
  return fail('Trim or remove the image/audio tracks or video overlay that extend past the new video end first.');
 const captions=project.captions.map(c=>({...c,endMs:Math.min(c.endMs,end)})).filter(c=>c.endMs-c.startMs>=MIN_CLIP_MS);
 return validateProject({...next,captions},assets);
}
export function appendClip(project:Project,assetId:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),asset=assets.find(a=>a.id===assetId);
 if(!asset||assetKind(asset)!=='video')return fail('Select a local video first.');
 const remaining=Math.floor(MAX_DURATION_MS-projectDuration(p)+1e-8);
 if(remaining<MIN_CLIP_MS)return fail('The timeline has reached its 60-second limit. Trim or remove a clip first.');
 const outMs=Math.min(asset.durationMs,remaining);
 return changeClips(p,[...p.clips,{id:newId(),assetId,inMs:0,outMs,speed:1,volume:1}],assets);
}
export function trimClip(project:Project,clipId:string,inMs:number,outMs:number,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),i=clipIndex(p,clipId);
 if(!Number.isSafeInteger(inMs)||!Number.isSafeInteger(outMs)||outMs-inMs<MIN_CLIP_MS)return fail('A trim needs at least 100 ms of source video.');
 const clips=p.clips.map((c,n)=>n===i?{...c,inMs,outMs}:c);
 return changeClips(p,clips,assets);
}
export function splitClip(project:Project,clipId:string,globalTimelineMs:number,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),i=clipIndex(p,clipId),c=p.clips[i];
 if(!Number.isFinite(globalTimelineMs))return fail('Invalid split position.');
 const start=p.clips.slice(0,i).reduce((sum,x)=>sum+clipDuration(x),0);
 const source=Math.round(c.inMs+(globalTimelineMs-start)*c.speed);
 if(source-c.inMs<MIN_CLIP_MS||c.outMs-source<MIN_CLIP_MS)return fail('Move the playhead inside the clip, leaving 100 ms of source on both sides.');
 // Retain only the original outer transitions, not a new effect on a split.
 const [leftMotion,rightMotion]=splitMotionKeys(c.motionKeys,c.visual??DEFAULT_CLIP_VISUAL,(source-c.inMs)/c.speed,clipDuration(c));
 const left:Clip={...c,outMs:source,...(c.templateStyle?{templateStyle:{...c.templateStyle,transitionOut:'cut'}}:{}),...(leftMotion?{motionKeys:leftMotion}:{})};
 const right:Clip={...c,id:newId(),inMs:source,...(c.templateStyle?{templateStyle:{...c.templateStyle,transitionIn:'cut'}}:{}),...(rightMotion?{motionKeys:rightMotion}:{})};
 const clips=[...p.clips.slice(0,i),left,right,...p.clips.slice(i+1)];
 return changeClips(p,clips,assets);
}
export function moveClip(project:Project,clipId:string,toIndex:number,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),i=clipIndex(p,clipId);
 integer(toIndex,0,p.clips.length-1);
 const clips=[...p.clips],[c]=clips.splice(i,1);clips.splice(toIndex,0,c);
 return changeClips(p,clips,assets);
}
export function removeClip(project:Project,clipId:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);clipIndex(p,clipId);
 return changeClips(p,p.clips.filter(c=>c.id!==clipId),assets);
}
export function updateClip(project:Project,clipId:string,patch:{speed?:Speed;volume?:number},assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),i=clipIndex(p,clipId);
 if(!patch||Object.keys(patch).some(k=>k!=='speed'&&k!=='volume'))return fail('Unsupported clip adjustment.');
 return changeClips(p,p.clips.map((c,n)=>n===i?{...c,...(patch.speed===undefined?{}:{speed:patch.speed}),...(patch.volume===undefined?{}:{volume:patch.volume})}:c),assets);
}
export function updateClipCrop(project:Project,clipId:string,crop:ImageCrop|null,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),i=clipIndex(p,clipId),{crop:_,...rest}=p.clips[i],next=crop===null?rest:{...rest,crop:validateVideoCrop(crop)};
 return validateProject({...p,clips:p.clips.map((c,n)=>n===i?next:c)},assets);
}
export function updateClipVisual(project:Project,clipId:string,patch:Partial<ClipVisual>,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),i=clipIndex(p,clipId);
 const visual=validateClipVisual({...DEFAULT_CLIP_VISUAL,...p.clips[i].visual,...visualPatch(patch,DEFAULT_CLIP_VISUAL)});
 return changeClips(p,p.clips.map((c,n)=>n===i?{...c,visual}:c),assets);
}
export function updateClipTemplateStyle(project:Project,clipId:string,patch:Partial<TemplateStyle>,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),i=clipIndex(p,clipId);
 const templateStyle=validateTemplateStyle({...DEFAULT_TEMPLATE_STYLE,...p.clips[i].templateStyle,...visualPatch(patch,DEFAULT_TEMPLATE_STYLE)});
 return changeClips(p,p.clips.map((c,n)=>n===i?{...c,templateStyle}:c),assets);
}
export function clearClipTemplateStyle(project:Project,clipId:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),i=clipIndex(p,clipId);
 return changeClips(p,p.clips.map((c,n)=>{if(n!==i)return c;const {templateStyle:_,...rest}=c;return rest}),assets);
}
export function upsertCaption(project:Project,caption:Caption,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);
 const previous=p.captions.find(c=>c.id===caption.id);
 // Editing timing or text with the legacy caption interface preserves style.
 const next=previous?.style&&!Object.hasOwn(caption,'style')?{...caption,style:previous.style}:caption;
 return validateProject({...p,captions:[...p.captions.filter(c=>c.id!==caption.id),next]},assets);
}
export function updateCaptionStyle(project:Project,captionId:string,patch:Partial<CaptionStyle>,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),caption=p.captions.find(c=>c.id===captionId);
 if(!caption)return fail('Caption is no longer on the timeline.');
 const style=validateCaptionStyle({...DEFAULT_CAPTION_STYLE,...caption.style,...visualPatch(patch,{...DEFAULT_CAPTION_STYLE,...DEFAULT_CAPTION_EXTRAS})});
 return upsertCaption(p,{...caption,style},assets);
}
export function removeCaption(project:Project,captionId:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);
 return validateProject({...p,captions:p.captions.filter(c=>c.id!==captionId)},assets);
}

/** Upsert only replaces an existing item with the same ID, keeping stack
 * order and existing visual adjustments unless explicitly changed. */
export function upsertImageOverlay(project:Project,overlay:ImageOverlay,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),overlays=p.overlays??[],previous=overlays.find(o=>o.id===overlay.id);
 const next=preserveLayerFlags({...overlay,...(previous?.visual&&!Object.hasOwn(overlay,'visual')?{visual:previous.visual}:{}),...(previous?.crop&&!Object.hasOwn(overlay,'crop')?{crop:previous.crop}:{}),...(previous?.motionKeys&&!Object.hasOwn(overlay,'motionKeys')?{motionKeys:previous.motionKeys}:{})},previous);
 return validateProject({...p,overlays:previous?overlays.map(o=>o.id===overlay.id?next:o):[...overlays,next]},assets);
}
/** A still has no source trim: extend or shorten its output interval without
 * touching its source, visual properties, compositing order or other tracks. */
function imageOverlayContext(project:Project,overlayId:string,assets:readonly AssetMetadata[]){
 const p=validateProject(project,assets),overlay=p.overlays?.find(o=>o.id===overlayId);
 if(!overlay)return fail('Image overlay is no longer on the timeline.');
 return {p,overlay,limit:Math.floor(projectDuration(p)+1e-8)};
}
function imagePosition(value:number):number{
 if(!Number.isFinite(value))return fail('Invalid image edit position.');
 return Math.round(value);
}
export function moveImageOverlay(project:Project,overlayId:string,startMs:number,assets:readonly AssetMetadata[]):Project{
 const {p,overlay,limit}=imageOverlayContext(project,overlayId,assets),length=overlay.endMs-overlay.startMs;
 const start=Math.max(0,Math.min(limit-length,imagePosition(startMs)));
 return upsertImageOverlay(p,{...overlay,startMs:start,endMs:start+length},assets);
}
export function nudgeImageOverlay(project:Project,overlayId:string,deltaMs:number,assets:readonly AssetMetadata[]):Project{
 const {p,overlay}=imageOverlayContext(project,overlayId,assets);
 return moveImageOverlay(p,overlayId,overlay.startMs+imagePosition(deltaMs),assets);
}
export function resizeImageOverlayEdge(project:Project,overlayId:string,edge:'start'|'end',timelineMs:number,assets:readonly AssetMetadata[]):Project{
 const {p,overlay,limit}=imageOverlayContext(project,overlayId,assets),position=imagePosition(timelineMs);
 if(edge!=='start'&&edge!=='end')return fail('Invalid image edit edge.');
 const next=edge==='start'?{...overlay,startMs:Math.max(0,Math.min(overlay.endMs-MIN_CLIP_MS,position))}:{...overlay,endMs:Math.max(overlay.startMs+MIN_CLIP_MS,Math.min(limit,position))};
 return upsertImageOverlay(p,next,assets);
}
export function updateImageOverlayVisual(project:Project,overlayId:string,patch:Partial<ClipVisual>,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),overlay=p.overlays?.find(o=>o.id===overlayId);
 if(!overlay)return fail('Image overlay is no longer on the timeline.');
 const visual=validateImageOverlayVisual({...DEFAULT_CLIP_VISUAL,...overlay.visual,...visualPatch(patch,DEFAULT_CLIP_VISUAL)});
 return upsertImageOverlay(p,{...overlay,visual},assets);
}
/** Motion is attached to layer-relative output ticks. Trims, speed changes,
 * and overlay edge resizing proportionally retime authored keys; moves do
 * not. Splitting uses a boundary pose and normalized partial ease curves. */
export type MotionLayerKind='video'|'image';
function motionLayer(project:Project,kind:MotionLayerKind,layerId:string,assets:readonly AssetMetadata[]){
 const p=validateProject(project,assets);
 if(kind!=='video'&&kind!=='image')return fail('Unsupported motion layer.');
 const layer=kind==='video'?p.clips.find(c=>c.id===layerId):p.overlays?.find(o=>o.id===layerId);
 if(!layer)return fail('The motion layer no longer exists.');
 if('endMs'in layer)assertLayerUnlocked(layer);
 return {p,layer,duration:'speed' in layer?clipDuration(layer):layer.endMs-layer.startMs};
}
function replaceMotionLayer(p:Project,kind:MotionLayerKind,id:string,layer:Clip|ImageOverlay,assets:readonly AssetMetadata[]):Project{
 return validateProject(kind==='video'?{...p,clips:p.clips.map(c=>c.id===id?layer:c)}:{...p,overlays:p.overlays?.map(o=>o.id===id?layer:o)},assets);
}
export function upsertMotionKey(project:Project,kind:MotionLayerKind,layerId:string,key:MotionKeyframe,assets:readonly AssetMetadata[],previousAt?:number):Project{
 const {p,layer}=motionLayer(project,kind,layerId,assets),keys=layer.motionKeys??[];
 if(previousAt!==undefined&&!keys.some(k=>k.at===previousAt))return fail('Motion keyframe is no longer on the layer.');
 if(previousAt!==undefined&&previousAt!==key.at&&keys.some(k=>k.at===key.at))return fail('Another keyframe already uses that time.');
 const next=[...keys.filter(k=>k.at!==key.at&&k.at!==previousAt),key].sort((a,b)=>a.at-b.at);
 return replaceMotionLayer(p,kind,layerId,{...layer,motionKeys:next},assets);
}
export function removeMotionKey(project:Project,kind:MotionLayerKind,layerId:string,at:number,assets:readonly AssetMetadata[]):Project{
 const {p,layer}=motionLayer(project,kind,layerId,assets),{motionKeys,...rest}=layer;
 if(!motionKeys?.some(k=>k.at===at))return fail('Motion keyframe is no longer on the layer.');
 const next=motionKeys.filter(k=>k.at!==at);
 return replaceMotionLayer(p,kind,layerId,{...rest,...(next.length?{motionKeys:next}:{})},assets);
}
export function clearMotionKeys(project:Project,kind:MotionLayerKind,layerId:string,assets:readonly AssetMetadata[]):Project{
 const {p,layer}=motionLayer(project,kind,layerId,assets),{motionKeys:_,...rest}=layer;
 return replaceMotionLayer(p,kind,layerId,rest,assets);
}
/** Inspector and canvas transform edits author a key at the playhead when
 * the layer already has motion keys. Static layers retain legacy behavior.
 * Non-keyed fit/color fields remain static, and a mixed patch is one edit. */
export function editMotionVisualAt(project:Project,kind:MotionLayerKind,layerId:string,elapsedMs:number,patch:Partial<ClipVisual>,assets:readonly AssetMetadata[]):Project{
 const {p,layer,duration}=motionLayer(project,kind,layerId,assets),raw=visualPatch(patch,DEFAULT_CLIP_VISUAL);
 const animated=layer.motionKeys?.length&&MOTION_FIELDS.some(k=>Object.hasOwn(raw,k));
 if(!animated)return kind==='video'?updateClipVisual(p,layerId,raw,assets):updateImageOverlayVisual(p,layerId,raw,assets);
 if(!Number.isFinite(elapsedMs)||elapsedMs<-.001||elapsedMs>duration+.001)return fail('Move the playhead inside the animated layer.');
 const base=layer.visual??DEFAULT_CLIP_VISUAL,at=motionTick(elapsedMs,duration),existing=layer.motionKeys?.find(k=>k.at===at);
 const pose=motionTransformAt(layer.motionKeys,base,elapsedMs,duration);
 const staticPatch=Object.fromEntries(Object.entries(raw).filter(([k])=>!(MOTION_FIELDS as readonly string[]).includes(k))) as Partial<ClipVisual>;
 const motionPatch=Object.fromEntries(Object.entries(raw).filter(([k])=>(MOTION_FIELDS as readonly string[]).includes(k))) as Partial<ClipVisual>;
 const visual=kind==='video'?validateClipVisual({...base,...staticPatch}):validateImageOverlayVisual({...base,...staticPatch});
 const key:MotionKeyframe={...pose,...motionPatch,at,easing:existing?.easing??'linear',...(existing?.easeFrom!==undefined?{easeFrom:existing.easeFrom,easeTo:existing.easeTo}:{})};
 const motionKeys=[...(layer.motionKeys??[]).filter(k=>k.at!==at),key].sort((a,b)=>a.at-b.at);
 return replaceMotionLayer(p,kind,layerId,{...layer,visual,motionKeys},assets);
}
export function removeImageOverlay(project:Project,overlayId:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);
 assertLayerUnlocked(p.overlays?.find(o=>o.id===overlayId));
 return validateProject({...p,overlays:(p.overlays??[]).filter(o=>o.id!==overlayId)},assets);
}
export function upsertAudioTrack(project:Project,track:AudioTrack,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets),tracks=p.audioTracks??[],previous=tracks.find(t=>t.id===track.id),next=preserveLayerFlags(previous?.volumeKeys&&!Object.hasOwn(track,'volumeKeys')?{...track,volumeKeys:previous.volumeKeys}:track,previous);
 return validateProject({...p,audioTracks:previous?tracks.map(t=>t.id===track.id?next:t):[...tracks,next]},assets);
}
function audioKeyContext(project:Project,trackId:string,assets:readonly AssetMetadata[]){
 const p=validateProject(project,assets),track=p.audioTracks?.find(t=>t.id===trackId);
 if(!track)return fail('The audio layer no longer exists.');
 assertLayerUnlocked(track);return {p,track};
}
function replaceAudioVolumeKeys(p:Project,track:AudioTrack,keys:AudioVolumeKey[],assets:readonly AssetMetadata[]):Project{
 const {volumeKeys:_,...rest}=track;
 return validateProject({...p,audioTracks:p.audioTracks?.map(t=>t.id===track.id?{...rest,...(keys.length?{volumeKeys:keys}:{})}:t)},assets);
}
export function upsertAudioVolumeKey(project:Project,trackId:string,key:AudioVolumeKey,assets:readonly AssetMetadata[],previousAt?:number):Project{
 const {p,track}=audioKeyContext(project,trackId,assets),safe=validateAudioVolumeKey(key),keys=track.volumeKeys??[];
 if(previousAt!==undefined&&!keys.some(k=>k.at===previousAt))return fail('The audio volume key no longer exists.');
 if(previousAt!==undefined&&previousAt!==safe.at&&keys.some(k=>k.at===safe.at))return fail('Another audio volume key already uses that time.');
 return replaceAudioVolumeKeys(p,track,[...keys.filter(k=>k.at!==safe.at&&k.at!==previousAt),safe],assets);
}
export function removeAudioVolumeKey(project:Project,trackId:string,at:number,assets:readonly AssetMetadata[]):Project{
 const {p,track}=audioKeyContext(project,trackId,assets);
 if(!track.volumeKeys?.some(k=>k.at===at))return fail('The audio volume key no longer exists.');
 return replaceAudioVolumeKeys(p,track,track.volumeKeys.filter(k=>k.at!==at),assets);
}
export function clearAudioVolumeKeys(project:Project,trackId:string,assets:readonly AssetMetadata[]):Project{
 const {p,track}=audioKeyContext(project,trackId,assets);
 return replaceAudioVolumeKeys(p,track,[],assets);
}
export function editAudioVolumeAt(project:Project,trackId:string,elapsedMs:number,volume:number,assets:readonly AssetMetadata[]):Project{
 const {p,track}=audioKeyContext(project,trackId,assets);
 if(!track.volumeKeys?.length)return upsertAudioTrack(p,{...track,volume},assets);
 return upsertAudioVolumeKey(p,trackId,{at:audioVolumeTick(elapsedMs,audioTrackDuration(track)),volume},assets);
}
export function removeAudioTrack(project:Project,trackId:string,assets:readonly AssetMetadata[]):Project{
 const p=validateProject(project,assets);
 assertLayerUnlocked(p.audioTracks?.find(t=>t.id===trackId));
 return validateProject({...p,audioTracks:(p.audioTracks??[]).filter(t=>t.id!==trackId)},assets);
}

/** Direct manipulation uses the committed project as its immutable baseline.
 * The caller may evaluate a gesture repeatedly and commit only its final result.
 */
function audioTrackContext(project:Project,trackId:string,assets:readonly AssetMetadata[]){
 const p=validateProject(project,assets),track=p.audioTracks?.find(t=>t.id===trackId);
 if(!track)return fail('Audio clip is no longer on the timeline.');
 const asset=assets.find(a=>a.id===track.assetId)!;
 return {p,track,asset,limit:Math.floor(projectDuration(p)+1e-8),duration:audioTrackDuration(track)};
}
function finiteRounded(value:number):number{
 if(!Number.isFinite(value))return fail('Invalid audio edit position.');
 return Math.round(value);
}
function clamp(value:number,min:number,max:number):number{return Math.max(min,Math.min(max,value))}
function audioWithDuration(track:AudioTrack,duration:number):AudioTrack{
 // Preserve prior explicit duration when no stretch is implied; ordinary
 // legacy trims stay canonical without the new field.
 const result={...track};
 if(duration!==track.outMs-track.inMs||Object.hasOwn(track,'outputDurationMs'))result.outputDurationMs=duration;
 else delete result.outputDurationMs;
 const sum=track.fadeInMs+track.fadeOutMs;
 if(sum>duration){
  result.fadeInMs=Math.round(track.fadeInMs*duration/sum);
  result.fadeOutMs=duration-result.fadeInMs;
 }
 return result;
}
export function moveAudioTrack(project:Project,trackId:string,startMs:number,assets:readonly AssetMetadata[]):Project{
 const {p,track,limit,duration}=audioTrackContext(project,trackId,assets);
 return upsertAudioTrack(p,{...track,startMs:clamp(finiteRounded(startMs),0,limit-duration)},assets);
}
export function nudgeAudioTrack(project:Project,trackId:string,deltaMs:number,assets:readonly AssetMetadata[]):Project{
 const {p,track}=audioTrackContext(project,trackId,assets);
 return moveAudioTrack(p,trackId,track.startMs+finiteRounded(deltaMs),assets);
}
export type AudioEdge='start'|'end';
function audioEdgeBounds(edge:AudioEdge,start:number,end:number,limit:number,timelineMs:number){
 if(edge!=='start'&&edge!=='end')return fail('Invalid audio edit edge.');
 const position=finiteRounded(timelineMs);
 return edge==='start'?{wanted:end-position,available:end}:{wanted:position-start,available:limit-start};
}
/** Trim and extend into available source, preserving the opposite edge and
 * playback rate to integer millisecond resolution. */
export function trimAudioTrackEdge(project:Project,trackId:string,edge:AudioEdge,timelineMs:number,assets:readonly AssetMetadata[]):Project{
 const {p,track,asset,limit,duration}=audioTrackContext(project,trackId,assets);
 const end=track.startMs+duration,{wanted,available}=audioEdgeBounds(edge,track.startMs,end,limit,timelineMs);
 const rate=audioTrackRate(track),sourceAvailable=edge==='start'?track.outMs:asset.durationMs-track.inMs;
 const minDuration=Math.max(MIN_CLIP_MS,Math.ceil(MIN_CLIP_MS/rate));
 const maxDuration=Math.min(available,Math.floor(sourceAvailable/rate+1e-8));
 // The original track is always a feasible candidate, even at a fractional rate.
 const nextDuration=clamp(wanted,Math.min(minDuration,duration),Math.max(maxDuration,duration));
 const sourceSpan=clamp(Math.round(nextDuration*rate),Math.max(MIN_CLIP_MS,Math.ceil(nextDuration*MIN_AUDIO_TRACK_RATE)),Math.min(sourceAvailable,Math.floor(nextDuration*MAX_AUDIO_TRACK_RATE)));
 const trimmed=edge==='start'?{...track,startMs:end-nextDuration,inMs:track.outMs-sourceSpan}:{...track,outMs:track.inMs+sourceSpan};
 return upsertAudioTrack(p,audioWithDuration(trimmed,nextDuration),assets);
}
/** Stretch changes output length but retains exactly the same source in/out.
 * Resampling changes pitch; this is not pitch-preserving time stretching. */
export function stretchAudioTrackEdge(project:Project,trackId:string,edge:AudioEdge,timelineMs:number,assets:readonly AssetMetadata[]):Project{
 const {p,track,limit,duration}=audioTrackContext(project,trackId,assets);
 const end=track.startMs+duration,{wanted,available}=audioEdgeBounds(edge,track.startMs,end,limit,timelineMs);
 const span=track.outMs-track.inMs;
 const minDuration=Math.max(MIN_CLIP_MS,Math.ceil(span/MAX_AUDIO_TRACK_RATE));
 const maxDuration=Math.min(available,Math.floor(span/MIN_AUDIO_TRACK_RATE));
 const nextDuration=clamp(wanted,minDuration,maxDuration);
 return upsertAudioTrack(p,audioWithDuration({...track,startMs:edge==='start'?end-nextDuration:track.startMs},nextDuration),assets);
}
