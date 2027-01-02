import {assetKind,sanitizeName,type AssetMetadata} from './timeline';

export type MediaBinFilter='all'|'video'|'audio'|'image';
export type MediaBinSort='imported'|'name-asc'|'name-desc'|'size-desc';

/** A view only: filtering and sorting never mutate the media or sequence order. */
export function organizeMedia<T extends {meta:AssetMetadata}>(assets:readonly T[],query:string,filter:MediaBinFilter,sort:MediaBinSort):T[]{
 const normalized=query.trim().normalize('NFC').toLowerCase();
 const visible=assets.filter(a=>(filter==='all'||assetKind(a.meta)===filter)&&a.meta.name.normalize('NFC').toLowerCase().includes(normalized));
 const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
 if(sort==='name-asc')visible.sort((a,b)=>collator.compare(a.meta.name,b.meta.name));
 else if(sort==='name-desc')visible.sort((a,b)=>collator.compare(b.meta.name,a.meta.name));
 else if(sort==='size-desc')visible.sort((a,b)=>b.meta.size-a.meta.size);
 return visible;
}

/** A copy stays recognizably named even at the maximum Unicode name length. */
export function duplicateProjectName(name:string,existing:readonly string[]):string{
 const base=sanitizeName(name),taken=new Set(existing.map(n=>n.normalize('NFC').toLowerCase()));
 for(let i=1;;i++){
  const suffix=i===1?' (copy)':` (copy ${i})`;
  const candidate=Array.from(base).slice(0,120-Array.from(suffix).length).join('').trimEnd()+suffix;
  if(!taken.has(candidate.normalize('NFC').toLowerCase()))return candidate;
 }
}
