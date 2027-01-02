import {assetKind,type Aspect,type Speed,type AssetMetadata} from '@/lib/manual-editor/timeline';
import {type ReferenceTemplate,type ShotBinding,validateReferenceTemplate} from '@/lib/reference-template/model';
export const replacementKind=(asset:AssetMetadata)=>assetKind(asset)==='image'?'image':assetKind(asset)==='video'?'video':null;
/** Ordered local slots. Prefer 1x, then slow short footage, then shorten the slot if needed. No external source. */
export function autoBindTemplate(value:ReferenceTemplate,media:readonly AssetMetadata[]):{template:ReferenceTemplate;bindings:ShotBinding[];shortened:number;reused:boolean}{
 const choices=media.filter(m=>replacementKind(m));if(!choices.length)throw Error('Import at least one local replacement image or video.');
 const used=new Map<string,number>();let shortened=0;
 const template=validateReferenceTemplate(value),bindings:ShotBinding[]=[];
 const shots=template.shots.map((shot,i)=>{
  const a=choices[i%choices.length];let durationMs=shot.durationMs,inMs=0,speed:Speed=1;
  if(replacementKind(a)==='video'){
   if(a.durationMs<durationMs){speed=.5;durationMs=Math.min(durationMs,Math.floor(a.durationMs)*2);durationMs-=durationMs%2;if(durationMs<200){speed=1;durationMs=Math.min(100,a.durationMs)}}
   if(durationMs!==shot.durationMs)shortened++;
   const span=durationMs*speed,prior=used.get(a.id)??0;
   inMs=prior+span<=a.durationMs?prior:0;used.set(a.id,inMs+span);
  }
  bindings.push({slotId:shot.id,assetId:a.id,inMs,speed});return {...shot,durationMs};
 });
 return {template:validateReferenceTemplate({...template,shots}),bindings,shortened,reused:choices.length<shots.length};
}
export function aspectLabel(aspect:Aspect){return aspect==='9:16'?'Vertical':aspect==='16:9'?'Landscape':'Square'}
