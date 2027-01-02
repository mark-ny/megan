'use client';
/** Independent draft controls; dedicated dual-source renderer
 * is injected by the draft studio. Ordinary editor export is never invoked. */
import {useState} from 'react';
import {BOUNDARY_TRANSITION_KINDS,BOUNDARY_EASINGS,buildBoundaryTimeline,type BoundaryTransitionKind} from '@/lib/manual-editor/creative-transition';
import {cutChoices,selectBoundaryCut,putBoundaryTransition,removeBoundaryTransition,undoBoundaryTransition,redoBoundaryTransition,serializeBoundaryEditDocument,type BoundaryState,type BoundaryEditDocument,type VerifiedSourceDigests} from '@/lib/manual-editor/boundary-edit-document';
import type {CreativeEasing} from '@/lib/manual-editor/creative-blood';
import type {AssetMetadata} from '@/lib/manual-editor/timeline';
type Props={state:BoundaryState;assets:readonly AssetMetadata[];hashes:VerifiedSourceDigests;disabled:boolean;onState:(s:BoundaryState)=>void;onSave:(text:string)=>void;onError:(e:unknown)=>void;renderer?:{preview:(d:BoundaryEditDocument)=>void;export:(d:BoundaryEditDocument)=>void}};
const label=(s:string)=>s.replace(/-/g,' ');
export default function BoundaryTransitionDraftControls(p:Props){
 const {state,assets,hashes,disabled}=p,choices=cutChoices(state.document),current=choices.find(c=>c.outgoingId===state.selectedOutgoingId),duration=buildBoundaryTimeline(state.document.base,state.document.recipe).durationMs;
 const commit=(fn:()=>BoundaryState)=>{try{p.onState(fn())}catch(e){p.onError(e)}};
 return <section aria-label="Boundary transition draft"><h3>Transitions between clips</h3><p>Separate muted, layer-free draft · {(duration/1000).toFixed(3)}s output. The original sequential edit remains unchanged.</p>
  <label>Adjacent cut<select aria-label="Transition cut" disabled={disabled||!choices.length} value={state.selectedOutgoingId??''} onChange={e=>commit(()=>selectBoundaryCut(state,e.target.value))}>{!choices.length&&<option value="">No eligible cuts</option>}{choices.map(c=><option key={c.outgoingId} value={c.outgoingId}>{state.document.base.clips.findIndex(x=>x.id===c.outgoingId)+1} → {state.document.base.clips.findIndex(x=>x.id===c.incomingId)+1}</option>)}</select></label>
  {current&&<Fields key={current.outgoingId+JSON.stringify(current.transition??null)} current={current} disabled={disabled} apply={(kind,easing,durationMs)=>commit(()=>putBoundaryTransition(state,{outgoingId:current.outgoingId,incomingId:current.incomingId,kind,easing,durationMs},assets,hashes))} remove={()=>commit(()=>removeBoundaryTransition(state,assets,hashes))}/>}
  <button type="button" disabled={disabled||!state.past.length} onClick={()=>commit(()=>undoBoundaryTransition(state,assets,hashes))}>Undo transition</button>
  <button type="button" disabled={disabled||!state.future.length} onClick={()=>commit(()=>redoBoundaryTransition(state,assets,hashes))}>Redo transition</button>
  <button type="button" disabled={disabled} onClick={()=>{try{p.onSave(serializeBoundaryEditDocument(state.document,assets,hashes))}catch(e){p.onError(e)}}}>Save draft JSON</button>
  <button type="button" disabled={disabled||!p.renderer||!state.document.recipe.transitions.length} onClick={()=>p.renderer?.preview(state.document)}>Preview transitions</button>
  <button type="button" disabled={disabled||!p.renderer||!state.document.recipe.transitions.length} onClick={()=>p.renderer?.export(state.document)}>Export transition draft</button>
  {!p.renderer&&<p role="status">Draft only: verified dual-source preview/export is not available yet.</p>}
 </section>;
}
function Fields({current,disabled,apply,remove}:{current:ReturnType<typeof cutChoices>[number];disabled:boolean;apply:(kind:BoundaryTransitionKind,easing:CreativeEasing,ms:number)=>void;remove:()=>void}){
 const [kind,setKind]=useState<BoundaryTransitionKind>(current.transition?.kind??'crossfade'),[easing,setEasing]=useState<CreativeEasing>(current.transition?.easing??'ease-in-out'),[ms,setMs]=useState(String(current.transition?.durationMs??Math.min(500,current.maxDurationMs)));
 const duration=ms.trim()?Number(ms):NaN,valid=Number.isSafeInteger(duration)&&duration>=100&&duration<=current.maxDurationMs;
 return <fieldset disabled={disabled}><legend>Selected transition</legend>
  <label>Transition<select aria-label="Transition kind" value={kind} onChange={e=>setKind(e.target.value as BoundaryTransitionKind)}>{BOUNDARY_TRANSITION_KINDS.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
  <label>Easing<select aria-label="Transition easing" value={easing} onChange={e=>setEasing(e.target.value as CreativeEasing)}>{BOUNDARY_EASINGS.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
  <label>Duration (ms)<input aria-label="Transition duration milliseconds" type="number" min={100} max={current.maxDurationMs} step={1} value={ms} onChange={e=>setMs(e.target.value)}/></label>
  <button type="button" disabled={disabled||!valid} onClick={()=>apply(kind,easing,duration)}>Apply transition to draft</button>
  <button type="button" disabled={disabled||!current.transition} onClick={remove}>Remove transition</button>
 </fieldset>;
}
