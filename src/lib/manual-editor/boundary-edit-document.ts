/** Separate, source-bound transition draft. Never accepted by ordinary Project
 * parser or ordinary sequential export. Actual library integration is separate. */
import {validateProject,MAX_ASSET_BYTES,type Project,type AssetMetadata} from './timeline';
import {buildBoundaryTimeline,validateBoundaryTransitionRecipe,type BoundaryTransitionRecipe,type BoundaryTransition} from './creative-transition';
import type {LocalAsset} from './media';
export type VerifiedSourceDigests=ReadonlyMap<string,string>;
export type BoundarySourceRef={assetId:string;sha256:string;mime:string;size:number;width:number;height:number;durationMs:number};
export type BoundaryEditDocument={format:'megan-boundary-edit';version:1;base:Project;recipe:BoundaryTransitionRecipe;sources:BoundarySourceRef[]};
const MAX_BYTES=96000;
function exact(value:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))throw Error('Invalid boundary document fields.');
 return value as Record<string,unknown>;
}
function sourceRefs(base:Project,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests):BoundarySourceRef[]{
 const lookup=new Map(assets.map(a=>[a.id,a]));
 return [...new Set(base.clips.map(c=>c.assetId))].map(assetId=>{
  const a=lookup.get(assetId),sha256=hashes.get(assetId);
  if(!a||!sha256||!/^[a-f0-9]{64}$/.test(sha256))throw Error('A transition source is not byte-verified.');
  return {assetId,sha256,mime:a.mime,size:a.size,width:a.width,height:a.height,durationMs:a.durationMs};
 });
}
export async function verifyBoundarySourceDigests(base:Project,assets:ReadonlyMap<string,LocalAsset>,signal?:AbortSignal){
 signal?.throwIfAborted();if(!globalThis.crypto?.subtle)throw Error('Local SHA-256 is unavailable.');
 const safe=validateProject(base,[...assets.values()].map(a=>a.meta));buildBoundaryTimeline(safe,{version:1,transitions:[]});
 const hashes=new Map<string,string>();
 for(const id of new Set(safe.clips.map(c=>c.assetId))){
  signal?.throwIfAborted();const a=assets.get(id);
  if(!a||a.meta.id!==id||!(a.blob instanceof Blob)||a.blob.size!==a.meta.size||a.blob.type!==a.meta.mime||!a.blob.size||a.blob.size>MAX_ASSET_BYTES)throw Error('A local transition source is missing or changed.');
  const bytes=await a.blob.arrayBuffer();signal?.throwIfAborted();
  const hash=await crypto.subtle.digest('SHA-256',bytes);signal?.throwIfAborted();
  hashes.set(id,Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''));
 }
 return hashes;
}
export function validateBoundaryEditDocument(input:unknown,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests):BoundaryEditDocument{
 const data=exact(input,['format','version','base','recipe','sources']);if(data.format!=='megan-boundary-edit'||data.version!==1)throw Error('Unsupported boundary document version.');
 const base=validateProject(data.base,assets);if(base.clips.length<2)throw Error('Transition draft needs at least two base clips.');
 const recipe=validateBoundaryTransitionRecipe(data.recipe,base);buildBoundaryTimeline(base,recipe);
 const sources=sourceRefs(base,assets,hashes);
 if(!Array.isArray(data.sources)||data.sources.length!==sources.length)throw Error('Transition source identity list changed.');
 data.sources.forEach((item,i)=>{const row=exact(item,['assetId','sha256','mime','size','width','height','durationMs']),expected=sources[i];
  for(const key of Object.keys(expected) as (keyof BoundarySourceRef)[])if(row[key]!==expected[key])throw Error('Transition source changed; reattach exact original bytes.');
 });
 return {format:'megan-boundary-edit',version:1,base,recipe,sources};
}
export function createBoundaryEditDocument(base:Project,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests){
 const safe=validateProject(base,assets);
 return validateBoundaryEditDocument({format:'megan-boundary-edit',version:1,base:safe,recipe:{version:1,transitions:[]},sources:sourceRefs(safe,assets,hashes)},assets,hashes);
}
export function serializeBoundaryEditDocument(doc:BoundaryEditDocument,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests){
 const text=JSON.stringify(validateBoundaryEditDocument(doc,assets,hashes));
 if(new TextEncoder().encode(text).length>MAX_BYTES)throw Error('Boundary document exceeds byte limit.');return text;
}
export function parseBoundaryEditDocument(text:string,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests){
 if(typeof text!=='string'||text.length>MAX_BYTES||new TextEncoder().encode(text).length>MAX_BYTES)throw Error('Boundary document exceeds byte limit.');
 let raw:unknown;try{raw=JSON.parse(text)}catch{throw Error('Invalid boundary document JSON.')}return validateBoundaryEditDocument(raw,assets,hashes);
}
export type BoundaryState={document:BoundaryEditDocument;selectedOutgoingId:string|null;past:BoundaryTransitionRecipe[];future:BoundaryTransitionRecipe[]};
export function cutChoices(doc:BoundaryEditDocument){
 return doc.base.clips.slice(0,-1).map((c,i)=>{const next=doc.base.clips[i+1];return {outgoingId:c.id,incomingId:next.id,maxDurationMs:Math.min(1000,Math.floor(Math.min((c.outMs-c.inMs)/c.speed,(next.outMs-next.inMs)/next.speed)/2)),transition:doc.recipe.transitions.find(t=>t.outgoingId===c.id)}}).filter(c=>c.maxDurationMs>=100);
}
export function createBoundaryState(input:BoundaryEditDocument,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests):BoundaryState{
 const document=validateBoundaryEditDocument(input,assets,hashes);return {document,selectedOutgoingId:cutChoices(document)[0]?.outgoingId??null,past:[],future:[]};
}
export function selectBoundaryCut(state:BoundaryState,id:string):BoundaryState{
 if(!cutChoices(state.document).some(c=>c.outgoingId===id))throw Error('Select an eligible adjacent cut.');return {...state,selectedOutgoingId:id};
}
function commit(state:BoundaryState,recipe:BoundaryTransitionRecipe,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests):BoundaryState{
 const document=validateBoundaryEditDocument({...state.document,recipe},assets,hashes);
 if(JSON.stringify(document.recipe)===JSON.stringify(state.document.recipe))return state;
 return {...state,document,past:[...state.past.slice(-19),state.document.recipe],future:[]};
}
export function putBoundaryTransition(state:BoundaryState,row:BoundaryTransition,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests){
 if(row.outgoingId!==state.selectedOutgoingId)throw Error('Select this cut first.');
 const order=new Map(state.document.base.clips.map((c,i)=>[c.id,i]));
 return commit(state,{version:1,transitions:[...state.document.recipe.transitions.filter(t=>t.outgoingId!==row.outgoingId),row].sort((a,b)=>(order.get(a.outgoingId)??Infinity)-(order.get(b.outgoingId)??Infinity))},assets,hashes);
}
export function removeBoundaryTransition(state:BoundaryState,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests){return commit(state,{version:1,transitions:state.document.recipe.transitions.filter(t=>t.outgoingId!==state.selectedOutgoingId)},assets,hashes)}
export function undoBoundaryTransition(state:BoundaryState,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests):BoundaryState{
 if(!state.past.length)return state;return {...state,document:validateBoundaryEditDocument({...state.document,recipe:state.past[state.past.length-1]},assets,hashes),past:state.past.slice(0,-1),future:[state.document.recipe,...state.future].slice(0,20)};
}
export function redoBoundaryTransition(state:BoundaryState,assets:readonly AssetMetadata[],hashes:VerifiedSourceDigests):BoundaryState{
 if(!state.future.length)return state;return {...state,document:validateBoundaryEditDocument({...state.document,recipe:state.future[0]},assets,hashes),past:[...state.past.slice(-19),state.document.recipe],future:state.future.slice(1)};
}
/** Explain why the dedicated mode cannot open. Never automatically mute or
 * strip layers/captions to satisfy eligibility. */
export function boundaryModeReason(project:Project,assets:readonly AssetMetadata[]):string|null{
 if(project.clips.length<2)return 'Add at least two base clips.';
 if(project.clips.some(c=>c.volume!==0))return 'Mute every base clip first.';
 if(project.captions.length||project.overlays?.length||project.audioTracks?.length||project.videoOverlays?.length)return 'This initial mode needs no captions or independent layers, even hidden or muted.';
 if(!project.clips.slice(0,-1).some((c,i)=>Math.min((c.outMs-c.inMs)/c.speed,(project.clips[i+1].outMs-project.clips[i+1].inMs)/project.clips[i+1].speed)>=200))return 'Adjacent clips need at least 200 ms each.';
 const byId=new Map(assets.map(a=>[a.id,a]));
 if(project.clips.some(c=>{const a=byId.get(c.assetId);return !a||a.width>1920||a.height>1920||a.width*a.height>2073600}))return 'Use local source rasters up to 1080p.';
 return null;
}
