'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Copy,Film,Plus,Save,Trash2,RefreshCw} from 'lucide-react';
import {listLocalProjects,saveLocalProject,loadLocalProject,deleteLocalProject,duplicateLocalProject,getLocalRecovery,saveLocalRecovery,loadLocalRecovery,clearLocalRecovery,loadProject,MAX_SAVED_LOCAL_PROJECTS,type LocalProjectSummary,type SavedProject} from '@/lib/manual-editor/storage';
import {projectDuration,type Project} from '@/lib/manual-editor/timeline';
import type {LocalAsset,StoredAsset} from '@/lib/manual-editor/media';
import styles from './manual-editor.module.css';

type Props={accountId:string|null;project:Project;assets:LocalAsset[];disabled:boolean;active:boolean;gallery:boolean;onRestore:(saved:SavedProject)=>void;onNew:()=>void;onClose:()=>void;onBusy:(busy:boolean)=>void;onAutoBusy:(busy:boolean)=>void};
type Snapshot={json:string;blobs:Blob[]};
type LegacySummary={name:string;durationMs:number;aspect:Project['aspect'];assetCount:number};
function snapshot(project:Project,assets:readonly StoredAsset[]):Snapshot{return {json:JSON.stringify([project,assets.map(a=>a.meta)]),blobs:assets.map(a=>a.blob)}}
function matches(a:Snapshot|null,b:Snapshot){return !!a&&a.json===b.json&&a.blobs.length===b.blobs.length&&a.blobs.every((v,i)=>v===b.blobs[i])}
const failure=(e:unknown)=>e instanceof Error?e.message:'Device project storage unavailable.';
const duration=(ms:number)=>{const n=Math.max(0,Math.round(ms/1000));return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')};
function ProjectCard({name,aspect,durationMs,assetCount,updatedAt,kind,onOpen,onDelete,onDuplicate,duplicateDisabled,disabled}:{name:string;aspect:Project['aspect'];durationMs:number;assetCount:number;updatedAt?:number;kind:'Saved project'|'Recovery draft'|'Legacy copy';onOpen:()=>void;onDelete?:()=>void;onDuplicate?:()=>void;duplicateDisabled?:boolean;disabled:boolean}){
 return <article className={styles.projectCard}>
  <button type="button" className={styles.projectOpen} aria-label={kind==='Recovery draft'?'Resume draft '+name:kind==='Legacy copy'?'Open earlier device copy '+name:'Open '+name} disabled={disabled} onClick={onOpen}>
   <div className={styles.projectArtwork} aria-hidden="true"><span style={{aspectRatio:aspect.replace(':',' / ')}}><Film size={23}/></span><small>{aspect}</small><b>{duration(durationMs)}</b></div>
   <div className={styles.projectMeta}><small>{kind}</small><strong>{name}</strong><span>{assetCount} {assetCount===1?'media file':'media files'}{updatedAt?' · '+new Date(updatedAt).toLocaleString():''}</span></div>
  </button>{onDelete&&<button type="button" className={styles.projectDelete} aria-label={(kind==='Recovery draft'?'Discard draft ':'Delete project ')+name} title={kind==='Recovery draft'?'Discard draft':'Delete saved project'} disabled={disabled} onClick={onDelete}><Trash2 size={15}/></button>}
  {onDuplicate&&<button type="button" className={styles.projectDuplicate} aria-label={'Duplicate project '+name} title={duplicateDisabled?'Six named slots are full. Delete a project to free a slot.':'Create an independent copy of this saved edit'} disabled={disabled||duplicateDisabled} onClick={onDuplicate}><Copy size={13}/> Duplicate</button>}
 </article>
}
export default function ManualProjectLibrary({accountId,project,assets,disabled,active,gallery,onRestore,onNew,onClose,onBusy,onAutoBusy}:Props){
 const [slots,setSlots]=useState<LocalProjectSummary[]>([]),[selected,setSelected]=useState<LocalProjectSummary|null>(null),[recovery,setRecovery]=useState<LocalProjectSummary|null>(null),[legacy,setLegacy]=useState<LegacySummary|null>(null);
 const [ready,setReady]=useState(false),[loading,setLoading]=useState(true),[resolved,setResolved]=useState(false),[working,setWorking]=useState(false),[status,setStatus]=useState('Checking device storage…'),[error,setError]=useState(''),[autoTick,setAutoTick]=useState(0);
 const mounted=useRef(false),workingRef=useRef(false),auto=useRef(false),autoTask=useRef<Promise<void>|null>(null),resolvedRef=useRef(false),revision=useRef<number|null>(null),saved=useRef<Snapshot|null>(null),draft=useRef<Snapshot|null>(null),scopeRef=useRef(accountId);
 const content=assets.length>0||project.clips.length>0||project.captions.length>0||project.name!=='Untitled edit'||project.aspect!=='9:16'||Boolean(selected);
 const currentSnapshot=snapshot(project,assets),isSaved=matches(saved.current,currentSnapshot),isDraft=matches(draft.current,currentSnapshot);
 const latestSnapshot=useRef(currentSnapshot);latestSnapshot.current=currentSnapshot;
 const markResolved=(value:boolean)=>{resolvedRef.current=value;setResolved(value)};
 const media=()=>assets.map(a=>({meta:a.meta,blob:a.blob}));
 const still=(scope:string|null)=>mounted.current&&scopeRef.current===scope;
 // A same-document account switch may unmount the editor before the debounce.
 // Best effort only: preserve the last committed in-memory timeline in its old
 // scope, never overwrite an unreviewed or concurrent recovery. The normal
 // beforeunload warning remains for page exits (asynchronous IDB is not guaranteed).
 const pendingExit=useRef<{scope:string|null;project:Project;assets:StoredAsset[]}|null>(null);
 pendingExit.current=!gallery&&ready&&resolved&&content&&!isSaved&&!isDraft?{scope:accountId,project,assets:media()}:null;
 useEffect(()=>()=>{const next=pendingExit.current;if(next&&!workingRef.current&&!auto.current){void saveLocalRecovery(next.scope,next.project,next.assets,revision.current).catch(()=>{})}},[]);
 async function readGallery(scope:string|null){
  const [s,r]=await Promise.all([listLocalProjects(scope),getLocalRecovery(scope)]);
  if(!still(scope))return;
  setSlots(s);setRecovery(r);revision.current=r?.revision??null;markResolved(!r);draft.current=null;setReady(true);setStatus(r?'A recovery draft is available. Resume it or keep it safely in the library.':'Choose a saved project or start a new edit.');setError('');
  try{const old=await loadProject(scope);if(still(scope))setLegacy(old?{name:old.project.name,durationMs:projectDuration(old.project),aspect:old.project.aspect,assetCount:old.assets.length}:null)}
  catch(e){if(still(scope)){setLegacy(null);setError('Earlier device copy could not be read: '+failure(e))}}
 }
 useEffect(()=>{mounted.current=true;scopeRef.current=accountId;setReady(false);setLoading(true);markResolved(false);setSelected(null);setSlots([]);setRecovery(null);setLegacy(null);setError('');setStatus('Checking device storage…');revision.current=null;saved.current=null;draft.current=null;
  let cancelled=false;void readGallery(accountId).catch(e=>{if(!cancelled&&still(accountId)){setError(failure(e));setStatus('Device storage unavailable. You can still edit and export without a saved project.')}}).finally(()=>{if(!cancelled&&still(accountId))setLoading(false)});
  return()=>{cancelled=true;mounted.current=false};
 },[accountId]);
 useEffect(()=>{if(!ready||!resolved||disabled||!active||gallery||working||!content||isSaved||isDraft)return;
  const scope=accountId,bytes=media(),captured=currentSnapshot;const timer=setTimeout(()=>{if(workingRef.current||auto.current||!still(scope))return;auto.current=true;
   // Publish the promise before React's busy update. A user can press Save
   // at exactly this point; explicit work must join this recovery write,
   // not be dropped because the auto.current ref flipped between events.
   const task=Promise.resolve().then(async()=>{
    try{if(!still(scope))return;const next=await saveLocalRecovery(scope,project,bytes,revision.current);if(still(scope)){revision.current=next.revision;draft.current=captured;setRecovery(next);if(!workingRef.current)setStatus('Draft autosaved on this device.');setError('')}}
    catch(e){if(still(scope)){setError(failure(e));if(!workingRef.current)setStatus('Autosave paused. Your current edit remains open; save a new named project or return after reviewing.');markResolved(false)}}
    finally{auto.current=false;if(autoTask.current===task)autoTask.current=null;if(still(scope)){onAutoBusy(false);setAutoTick(x=>x+1)}}
   });
   autoTask.current=task;onAutoBusy(true);setStatus('Saving recovery draft…');
  },1600);return()=>clearTimeout(timer);
 },[ready,resolved,disabled,active,gallery,working,project,assets,accountId,recovery?.revision,autoTick,isSaved,isDraft,content]);
 useEffect(()=>{if(gallery||!content||isSaved||isDraft)return;const protect=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};window.addEventListener('beforeunload',protect);return()=>window.removeEventListener('beforeunload',protect)},[gallery,content,isSaved,isDraft]);
 // This only deletes a draft opened or created by this editor, with the exact
 // observed revision. A different tab's change or an older unreviewed draft
 // is never consumed just because an explicit project was saved.
 async function clearOwnDraft(scope:string|null){
  if(!resolvedRef.current||revision.current===null)return;
  try{await clearLocalRecovery(scope,revision.current);if(still(scope)){revision.current=null;draft.current=null;setRecovery(null)}}
  catch{if(still(scope)){markResolved(false);setStatus('Saved project kept. Another editor may have changed the recovery draft; it was not removed.')}}
 }
 async function close(scope:string|null,message:string,removeDraft:boolean){
  if(removeDraft)await clearOwnDraft(scope);
  if(!still(scope))return;saved.current=null;draft.current=null;setSelected(null);setStatus(message);onClose();
  try{await readGallery(scope);if(still(scope))setStatus(message)}
  catch(e){if(still(scope)){setReady(false);setError(failure(e))}}
 }
 async function action(kind:'save'|'save-copy'|'save-close'|'back'|'discard-edit'|'open'|'legacy'|'delete'|'duplicate'|'recover'|'discard'|'refresh'|'new',slot?:LocalProjectSummary){
  if(disabled||workingRef.current||loading)return;
  const explicitEditorAction=['save','save-copy','save-close','back','discard-edit'].includes(kind);
  if(auto.current&&!explicitEditorAction){setStatus('Recovery save in progress. Try again when it finishes.');return}
  if(kind==='new'){saved.current=null;draft.current=null;setSelected(null);setStatus(ready?(resolved?'New edit ready.':'Earlier recovery is protected; autosave is paused for this edit.'):'Editing without device storage.');setError('');onNew();return}
  if(kind==='discard-edit'&&content&&!window.confirm('Discard the current unsaved edit and its own recovery draft? Saved projects and any earlier recovery draft remain unchanged.'))return;
  if(kind==='delete'&&!window.confirm('Delete this saved project and its local media references? Other projects and original files stay unchanged.'))return;
  if(kind==='discard'&&!window.confirm('Discard this recovery draft? Explicit saved projects remain unchanged.'))return;
  if(!ready&&kind!=='refresh'&&kind!=='discard-edit'&&kind!=='back')return;
  const scope=accountId,pending=autoTask.current;workingRef.current=true;setWorking(true);onBusy(true);setError('');
  try{
   if(pending){
    setStatus('Finishing recovery save before your requested action…');await pending;
    if(!still(scope))return;
    if(!matches(currentSnapshot,latestSnapshot.current))throw Error('Your edit changed while saving the recovery draft. Review the current timeline and save again; no changes were discarded.');
    setError('');
   }
   if(kind==='save'||kind==='save-copy'||kind==='save-close')setStatus('Saving project…');
   if(kind==='save'||kind==='save-copy'||kind==='save-close'){
    const target=kind==='save-copy'?null:selected;const captured=currentSnapshot;
    const result=await saveLocalProject(scope,project,media(),target?{id:target.id,expectedRevision:target.revision}:undefined);
    if(still(scope)){setSelected(result);saved.current=captured;setStatus('Project saved in device library.');setSlots(v=>[result,...v.filter(s=>s.id!==result.id)])}
    // Remove only our own old draft when its content is now in a saved slot.
    if(kind==='save-close'){await close(scope,'Project saved. Choose a project to keep editing.',true);return}
    await clearOwnDraft(scope)
   }else if(kind==='back'){
    if(!content||isSaved){await close(scope,isSaved?'Project saved.':'Choose a project.',isSaved);return}
    if(!ready||!resolvedRef.current)throw Error('Your current edit is still open. Earlier recovery or unavailable storage prevents a safe draft save. Save & return as a named project, or explicitly discard this edit.');
    if(!matches(draft.current,currentSnapshot)){const next=await saveLocalRecovery(scope,project,media(),revision.current);if(still(scope)){revision.current=next.revision;draft.current=currentSnapshot;setRecovery(next)}}
    await close(scope,'Current edit kept as a recovery draft.',false);return
   }else if(kind==='discard-edit'){await close(scope,'Current edit discarded; saved projects unchanged.',true);return}
   else if(kind==='open'&&slot){const result=await loadLocalProject(scope,slot.id);if(!result)throw Error('This project no longer exists. Refresh library.');if(still(scope)){onRestore(result);setSelected(result.summary);saved.current=snapshot(result.project,result.assets);draft.current=null;setStatus(resolved?'Saved project opened.':'Saved project opened. Earlier recovery is protected; autosave paused.')}}
   else if(kind==='legacy'){const result=await loadProject(scope);if(!result)throw Error('The earlier device copy no longer exists.');if(still(scope)){onRestore(result);setSelected(null);saved.current=snapshot(result.project,result.assets);draft.current=null;setStatus('Earlier device copy opened. Save as a named project to add it to this gallery.')}}
   else if(kind==='recover'){const result=await loadLocalRecovery(scope);if(!result)throw Error('Recovery is no longer available. Refresh library.');if(still(scope)){onRestore(result);setSelected(null);saved.current=null;revision.current=result.summary.revision;draft.current=snapshot(result.project,result.assets);setRecovery(result.summary);markResolved(true);setStatus('Recovery draft restored. Save as a named project to keep it.')}}
   else if(kind==='duplicate'&&slot){setStatus('Duplicating saved project…');const result=await duplicateLocalProject(scope,slot.id,slot.revision);if(still(scope)){setSlots(v=>[result,...v]);setStatus('Project duplicated as '+result.name+'. Original, media and recovery kept unchanged.')}}
   else if(kind==='delete'&&slot){await deleteLocalProject(scope,slot.id,slot.revision);if(still(scope)){setSlots(v=>v.filter(s=>s.id!==slot.id));setStatus('Saved project removed.')}}
   else if(kind==='discard'&&recovery){await clearLocalRecovery(scope,recovery.revision);if(still(scope)){revision.current=null;setRecovery(null);draft.current=null;markResolved(true);setStatus('Recovery discarded. Saved projects unchanged.')}}
   else if(kind==='refresh'){await readGallery(scope)}
  }catch(e){if(still(scope))setError(failure(e))}
  finally{workingRef.current=false;if(still(scope)){setWorking(false);onBusy(false)}}
 }
 const editorLocked=disabled||working||loading,locked=editorLocked||auto.current,canSave=ready&&!editorLocked&&(!!selected||slots.length<MAX_SAVED_LOCAL_PROJECTS);
 if(gallery)return <div className={styles.projectGallery} aria-label="Device project gallery">
  <div className={styles.galleryTitle}><div><span className={styles.eyebrow}>YOUR WORKSPACE</span><h2>Projects</h2><p>Jump back into an edit or start something new.</p></div><button type="button" disabled={locked} onClick={()=>void action('refresh')}><RefreshCw size={14}/> Refresh library</button></div>
  <div className={styles.projectGrid}>
   <button type="button" className={styles.newProject} aria-label="New project" onClick={()=>void action('new')} disabled={locked}><span><Plus size={29}/></span><strong>New project</strong><small>Open an empty timeline</small></button>
   {recovery&&<ProjectCard {...recovery} kind="Recovery draft" disabled={locked||!ready} onOpen={()=>void action('recover')} onDelete={()=>void action('discard')}/>}
   {slots.map(s=><ProjectCard key={s.id} {...s} kind="Saved project" disabled={locked||!ready} onOpen={()=>void action('open',s)} onDelete={()=>void action('delete',s)} onDuplicate={()=>void action('duplicate',s)} duplicateDisabled={slots.length>=MAX_SAVED_LOCAL_PROJECTS}/>)}
   {legacy&&<ProjectCard {...legacy} kind="Legacy copy" disabled={locked||!ready} onOpen={()=>void action('legacy')}/>}
  </div>
  <p className={styles.galleryStatus} aria-live="polite">{loading?'Reading device projects…':status}</p>{error&&<p className={styles.error} role="alert">{error}</p>}
  {!loading&&!slots.length&&!recovery&&!legacy&&ready&&<p className={styles.galleryEmpty}>No saved projects yet. Create a project and save it to see it here.</p>}
  {slots.length>=MAX_SAVED_LOCAL_PROJECTS&&<p className={styles.micro}>Six named slots are full. Delete a saved project to create or duplicate another named edit. Your current saves remain intact.</p>}
  <p className={styles.micro}>Device only · {slots.length}/{MAX_SAVED_LOCAL_PROJECTS} saved projects and one recovery draft in this browser and {accountId?'account':'guest'} scope. Nothing is uploaded. Download finished videos separately; clearing browser data can remove saved edits.</p>
 </div>;
 return <div className={styles.projectLibrary} aria-label="Device project library">
  <div className={styles.libraryControls}><button type="button" disabled={editorLocked} onClick={()=>void action('back')}><ArrowLeft size={15}/> Projects</button><span className={styles.libraryName}>{selected?'Saved project · '+selected.name:'New or recovered edit'}</span><div className={styles.actions}><button type="button" disabled={!canSave} onClick={()=>void action('save')}><Save size={15}/> Save project</button><button type="button" className={styles.saveReturn} disabled={!canSave} onClick={()=>void action('save-close')}>Save &amp; return</button></div></div>
  <div className={styles.libraryStatus}><p aria-live="polite" aria-label="Device recovery status">{status}{!resolved&&ready?' Earlier recovery is protected; save a named project instead of replacing it.':''}</p>{selected&&<button type="button" disabled={editorLocked||!ready||slots.length>=MAX_SAVED_LOCAL_PROJECTS} onClick={()=>void action('save-copy')}>Save as new project</button>}<button type="button" disabled={editorLocked} onClick={()=>void action('discard-edit')}>Discard edit &amp; return</button></div>
  {!canSave&&!editorLocked&&ready&&slots.length>=MAX_SAVED_LOCAL_PROJECTS&&!selected&&<p className={styles.micro}>Six named slots are full. Return with the recovery draft if possible, then delete a saved project to free a slot.</p>}
  {error&&<p className={styles.error} role="alert">{error}</p>}
 </div>
}
