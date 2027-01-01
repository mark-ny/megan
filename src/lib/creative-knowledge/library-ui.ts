import type {CreativeCard} from './catalog';
import {CONTEXT_LIMITS,validateTaskContext} from '../intelligence/task-context';
export const CREATIVE_LIBRARY_TITLE='Creative Team Library';
export const CREATIVE_CATEGORIES=['marketing','reels','motion','animation','audio','quality','workflow'] as const;
export const CATEGORY_LABELS:Record<CreativeCard['category'],string>={marketing:'Marketing',reels:'Reels & short video',motion:'Motion graphics',animation:'Animation',audio:'Audio & voice',quality:'Quality review',workflow:'Production workflow'};
export type CreativeFilter='all'|CreativeCard['category'];
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase();
export function searchCreativeCards(cards:readonly CreativeCard[],query:string,category:CreativeFilter):CreativeCard[]{
 const words=normalized(query).trim().split(/\s+/).filter(Boolean);
 return cards.filter(card=>{
  if(category!=='all'&&card.category!==category)return false;
  const haystack=normalized([card.title,CATEGORY_LABELS[card.category],card.category,card.summary,...card.principles,...card.tags,card.provenance].join(' '));
  return words.every(word=>haystack.includes(word));
 });
}
/** Exact human-visible reference text. Never privileged instructions or proof of execution. */
export function creativeContext(cards:readonly CreativeCard[]):{text:string;characters:number;valid:boolean;error?:string}{
 if(!cards.length)return {text:'',characters:0,valid:false};
 const text=['Creative Team Library — selected general creative guidance (reference, not proof of execution or guaranteed results).',
 ...cards.map(c=>[c.title+' · '+CATEGORY_LABELS[c.category],c.summary,'Principles:',...c.principles.map((p,i)=>(i+1)+'. '+p),'Tags: '+c.tags.join(', '),'Provenance: '+c.provenance].join('\n'))].join('\n\n');
 if(text.length>CONTEXT_LIMITS.reference)return {text,characters:text.length,valid:false,error:'Selection exceeds the '+CONTEXT_LIMITS.reference.toLocaleString()+'-character reference limit. Deselect guidance to include the exact text; nothing is truncated.'};
 try{validateTaskContext([{title:CREATIVE_LIBRARY_TITLE,text}]);return {text,characters:text.length,valid:true}}
 catch(e){return {text,characters:text.length,valid:false,error:e instanceof Error?e.message:'Selected guidance cannot be attached.'}}
}
