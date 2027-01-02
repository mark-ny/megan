'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {disposeMedia,type LocalAsset} from '@/lib/manual-editor/media';
import {assetKind,DEFAULT_CLIP_VISUAL,DEFAULT_TEMPLATE_STYLE,type Project,type Speed,type Aspect,type TemplateStyle,type ClipVisual} from '@/lib/manual-editor/timeline';
import {applyReferenceTemplate,prepareTemplateBoundaries,parseReferenceTemplate,templateDuration,validateReferenceTemplate,TEMPLATE_MAX_BYTES,type ReferenceTemplate,type ShotBinding,type ReferenceShot} from '@/lib/reference-template/model';
import {extractReferenceTemplate} from '@/lib/reference-template/sample';
import {convertTemplateStill} from '@/lib/reference-template/stills';
import {BOUNDARY_TRANSITION_KINDS,type BoundaryTransitionRecipe} from '@/lib/manual-editor/creative-transition';
import {boundaryModeReason,createBoundaryEditDocument,verifyBoundarySourceDigests,validateBoundaryEditDocument} from '@/lib/manual-editor/boundary-edit-document';
import {exportManualVideo} from '@/lib/manual-editor/export';
import {renderTemplatePreviewOnceMore} from './reference-template-preview-retry';
import {planTemplateFrame,clipTemplateWipe,drawTemplateVeil} from '@/lib/manual-editor/template-style-render';
import {ORIGINAL_TEMPLATES,loadSavedTemplates,storeTemplate,deleteSavedTemplate,describeRecipe,templateScope,type RecipeOrigin,type SavedTemplate,type TemplateCard} from './reference-template-library';
import TemplateStyleControls from './TemplateStyleControls';
import {autoBindTemplate,aspectLabel,replacementKind} from './reference-template-bindings';
import styles from './reference-template.module.css';

