import {DEFAULT_TEMPLATE_STYLE,newId,type Aspect,type TemplateStyle} from '@/lib/manual-editor/timeline';
import {validateReferenceTemplate,templateDuration,type ReferenceTemplate} from '@/lib/reference-template/model';

export type RecipeOrigin='original'|'blood'|'imported';
export type TemplateCard={id:string;origin:RecipeOrigin;description:string;art:'pulse'|'soft'|'cut';recipe:ReferenceTemplate};
export type SavedTemplate={id:string;origin:RecipeOrigin;recipe:ReferenceTemplate;savedAt:number};
export const MAX_SAVED_TEMPLATES=16;
const KEY='megan.manual.templates.v1.';
const MAX_LIBRARY_BYTES=MAX_SAVED_TEMPLATES*33000;
const base=(style:Partial<TemplateStyle>):TemplateStyle=>({...DEFAULT_TEMPLATE_STYLE,...style});
function original(id:string,title:string,aspect:Aspect,durations:number[],styles:TemplateStyle[],description:string,art:TemplateCard['art']):TemplateCard{
 const total=durations.reduce((a,b)=>a+b,0);let start=0;
 // The legacy portable recipe schema requires timing metadata. For native
 // Megan recipes these are authored slot coordinates, not observed footage.
 const recipe=validateReferenceTemplate({schema:'megan-reference-template-v1',engine:'blood-0.0.30',title,aspect,observed:{durationMs:total,width:aspect==='9:16'?360:640,height:aspect==='9:16'?640:aspect==='1:1'?640:360,samplePeriodMs:250,sampleCount:2},shots:durations.map((durationMs,i)=>{const referenceStartMs=start;start+=durationMs;return {id:'shot-'+String(i+1).padStart(2,'0'),referenceStartMs,referenceEndMs:start,durationMs,boundaryStrength:i===0?null:1,motionChange:0,style:styles[i]}})});
 return {id,origin:'original',description,art,recipe};
}
export const ORIGINAL_TEMPLATES:readonly TemplateCard[]=[
 original('pulse','Pulse reveal','9:16',[1000,1000,1500],[base({motion:'zoom-in',intensity:.65}),base({motion:'zoom-out',transitionIn:'flash-white',transitionMs:150,intensity:.75}),base({motion:'pan-left',transitionIn:'wipe-right',transitionMs:220,intensity:.55})],'Fast product, car or travel cuts.','pulse'),
 original('soft','Soft showcase','9:16',[1800,1800,2000],[base({motion:'pan-right',transitionIn:'fade-black',transitionMs:300,intensity:.45}),base({motion:'zoom-in',transitionIn:'fade-white',transitionMs:300,intensity:.5}),base({motion:'zoom-out',transitionOut:'fade-black',transitionMs:350,intensity:.45})],'Calm portraits, products and spaces.','soft'),
 original('cut','Clean story','16:9',[2000,2000,2000],[base({motion:'none'}),base({motion:'zoom-in',intensity:.4}),base({motion:'none',transitionOut:'fade-black',transitionMs:250,intensity:.7})],'A simple three-part horizontal story.','cut'),
];
export function templateScope(accountId:string|null|undefined):string{return KEY+(accountId?'account:'+encodeURIComponent(accountId):'guest')}
type StorageLike=Pick<Storage,'getItem'|'setItem'>;
const origins=new Set<RecipeOrigin>(['original','blood','imported']);
export function parseTemplateLibrary(raw:string|null):SavedTemplate[]{
 if(raw===null)return [];
 if(raw.length>MAX_LIBRARY_BYTES)throw Error('This local template library exceeds its supported size.');
 let value:unknown;try{value=JSON.parse(raw)}catch{throw Error('This local template library could not be read.')}
 if(!Array.isArray(value)||value.length>MAX_SAVED_TEMPLATES)throw Error('Invalid local template library.');
 const ids=new Set<string>();
 return value.map(item=>{
  if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).sort().join(',')!=='id,origin,recipe,savedAt'||typeof item.id!=='string'||!/^[a-f0-9]{32}$/.test(item.id)||ids.has(item.id)||!origins.has(item.origin)||!Number.isSafeInteger(item.savedAt)||item.savedAt<0)throw Error('Invalid local template record.');
  ids.add(item.id);return {id:item.id,origin:item.origin,recipe:validateReferenceTemplate(item.recipe),savedAt:item.savedAt};
 });
}
export function loadSavedTemplates(storage:StorageLike,accountId:string|null|undefined){return parseTemplateLibrary(storage.getItem(templateScope(accountId)))}
export function storeTemplate(storage:StorageLike,accountId:string|null|undefined,recipe:ReferenceTemplate,origin:RecipeOrigin,existingId?:string):SavedTemplate{
 const key=templateScope(accountId),old=parseTemplateLibrary(storage.getItem(key)),valid=validateReferenceTemplate(recipe);
 if(!origins.has(origin))throw Error('Invalid recipe source.');
 const match=existingId&&old.find(t=>t.id===existingId);
 if(!match&&old.length>=MAX_SAVED_TEMPLATES)throw Error('Template library is full. Delete a saved recipe first.');
 const item:SavedTemplate={id:match?match.id:newId(),origin,recipe:valid,savedAt:Date.now()};
 const next=[item,...old.filter(t=>t.id!==item.id)];
 const raw=JSON.stringify(next);parseTemplateLibrary(raw);storage.setItem(key,raw);return item;
}
export function deleteSavedTemplate(storage:StorageLike,accountId:string|null|undefined,id:string):SavedTemplate[]{
 const key=templateScope(accountId),next=parseTemplateLibrary(storage.getItem(key)).filter(t=>t.id!==id);storage.setItem(key,JSON.stringify(next));return next;
}
export function describeRecipe(recipe:ReferenceTemplate){return (templateDuration(recipe)/1000).toFixed(2).replace(/\.?0+$/,'')+'s · '+recipe.shots.length+' slots · '+recipe.aspect}