type Props={accountId?:string|null;assets:readonly LocalAsset[];active:boolean;disabled:boolean;onApply:(project:Project,generated?:readonly LocalAsset[],recipe?:BoundaryTransitionRecipe)=>void;onImportReplacements?:(files:readonly File[],signal:AbortSignal)=>Promise<readonly LocalAsset[]>;onBusyChange?:(busy:boolean)=>void};
const seconds=(ms:number)=>(ms/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const message=(e:unknown)=>e instanceof Error?e.message:'Reference template operation failed.';
type Framing=Pick<ClipVisual,'fit'|'scale'|'x'|'y'>;
const defaultFraming:Framing={fit:'cover',scale:1,x:0,y:0};
type Prepared={project:Project;recipe:BoundaryTransitionRecipe;generated:LocalAsset[];newCache:Map<string,{id:string;duration:number}>;assets:readonly LocalAsset[];template:ReferenceTemplate;bindings:ShotBinding[];framing:Record<string,Framing>};
const emptyBinding=(id:string):ShotBinding=>({slotId:id,assetId:'',inMs:0,speed:1});
function LengthField({shot,disabled,commit}:{shot:ReferenceShot;disabled:boolean;commit:(ms:number)=>boolean}){
 const [draft,setDraft]=useState(seconds(shot.durationMs));
 useEffect(()=>setDraft(seconds(shot.durationMs)),[shot.durationMs]);
 return <label>Duration (s)<input aria-label={shot.id+' duration seconds'} type="number" min=".1" max="60" step=".001" value={draft} disabled={disabled} onChange={e=>setDraft(e.target.value)} onBlur={()=>{const n=Number(draft)*1000;if(!commit(Math.round(n)))setDraft(seconds(shot.durationMs));}}/></label>
}
/** A synthetic illustration only. The motion, wipe and veil are the exact
 * same output-time style functions used by the native timeline renderer. */
function RecipeDemo({card,playing,onDone}:{card:TemplateCard;playing:boolean;onDone:()=>void}){
 const canvas=useRef<HTMLCanvasElement>(null),done=useRef(onDone);done.current=onDone;
 const width=card.recipe.aspect==='9:16'?108:192,height=card.recipe.aspect==='16:9'?108:192;
 useEffect(()=>{
  const target=canvas.current,ctx=target?.getContext('2d');if(!target||!ctx)return;
  const palette=card.art==='pulse'?[['#21163d','#ad7cff','#f6c8ff'],['#132f4b','#47b6e7','#e4f9ff'],['#51212f','#ff826e','#ffdeba']]:card.art==='soft'?[['#513143','#d694a8','#fce1c9'],['#3b4245','#8fbbb0','#e8f2d9'],['#51432f','#d3af7e','#f2dfab']]:[['#203735','#78a59a','#d5eee1'],['#35273c','#b49dc6','#f0e0f4'],['#342b43','#7b93bb','#e0ecff']];
  const illustrations=card.recipe.shots.map((_,i)=>{
   const source=document.createElement('canvas');source.width=width;source.height=height;const c=source.getContext('2d');if(!c)return source;
   const [dark,mid,light]=palette[i%palette.length];
   const g=c.createLinearGradient(0,0,width,height);g.addColorStop(0,dark);g.addColorStop(1,mid);c.fillStyle=g;c.fillRect(0,0,width,height);
   c.fillStyle=light;c.globalAlpha=.18;c.fillRect(width*.08,height*.10,width*.84,height*.8);c.globalAlpha=1;
   c.strokeStyle=light;c.lineWidth=1;c.strokeRect(width*.12,height*.13,width*.76,height*.74);
   c.fillStyle=dark;c.fillRect(width*.16,height*.21,width*.68,height*.48);
   c.fillStyle=mid;c.beginPath();c.arc(width*.5,height*.45,Math.min(width,height)*.24,0,Math.PI*2);c.fill();
   c.fillStyle=light;c.beginPath();c.arc(width*.46,height*.40,Math.min(width,height)*.12,0,Math.PI*2);c.fill();
   c.fillRect(width*.17,height*.76,width*.43,height*.025);c.fillRect(width*.17,height*.81,width*.25,height*.018);
   c.font='600 '+Math.max(9,Math.round(width*.08))+'px sans-serif';c.fillText(String(i+1).padStart(2,'0'),width*.72,height*.83);
   return source;
  });
  const total=templateDuration(card.recipe);let frame=0,start=0,last=-Infinity;
  const draw=(time:number)=>{
   let index=0,offset=0;while(index<card.recipe.shots.length-1&&time>=offset+card.recipe.shots[index].durationMs){offset+=card.recipe.shots[index].durationMs;index++}
   const shot=card.recipe.shots[index],style=planTemplateFrame(shot.style,time-offset,shot.durationMs),source=illustrations[index];
   ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);
   ctx.save();clipTemplateWipe(ctx,style);ctx.translate(width/2+style.x*width,height/2+style.y*height);ctx.rotate(style.rotation*Math.PI/180);ctx.drawImage(source,-width*style.scale/2,-height*style.scale/2,width*style.scale,height*style.scale);ctx.restore();drawTemplateVeil(ctx,style);ctx.restore();
  };
  draw(playing?0:Math.min(350,card.recipe.shots[0].durationMs/2));
  if(playing){start=performance.now();const tick=(now:number)=>{const elapsed=now-start;if(elapsed>=total){draw(total-.1);done.current();return}if(now-last>=1000/24){draw(elapsed);last=now}frame=requestAnimationFrame(tick)};frame=requestAnimationFrame(tick)}
  return()=>{cancelAnimationFrame(frame);for(const c of illustrations){c.width=0;c.height=0}}
 },[card,width,height,playing]);
 return <canvas className={styles.demoCanvas} ref={canvas} width={width} height={height} aria-label={card.recipe.title+' synthetic style demo'}/>;
}
export default function ReferenceTemplateExtractor({accountId,assets,active,disabled,onApply,onImportReplacements,onBusyChange}:Props){
 const [template,setTemplate]=useState<ReferenceTemplate|null>(null),[file,setFile]=useState<File|null>(null),[bindings,setBindings]=useState<ShotBinding[]>([]),[busy,setBusy]=useState(''),[progress,setProgress]=useState(0),[notice,setNotice]=useState(''),[error,setError]=useState(''),[previewId,setPreviewId]=useState('');
 const [demoId,setDemoId]=useState('');
 const [origin,setOrigin]=useState<RecipeOrigin>('imported'),[savedTemplates,setSavedTemplates]=useState<SavedTemplate[]>([]),[savedId,setSavedId]=useState<string|undefined>(),[libraryError,setLibraryError]=useState(''),[framing,setFraming]=useState<Record<string,Framing>>({}),[renderedPreview,setRenderedPreview]=useState<{url:string;durationMs:number;playback:string;message:string}|null>(null);
 const preparedRef=useRef<Prepared|null>(null),previewUrl=useRef('');
 const currentInputs=useRef({assets,template,bindings,framing,active});currentInputs.current={assets,template,bindings,framing,active};
 const clearPrepared=useCallback(()=>{preparedRef.current?.generated.forEach(disposeMedia);preparedRef.current=null;if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);previewUrl.current='';if(mounted.current)setRenderedPreview(null)},[]);
 const stillCache=useRef(new Map<string,{id:string;duration:number}>());
 const mounted=useRef(false),operation=useRef<AbortController|null>(null),jsonInput=useRef<HTMLInputElement>(null),fileInput=useRef<HTMLInputElement>(null),replacementInput=useRef<HTMLInputElement>(null);
 const selectable=useMemo(()=>assets.filter(a=>replacementKind(a.meta)),[assets]);
 const busyCallback=useRef(onBusyChange);busyCallback.current=onBusyChange;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;operation.current?.abort();clearPrepared();busyCallback.current?.(false)}},[clearPrepared]);
 useEffect(()=>{clearPrepared()},[template,bindings,framing,assets,active,clearPrepared]);
 useEffect(()=>{const refresh=()=>{try{setSavedTemplates(loadSavedTemplates(localStorage,accountId));setLibraryError('')}catch(e){setSavedTemplates([]);setLibraryError(message(e))}};refresh();const listener=(e:StorageEvent)=>{if(e.key===templateScope(accountId)||e.key===null)refresh()};window.addEventListener('storage',listener);return()=>window.removeEventListener('storage',listener)},[accountId]);
 useEffect(()=>{if(!active||disabled){operation.current?.abort();setPreviewId('');setDemoId('')}},[active,disabled]);
 const locked=disabled||!!busy||!active;
 function adopt(next:ReferenceTemplate,kind:RecipeOrigin='imported',id?:string){
  clearPrepared();setDemoId('');setOrigin(kind);setSavedId(id);setFraming({});setTemplate(next);setBindings(next.shots.map(s=>emptyBinding(s.id)));setError('');setPreviewId('');setNotice('Template ready. Add ordered replacement photos or videos, then review the generated edit.');
 }
 function begin(kind:string){const c=new AbortController();operation.current=c;setBusy(kind);busyCallback.current?.(true);setProgress(0);setError('');setPreviewId('');return c}
 function finish(c:AbortController){if(operation.current===c)operation.current=null;if(mounted.current){setBusy('');busyCallback.current?.(false)}}
 async function analyze(){
  if(!file||locked||operation.current)return;
  const controller=begin('extract');setNotice('Analyzing local frames with Blood…');
  try{const next=await extractReferenceTemplate(file,{signal:controller.signal,onProgress:p=>{if(mounted.current&&!controller.signal.aborted)setProgress(p)}});
   if(mounted.current&&!controller.signal.aborted){adopt(next,'blood');setFile(null);if(fileInput.current)fileInput.current.value='';}
  }catch(e){if(mounted.current){if(controller.signal.aborted)setNotice('Analysis cancelled. Your previous template is unchanged.');else{setError(message(e));setNotice('Reference analysis did not complete.');}}}
  finally{finish(controller)}
 }
 function modify(raw:ReferenceTemplate):boolean{try{setTemplate(validateReferenceTemplate(raw));setError('');return true}catch(e){setError(message(e));return false}}
 function bind(id:string,patch:Partial<ShotBinding>){setBindings(old=>old.map(b=>b.slotId===id?{...b,...patch}:b));setError('');setPreviewId('')}
 function autoFill(media:readonly LocalAsset[]){
  if(!template)return;
  try{
   const result=autoBindTemplate(template,media.map(a=>a.meta));setTemplate(result.template);setBindings(result.bindings);setPreviewId('');
   setNotice('Filled '+result.bindings.length+' slots in file order.'+(result.reused?' Reused selected media where there were more shots than files.':'')+(result.shortened?' '+result.shortened+' short slot(s) reduced to fit available footage.':'')+' Review every slot before applying.');setError('')
  }catch(e){setError(message(e))}
 }
 async function importReplacements(files:readonly File[]){
  if(!template||!files.length||locked||operation.current||!onImportReplacements)return;
  const c=begin('import');setNotice('Reading your local replacement media…');
  try{const accepted=await onImportReplacements(files,c.signal);if(mounted.current&&!c.signal.aborted)autoFill(accepted)}
  catch(e){if(mounted.current)setError(message(e))}
  finally{if(replacementInput.current)replacementInput.current.value='';finish(c)}
 }
 function preset(kind:'clean'|'dynamic'|'smooth'){
  if(!template)return;
  const shots=template.shots.map((s,i)=>{
   let style:TemplateStyle={...DEFAULT_TEMPLATE_STYLE};
   if(kind==='dynamic')style={motion:i%2===0?'zoom-in':'zoom-out',transitionIn:i===0?'cut':i===1?'flash-white':'wipe-right',transitionOut:'cut',transitionMs:150,intensity:.65};
   if(kind==='smooth')style={motion:i%2===0?'zoom-in':'pan-left',transitionIn:i===0?'fade-black':'wipe-right',transitionOut:i===template.shots.length-1?'fade-black':'cut',transitionMs:250,intensity:.4};
   return {...s,style};
  });
  if(modify({...template,shots}))setNotice('Applied your selected original effect preset to all shots. Every setting remains editable.')
 }
 function backToGallery(){clearPrepared();setTemplate(null);setBindings([]);setFraming({});setSavedId(undefined);setError('');setNotice('Your edit timeline is unchanged. Choose another template.')}
 function saveRecipe(){if(!template||locked)return;try{const item=storeTemplate(localStorage,accountId,template,origin,savedId);setSavedId(item.id);setSavedTemplates(loadSavedTemplates(localStorage,accountId));setLibraryError('');setNotice('Recipe saved to this account’s device library. No media or preview bytes saved.')}catch(e){setLibraryError(message(e))}}
 function removeRecipe(id:string){if(locked||!window.confirm('Delete this saved template recipe from this device? Existing projects are unchanged.'))return;try{setSavedTemplates(deleteSavedTemplate(localStorage,accountId,id));setLibraryError('');if(savedId===id)setSavedId(undefined);setNotice('Saved recipe deleted.')}catch(e){setLibraryError(message(e))}}
 function frameSlot(id:string,patch:Partial<Framing>){setFraming(old=>({...old,[id]:{...defaultFraming,...old[id],...patch}}))}
 function download(){if(!template||locked)return;const url=URL.createObjectURL(new Blob([JSON.stringify(template,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='megan-reference-template.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 async function importFile(f?:File){
  if(!f||locked)return;
  try{if(f.size>TEMPLATE_MAX_BYTES)throw Error('Template JSON exceeds 32 KB.');const next=parseReferenceTemplate(await f.text());if(mounted.current)adopt(next)}
  catch(e){if(mounted.current)setError(message(e))}finally{if(jsonInput.current)jsonInput.current.value=''}
 }
 async function prepare(c:AbortController):Promise<Prepared>{
  if(!template)throw Error('Choose a template.');
  if(bindings.length!==template.shots.length||bindings.some(b=>!selectable.some(a=>a.meta.id===b.assetId)))throw Error('Choose replacement media for every shot first.');
  const created:LocalAsset[]=[];
  try{
   const required=new Map<string,number>();
   for(let i=0;i<bindings.length;i++){const b=bindings[i],a=selectable.find(x=>x.meta.id===b.assetId)!;if(assetKind(a.meta)==='image')required.set(a.meta.id,Math.max(required.get(a.meta.id)??0,template.shots[i].durationMs))}
   let done=0;const convertedIds=new Map<string,string>(),newCache=new Map<string,{id:string;duration:number}>();
   for(const [id,duration] of required){
    const key=id+':'+template.aspect,cached=stillCache.current.get(key),existing=cached&&assets.find(a=>a.meta.id===cached.id&&assetKind(a.meta)==='video'&&a.meta.durationMs>=duration);
    if(existing){convertedIds.set(id,existing.meta.id);done++;setProgress(done/Math.max(1,required.size)*.25);continue}
    setNotice('Preparing photo '+(done+1)+' of '+required.size+' as a local still-video source…');
    const original=selectable.find(a=>a.meta.id===id)!;
    const converted=await convertTemplateStill(original,duration,template.aspect,[...assets,...created].map(a=>a.meta),{signal:c.signal,onProgress:p=>{if(mounted.current&&!c.signal.aborted)setProgress((done+p)/Math.max(1,required.size)*.25)}});
    created.push(converted);convertedIds.set(id,converted.meta.id);newCache.set(key,{id:converted.meta.id,duration:converted.meta.durationMs});done++;
   }
   const actual=bindings.map(b=>convertedIds.has(b.assetId)?{...b,assetId:convertedIds.get(b.assetId)!,inMs:0,speed:1 as Speed}:b);
   const validated=applyReferenceTemplate(template,[...assets,...created].map(a=>a.meta),actual);
   const project={...validated,clips:validated.clips.map((cl,i)=>({...cl,visual:{...DEFAULT_CLIP_VISUAL,...cl.visual,...defaultFraming,...framing[template.shots[i].id]}}))};
   if(c.signal.aborted||!mounted.current)throw Error('Template cancelled. Your previous timeline is unchanged.');
   const boundary=prepareTemplateBoundaries(template,project);
   if(boundary.recipe.transitions.length){const reason=boundaryModeReason(boundary.project,[...assets,...created].map(a=>a.meta));if(reason)throw Error(reason)}
   return {...boundary,generated:created,newCache,assets,template,bindings,framing};
  }catch(e){created.forEach(disposeMedia);throw e}
 }
 function previewCurrent(p:Prepared|null){const inputs=currentInputs.current;return !!p&&inputs.active&&p.assets===inputs.assets&&p.template===inputs.template&&p.bindings===inputs.bindings&&p.framing===inputs.framing}
 async function preview(){
  if(!template||locked||operation.current)return;
  clearPrepared();const c=begin('preview');let prepared:Prepared|undefined,retained=false;
  try{
   prepared=await prepare(c);setNotice('Rendering the actual edit preview locally. Keep this tab visible; your current timeline stays unchanged.');
   const preparedEdit=prepared,sourceMap=new Map([...assets,...preparedEdit.generated].map(a=>[a.meta.id,a]));let retried=false;
   const boundaryPreview=async()=>{
    const {exportBoundaryDraft}=await import('@/lib/manual-editor/boundary-export');
    const digests=await verifyBoundarySourceDigests(preparedEdit.project,sourceMap,c.signal),meta=[...sourceMap.values()].map(a=>a.meta);
    const base=createBoundaryEditDocument(preparedEdit.project,meta,digests);
    const doc=validateBoundaryEditDocument({...base,recipe:preparedEdit.recipe},meta,digests);
    return exportBoundaryDraft(doc,sourceMap,{signal:c.signal,onProgress:p=>{if(mounted.current&&!c.signal.aborted)setProgress(.25+.75*p)}});
   };
   const result=preparedEdit.recipe.transitions.length?await boundaryPreview():await renderTemplatePreviewOnceMore(()=>exportManualVideo(preparedEdit.project,sourceMap,{height:360,signal:c.signal,onProgress:p=>{if(mounted.current&&!c.signal.aborted)setProgress(.25+.75*p)}}),{
    signal:c.signal,isCurrent:()=>mounted.current&&previewCurrent(preparedEdit)&&!document.hidden&&document.visibilityState==='visible',
    onRetry:()=>{retried=true;setProgress(.25);setNotice('Retrying local preview once. Keep this tab visible; your timeline stays unchanged.')}
   });
   if(c.signal.aborted||!mounted.current||!previewCurrent(prepared))throw Error('Preview cancelled or recipe changed.');
   const url=URL.createObjectURL(result.blob);previewUrl.current=url;preparedRef.current=prepared;retained=true;setRenderedPreview({url,durationMs:result.durationMs,playback:result.playback.status,message:result.playback.message});
   setNotice('Actual local preview ready'+(retried?' after one retry':'')+'. Play or scrub it, adjust any shot, then apply the edit to your timeline.');setError('')
  }catch(e){if(mounted.current)setError(c.signal.aborted?'Preview cancelled. Your previous timeline is unchanged.':message(e))}
  finally{if(prepared&&!retained)prepared.generated.forEach(disposeMedia);finish(c)}
 }
 async function apply(){
  if(!template||locked||operation.current)return;
  if(template.shots.some(s=>s.boundarySuggestion?.selected)&&!previewCurrent(preparedRef.current)){setError('Render the actual selected overlap preview before applying.');return;}
  if(!window.confirm('Replace the open timeline with the selected local replacements and editable effects? Undo restores your previous timeline. Original files and saved project copies are unchanged.'))return;
  const c=begin('apply');let prepared:Prepared|undefined,transferred=false;
  try{
   const current=preparedRef.current;
   if(current&&previewCurrent(current)){prepared=current;preparedRef.current=null;if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);previewUrl.current='';setRenderedPreview(null)}
   else{clearPrepared();prepared=await prepare(c)}
   if(c.signal.aborted||!mounted.current)throw Error('Template cancelled. Your previous timeline is unchanged.');
   onApply(prepared.project,prepared.generated,prepared.recipe.transitions.length?prepared.recipe:undefined);transferred=true;for(const [key,cached] of prepared.newCache)stillCache.current.set(key,cached);setNotice('Template applied: '+prepared.project.clips.length+' editable clips. '+(prepared.recipe.transitions.length?'The separate Boundary Studio opens with the previewed overlap recipe; save its draft JSON to retain these effects. ':'Play the actual timeline to preview all effects. ')+'Undo restores your previous timeline.');setError('')
  }catch(e){if(mounted.current)setError(c.signal.aborted?'Template cancelled. Your previous timeline is unchanged.':message(e))}
  finally{if(prepared&&!transferred)prepared.generated.forEach(disposeMedia);finish(c)}
 }
 const hasSelected=!!template?.shots.some(s=>s.boundarySuggestion?.selected);
 const filled=template?bindings.filter(b=>selectable.some(a=>a.meta.id===b.assetId)).length:0;
 return <details className={styles.extractor} aria-label="Reference template extractor">
  <summary>Extract a video template <span>Template studio · Blood · device only</span></summary>
  <header className={styles.templateHeader}><div><span className={styles.eyebrow}>LOCAL TEMPLATE STUDIO</span><h3>Start with a look.</h3><p>Choose an original Megan template or extract an editable approximation from a local reference. Your edit stays unchanged until Apply.</p></div>{template&&<button type="button" disabled={locked} onClick={backToGallery}>Back to templates</button>}</header>
  <ol className={styles.steps} aria-label="Template workflow"><li data-current={!template} data-done={!!template}>01 · Choose</li><li data-current={!!template&&!(renderedPreview&&previewCurrent(preparedRef.current))} data-done={!!template&&filled===template.shots.length}>02 · Replace</li><li data-current={!!renderedPreview&&previewCurrent(preparedRef.current)} data-done={!!renderedPreview&&previewCurrent(preparedRef.current)}>03 · Preview</li><li>04 · Apply &amp; export</li></ol>
  {!template&&<><h4 className={styles.sectionTitle}>Original Megan templates</h4><div className={styles.templateGallery} aria-label="Original template gallery">{ORIGINAL_TEMPLATES.map(card=><article className={styles.templateCard} key={card.id}><div className={styles.artwork} data-art={card.art}><RecipeDemo card={card} playing={demoId===card.id&&active&&!locked} onDone={()=>setDemoId('')}/><span>{card.recipe.shots.length} / {card.recipe.aspect}</span></div><small>Original recipe · synthetic demo</small><strong>{card.recipe.title}</strong><p>{card.description}</p><span>{describeRecipe(card.recipe)}</span><button type="button" disabled={locked} aria-label={(demoId===card.id?'Stop demo ':'Play demo ')+card.recipe.title} onClick={()=>setDemoId(demoId===card.id?'':card.id)}>{demoId===card.id?'Stop demo':'Play demo'}</button><button data-primary="true" type="button" disabled={locked} aria-label={'Use template '+card.recipe.title} onClick={()=>adopt(card.recipe,'original')}>Use template</button></article>)}</div><h4 className={styles.sectionTitle}>Your saved templates</h4><p>Private recipe library for this browser and account. Recipes retain timing and effects, never source files or rendered previews.</p>{savedTemplates.length?<div className={styles.templateGallery} aria-label="Saved template gallery">{savedTemplates.map(item=><article className={styles.templateCard} key={item.id}><div className={styles.savedArt} aria-hidden="true"><span>{item.recipe.shots.length} slots</span><div>{item.recipe.shots.slice(0,12).map(s=><i key={s.id} style={{flex:s.durationMs}}/>)}</div></div><small>{item.origin==='blood'?'Blood-derived':item.origin==='original'?'Original recipe':'Imported recipe'}</small><strong>{item.recipe.title}</strong><span>{describeRecipe(item.recipe)}</span><button type="button" disabled={locked} aria-label={'Use saved template '+item.recipe.title} onClick={()=>adopt(item.recipe,item.origin,item.id)}>Use template</button><button type="button" disabled={locked} aria-label={'Delete saved template '+item.recipe.title} onClick={()=>removeRecipe(item.id)}>Delete recipe</button></article>)}</div>:<p className={styles.notice}>No saved recipes yet. Choose a template, then Save recipe for reuse.</p>}</>}
  {libraryError&&<p className={styles.error} role="alert">{libraryError}</p>}
  <p className={styles.micro}>Choose a local reference you have permission to use. Blood analyzes sampled visuals for approximate cut timing and supported motion/transition suggestions. Two-source matches need stable, visually distinct endpoints and may abstain. Arbitrary 3D, masks, text, protected music and proprietary effects are not recovered.</p>
  <div className={styles.controls}>
   <label>Local reference (MP4, WebM or MOV; max 60s)<input ref={fileInput} aria-label="Local reference video" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" disabled={locked} onChange={e=>{setFile(e.target.files?.[0]??null);setError('')}}/></label>
   <button disabled={!file||locked} onClick={()=>void analyze()}>Extract with Blood</button>
   <input ref={jsonInput} aria-label="Import reference template JSON" type="file" accept="application/json,.json" hidden disabled={locked} onChange={e=>void importFile(e.target.files?.[0])}/>
   <button disabled={locked} onClick={()=>jsonInput.current?.click()}>Import template JSON</button>
   {busy&&<><progress max={1} value={progress} aria-label="Reference analysis progress"/><button onClick={()=>operation.current?.abort()}>{busy==='extract'?'Cancel extraction':'Cancel preparation'}</button></>}
  </div>
  {(notice||error)&&<p aria-live="polite" className={error?styles.error:styles.notice}>{error||notice}</p>}
  {template&&<>
    <div className={styles.selectedRecipe}><div><span className={styles.eyebrow}>{origin==='original'?'ORIGINAL MEGAN RECIPE':origin==='blood'?'BLOOD-DERIVED · APPROXIMATE':'IMPORTED RECIPE · SOURCE UNVERIFIED'}</span><h4>{template.title}</h4></div><span>{filled} of {template.shots.length} ready</span></div>
    <div className={styles.controls}><label>Template name<input aria-label="Template name" maxLength={120} value={template.title} disabled={locked} onChange={e=>modify({...template,title:e.target.value})}/></label>
    <label>Canvas<select aria-label="Template aspect" value={template.aspect} disabled={locked} onChange={e=>modify({...template,aspect:e.target.value as Aspect})}><option>9:16</option><option>16:9</option><option>1:1</option></select></label>
    <button disabled={locked} onClick={saveRecipe}>{savedId?'Update saved recipe':'Save recipe'}</button><button disabled={locked} onClick={download}>Download template JSON</button></div>
    <p><strong>{template.shots.length} shot{template.shots.length===1?'':'s'} · {seconds(templateDuration(template))}s target timeline · {aspectLabel(template.aspect)}</strong><br/>{origin==='blood'?<>Observed: {template.observed.width}×{template.observed.height}, {seconds(template.observed.durationMs)}s reference, {template.observed.sampleCount} visual samples. Estimated timing (~{template.observed.samplePeriodMs}ms) and editable VFX suggestions, not exact original effects.</>:origin==='original'?'Authored slot timing, motion and transitions. No reference footage was analyzed.':'Imported timing and editable effects; original reference and analysis are not verified.'}</p>
    <div className={styles.galleryBar}>
     {onImportReplacements&&<><input ref={replacementInput} aria-label="Import replacement photos or videos" type="file" accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp,.mp4,.webm,.mov,.jpg,.jpeg,.png,.webp" multiple hidden disabled={locked} onChange={e=>void importReplacements(Array.from(e.target.files??[]))}/><button data-primary="true" disabled={locked} onClick={()=>replacementInput.current?.click()}>Add replacements &amp; fill slots</button></>}
     <button disabled={locked||!selectable.length} onClick={()=>autoFill(selectable)}>Auto-fill from media bin</button>
     <button disabled={locked} onClick={()=>preset('clean')}>Clean cuts</button>
     <button disabled={locked} onClick={()=>preset('dynamic')}>Dynamic zoom &amp; flash</button>
     <button disabled={locked} onClick={()=>preset('smooth')}>Smooth motion</button>
    </div>
    <p>New replacement files fill slots in order; fewer files may repeat. Existing clips remain unchanged until Apply. Choice of shorter footage may slow or shorten a slot. Photos are held for the shot length.</p>
    {renderedPreview&&previewCurrent(preparedRef.current)&&<section className={styles.renderedPreview} aria-label="Rendered template preview"><div><strong>Actual template preview</strong><span>{seconds(renderedPreview.durationMs)}s · 360p · {renderedPreview.playback}</span></div><video src={renderedPreview.url} controls playsInline preload="metadata" aria-label="Actual rendered template preview"/><small>{renderedPreview.message} This is the real rendered edit using your replacements. Editing a slot or recipe discards it; render another preview before applying if desired.</small></section>}
    <h4 className={styles.sectionTitle}>Replace &amp; adjust segments</h4>
    <div className={styles.shots} aria-label="Editable template shots">{template.shots.map((s,i)=>{
     const b=bindings[i]??emptyBinding(s.id),a=selectable.find(a=>a.meta.id===b.assetId),image=a&&assetKind(a.meta)==='image',v=s.style??DEFAULT_TEMPLATE_STYLE,credit=a?.meta.attribution,f=framing[s.id]??defaultFraming;
     return <div className={styles.shot} key={s.id}>
      <strong><span className={styles.slotIndex}>{String(i+1).padStart(2,'0')}</span> Shot {i+1} · {seconds(s.durationMs)}s</strong><div className={styles.shotPreview}>{image?<img src={a.url} alt={'Replacement for shot '+(i+1)}/>:a&&previewId===s.id?<video src={a.url} controls muted playsInline preload="metadata" aria-label={'Replacement source preview shot '+(i+1)}/>:a?<button type="button" disabled={locked} onClick={()=>setPreviewId(s.id)}>Preview source video</button>:<span>Choose replacement photo or video</span>}</div>
      <small>{origin==='blood'?<>Reference {seconds(s.referenceStartMs)}–{seconds(s.referenceEndMs)}s · {s.boundaryStrength===null?'start':'cut strength '+Math.round(s.boundaryStrength/10)+'/100'} · visual change {Math.round(s.motionChange/10)}/100</>:<>Replaceable media slot {i+1} · photo or video</>}</small>
      {s.boundarySuggestion&&<fieldset className={styles.shotEffect}><legend>Inferred overlap suggestion</legend>
       <small>{origin==='blood'?'Local visual match':'Saved recipe evidence'}: {s.boundarySuggestion.kind} · {s.boundarySuggestion.fit} fit · sampled {seconds(s.boundarySuggestion.startMs)}–{seconds(s.boundarySuggestion.endMs)}s. Not original project settings or a probability.</small>
       <label><input type="checkbox" aria-label={s.id+' use inferred overlap'} disabled={locked} checked={s.boundarySuggestion.selected} onChange={e=>modify({...template,shots:template.shots.map(x=>x.id===s.id?{...x,boundarySuggestion:{...s.boundarySuggestion!,selected:e.target.checked}}:x)})}/> Use this two-source overlap (original effect)</label>
       <label>Overlap effect<select aria-label={s.id+' overlap effect'} disabled={locked} value={s.boundarySuggestion.effect} onChange={e=>modify({...template,shots:template.shots.map(x=>x.id===s.id?{...x,boundarySuggestion:{...s.boundarySuggestion!,effect:e.target.value as BoundaryTransitionRecipe['transitions'][number]['kind']}}:x)})}>{BOUNDARY_TRANSITION_KINDS.map(k=><option key={k}>{k}</option>)}</select></label>
       <label>Overlap duration (ms)<input aria-label={s.id+' overlap duration'} type="number" min="100" max="1000" step="25" disabled={locked} value={s.boundarySuggestion.durationMs} onChange={e=>{const n=Number(e.target.value);if(Number.isSafeInteger(n)&&n>=100&&n<=1000)modify({...template,shots:template.shots.map(x=>x.id===s.id?{...x,boundarySuggestion:{...s.boundarySuggestion!,durationMs:n}}:x)})}}/></label>
       <small>Selected overlap replaces the adjoining single-source transition edges and shortens the output by its duration. Base clips remain muted and layer-free. Review the real rendered preview before applying.</small>
      </fieldset>}
      <LengthField shot={s} disabled={locked} commit={durationMs=>modify({...template,shots:template.shots.map(x=>x.id===s.id?{...x,durationMs}:x)})}/>
      <label>Replacement<select aria-label={s.id+' replacement footage'} disabled={locked} value={a?b.assetId:''} onChange={e=>bind(s.id,{assetId:e.target.value,inMs:0,speed:1})}><option value="">Select local media…</option>{selectable.map(a=><option key={a.meta.id} value={a.meta.id}>{a.meta.name} ({assetKind(a.meta)==='image'?'photo':seconds(a.meta.durationMs)+'s'})</option>)}</select></label>
      {!image&&<><label>Source start (s)<input aria-label={s.id+' source start seconds'} type="number" min="0" max="3600" step=".001" disabled={locked} value={b.inMs/1000} onChange={e=>{const n=Math.round(Number(e.target.value)*1000);if(Number.isSafeInteger(n)&&n>=0&&n<=3600000)bind(s.id,{inMs:n})}}/></label>
      <label>Speed<select aria-label={s.id+' replacement speed'} disabled={locked} value={b.speed} onChange={e=>bind(s.id,{speed:Number(e.target.value) as Speed})}><option value="0.5">0.5×</option><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label></>}
      {a&&!image&&(!Number.isSafeInteger(s.durationMs*b.speed)||s.durationMs*b.speed<100||b.inMs+s.durationMs*b.speed>a.meta.durationMs)&&<small className={styles.error}>Short footage: adjust duration, start or speed, or auto-fill again.</small>}
      {credit&&<p className={styles.sourceCredit}>Source: {credit.title} · {credit.creator} · {credit.license.toUpperCase()}. Keep the original attribution with your edit.</p>}
      <details className={styles.shotEffect}><summary>Crop &amp; effects: {v.motion} · {v.transitionIn} / {v.transitionOut}</summary><div className={styles.styleControls}><label>Fit<select aria-label={s.id+' crop fit'} disabled={locked} value={f.fit} onChange={e=>frameSlot(s.id,{fit:e.target.value as Framing['fit']})}><option value="cover">Fill / crop</option><option value="contain">Fit / show entire source</option></select></label><label>Scale<input aria-label={s.id+' crop scale'} type="range" min={.25} max={3} step=".05" value={f.scale} disabled={locked} onChange={e=>frameSlot(s.id,{scale:Number(e.target.value)})}/></label><label>Horizontal position<input aria-label={s.id+' crop x'} type="range" min={-1} max={1} step=".05" value={f.x} disabled={locked} onChange={e=>frameSlot(s.id,{x:Number(e.target.value)})}/></label><label>Vertical position<input aria-label={s.id+' crop y'} type="range" min={-1} max={1} step=".05" value={f.y} disabled={locked} onChange={e=>frameSlot(s.id,{y:Number(e.target.value)})}/></label></div><TemplateStyleControls style={s.style} disabled={locked} label={s.id} onChange={style=>modify({...template,shots:template.shots.map(x=>x.id===s.id?{...x,style}:x)})}/></details>
     </div>
    })}</div>
    <p>Replacement frames default to filling the canvas. Audio starts muted. Wipes reveal against black, not cross-dissolves. Preview renders locally. Selected inferred overlaps are rendered with actual Blood boundary effects; no music, proprietary effects or original project parameters are recovered. Applying is optional and every shot remains editable.</p>
    <div className={styles.applyBar}><span>{filled}/{template.shots.length} slots filled</span><button type="button" data-primary={!renderedPreview} disabled={locked||bindings.length!==template.shots.length||filled!==template.shots.length} onClick={()=>void preview()}>{renderedPreview?'Render preview again':'Preview actual edit'}</button><button data-primary="true" disabled={locked||bindings.length!==template.shots.length||filled!==template.shots.length||(hasSelected&&!renderedPreview)} aria-label="Apply template to timeline" onClick={()=>void apply()}>Apply template to timeline</button></div>
  </>}
 </details>
}
