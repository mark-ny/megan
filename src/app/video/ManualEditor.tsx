'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type KeyboardEvent,type PointerEvent,type DragEvent} from 'react';
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,ArrowUpRight,Clapperboard,Download,Film,ImageIcon,Music2,MonitorPlay,Pause,Play,Plus,Redo2,Scissors,ShieldCheck,Trash2,Undo2,Volume2} from 'lucide-react';
import {addTimelineMarker,removeTimelineMarker,appendClip,clipDuration,createProject,locatePlayhead,moveClip,newId,parseProjectJson,projectDuration,validateAssetMetadata,removeCaption,removeClip,splitClip,trimClip,updateClip,upsertCaption,validateProject,MAX_ASSETS,MAX_CLIPS,MAX_DURATION_MS,DEFAULT_CLIP_VISUAL,DEFAULT_CAPTION_STYLE,updateClipVisual,updateClipCrop,updateVideoOverlayCrop,updateVideoOverlayChromaKey,editMotionVisualAt,upsertMotionKey,removeMotionKey,clearMotionKeys,updateClipTemplateStyle,updateCaptionStyle,assetKind,assetIsUsed,upsertImageOverlay,removeImageOverlay,updateImageOverlayVisual,upsertAudioTrack,removeAudioTrack,MAX_IMAGE_OVERLAYS,MAX_AUDIO_TRACKS,MAX_VIDEO_OVERLAY_MS,upsertVideoOverlay,removeVideoOverlay,setIndependentLayerFlag,moveImageOverlayStack,MIN_CLIP_MS,TRACK_MIMES,type AssetMetadata,type ClipVisual,type CaptionStyle,type Aspect,type Caption,type Project,type Speed} from '@/lib/manual-editor/timeline';
import {disposeMedia,inspectMedia,inspectTrackMedia,restoreMedia,type LocalAsset} from '@/lib/manual-editor/media';
import {clearProject,saveProject} from '@/lib/manual-editor/storage';
import {drawManualFrame,exportManualVideo,manualDimensions,manualExportSupport,manualColorAdjustmentsSupported,type ManualPlaybackAssessment} from '@/lib/manual-editor/export';
import styles from './manual-editor.module.css';
import {MarkerLane,MarkerList} from './TimelineMarkers';
import {outputFrameCount,outputFrameIndex,outputFrameUs,stepOutputFrame} from '@/lib/manual-editor/output-frames';
import {planFrames,sampleSourceFrameCenter} from '@/lib/manual-editor/offline/plan';
import IndependentLayerControls from './IndependentLayerControls';
import VideoCropControls from './VideoCropControls';
import {VideoOverlayInspector,VideoOverlayRow} from './ManualVideoOverlay';
import {loadVideoOverlayFrames,disposeVideoOverlayFrames,videoOverlayKey,type VideoOverlayFrames} from '@/lib/manual-editor/video-overlay-render';
import ManualOverlayCanvas from './ManualOverlayCanvas';
import MotionKeyframeEditor from './MotionKeyframeEditor';
import CaptionStyleControls from './CaptionStyleControls';
import ManualCaptionTimeline from './ManualCaptionTimeline';
import PrimaryClipTrimHandles from './PrimaryClipTrimHandles';
import {duplicateCaption,type CaptionEdit} from '@/lib/manual-editor/caption-editing';
import {motionVisualAt,installMotionBloodEase,motionBloodReady,type MotionKeyframe} from '@/lib/manual-editor/motion-keyframes';
import {loadCreativeBloodKernel} from '@/lib/manual-editor/creative-blood';
import ManualTrackRows,{type AudioEditMode} from './ManualTrackRows';
import ManualVoiceover from './ManualVoiceover';
import {planVoiceover,type VoiceoverTicket} from '@/lib/manual-editor/voiceover';
import {ImageTrackInspector,AudioTrackInspector,type TrackSelection} from './ManualTrackInspector';
import {audioTrackAudible} from '@/lib/manual-editor/audio-volume-keyframes';
import {loadOverlayImages,disposeOverlayImages,createManualTrackPreview,type ManualTrackPreview} from '@/lib/manual-editor/track-render';
import type {SavedAssetUse} from '@/components/SavedAssetLibrary';
import {attributionFromSavedAsset,type PendingEditorAsset} from '@/lib/manual-editor/asset-attribution';
import ManualProjectLibrary from './ManualProjectLibrary';
import MediaBinOrganizer from './MediaBinOrganizer';
import dynamic from 'next/dynamic';
import {boundaryModeReason} from '@/lib/manual-editor/boundary-edit-document';
const BoundaryTransitionStudio=dynamic(()=>import('./BoundaryTransitionStudio'),{loading:()=> <p role='status'>Loading boundary transition studio…</p>});
const EditorAssetAssistant=dynamic(()=>import('./EditorAssetAssistant'),{loading:()=> <p role='status'>Loading asset assistant…</p>});
import {validateBoundaryTransitionRecipe,type BoundaryTransitionRecipe} from '@/lib/manual-editor/creative-transition';
import ReferenceTemplateExtractor from './ReferenceTemplateExtractor';
import TemplateStyleControls from './TemplateStyleControls';
import AdvancedTimingControls from './AdvancedTimingControls';
import AudioExtractionControls from './AudioExtractionControls';
import {planExtractAudio,applyExtractAudio,type ExtractAudioMode} from '@/lib/manual-editor/audio-extract';
import {audioExtractionSupported} from '@/lib/manual-editor/audio-extract-native';
import {applySteppedRamp,insertFreeze,planFreeze} from '@/lib/manual-editor/advanced-timing';
import {applyReverse,planReverse,MAX_REVERSE_SOURCE_MS} from '@/lib/manual-editor/reverse-clip';
import {offlineTimingSupport} from '@/lib/manual-editor/offline/support';
import CreativeLookPresets from './CreativeLookPresets';
import {useManualTimelineAnalysis,TimelineAnalysisControl,TimelineMediaStrip} from './TimelineMediaAnalysis';

const seconds=(ms:number)=> (ms/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
const clock=(ms:number)=>{const n=Math.max(0,Math.round(ms));return String(Math.floor(n/60000)).padStart(2,'0')+':'+String(Math.floor(n/1000)%60).padStart(2,'0')+'.'+String(Math.floor(n%1000/10)).padStart(2,'0')};
const err=(e:unknown)=>e instanceof Error?e.message:'Something went wrong. Your project is still here.';
const ratio=(a:Aspect)=>a.replace(':',' / ');
const historyLimit=30;
type Output={url:string;mime:string;extension:'mp4'|'webm';width:number;height:number;size:number;durationMs:number;playback:ManualPlaybackAssessment;projectName:string};
const ms=(s:string)=>{if(!s.trim()||!Number.isFinite(Number(s)))throw Error('Enter valid seconds.');return Math.round(Number(s)*1000)};
// Let the lightweight recording panel paint before allocating native decoders.
// Abort and a bounded timer also release the gate if the page leaves foreground.
function settleExportUI(signal:AbortSignal){return new Promise<void>((resolve,reject)=>{
 let first=0,second=0,done=false;const finish=(error?:unknown)=>{if(done)return;done=true;cancelAnimationFrame(first);cancelAnimationFrame(second);clearTimeout(timer);signal.removeEventListener('abort',abort);error?reject(error):resolve()};
 const abort=()=>finish(signal.reason??new DOMException('Export cancelled.','AbortError'));
 const timer=setTimeout(()=>finish(),120);signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return}
 first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>finish())})
})}

export default function ManualEditor({accountId,active:studioActive,pendingAsset,onClearPending}:{accountId:string|null;active:boolean;pendingAsset?:PendingEditorAsset|null;onClearPending?:(requestId:string)=>void}){
 const [galleryOpen,setGalleryOpen]=useState(true),[assistantOpen,setAssistantOpen]=useState(false),[assistantOpened,setAssistantOpened]=useState(false),[boundaryOpen,setBoundaryOpen]=useState(false);const active=studioActive&&!galleryOpen&&!boundaryOpen;
 const [boundarySeed,setBoundarySeed]=useState<BoundaryTransitionRecipe|undefined>();
 useEffect(()=>{setBoundaryOpen(false);setBoundarySeed(undefined)},[accountId]);
 const [project,setProject]=useState<Project>(()=>createProject()),[assets,setAssets]=useState<LocalAsset[]>([]),[selected,setSelected]=useState(''),[position,setPosition]=useState(0),[playing,setPlaying]=useState(false),[past,setPast]=useState<Project[]>([]),[future,setFuture]=useState<Project[]>([]);
 const [selectedTrack,setSelectedTrack]=useState<TrackSelection|null>(null),[canvasManipulating,setCanvasManipulating]=useState(false),[audioEditMode,setAudioEditMode]=useState<AudioEditMode>('trim');
 const [videoOverlayState,setVideoOverlayState]=useState<'ready'|'loading'|'error'>('ready');
 const [overlayState,setOverlayState]=useState<'ready'|'loading'|'error'>('ready');
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('Local editor ready. Your files stay on this device.'),[height,setHeight]=useState<360|720>(360),[output,setOutput]=useState<Output|null>(null),[support,setSupport]=useState<ReturnType<typeof manualExportSupport>|null>(null);
 const [outputPrevious,setOutputPrevious]=useState(false),[zoom,setZoom]=useState(0),[thumbs,setThumbs]=useState<Record<string,string>>({}),[dropTarget,setDropTarget]=useState('');
 const [trimIn,setTrimIn]=useState('0'),[trimOut,setTrimOut]=useState('0'),[captionText,setCaptionText]=useState(''),[captionStart,setCaptionStart]=useState('0'),[captionEnd,setCaptionEnd]=useState('1'),[captionId,setCaptionId]=useState(''),[editName,setEditName]=useState('');
 const thumbnailCache=useRef(new Map<string,string>()),draggedClip=useRef(''),exportPanel=useRef<HTMLElement>(null);
 const overlayFileInput=useRef<HTMLInputElement>(null),trackFileInput=useRef<HTMLInputElement>(null),fileInput=useRef<HTMLInputElement>(null),jsonInput=useRef<HTMLInputElement>(null),video=useRef<HTMLVideoElement>(null),resultVideo=useRef<HTMLVideoElement>(null),canvas=useRef<HTMLCanvasElement>(null),progressEl=useRef<HTMLProgressElement>(null);
 const mounted=useRef(false),activeRef=useRef(active),previewSuspended=useRef(false),exportingRef=useRef(false),restoreTimer=useRef<ReturnType<typeof setTimeout>|null>(null),assetsRef=useRef<LocalAsset[]>([]),outputRef=useRef<string>(''),operation=useRef<AbortController|null>(null);
 activeRef.current=active;
 const current=useRef({project,assets,position,playing});current.current={project,assets,position,playing};
 const playPos=useRef(0),isPlaying=useRef(false),slot=useRef<string>(''),pending=useRef<number|null>(null),anim=useRef<number>(0),lastPaint=useRef(0),lastUi=useRef(0);
 const canvasDraft=useRef<{base:Project;preview:Project}|null>(null);
 const videoOverlayFrames=useRef<VideoOverlayFrames|null>(null);
 const overlayImages=useRef(new Map<string,ImageBitmap>()),trackPreview=useRef<ManualTrackPreview|null>(null),trackPreparing=useRef<AbortController|null>(null),lastTrackAdvance=useRef(0);
 const metadata=useMemo(()=>assets.map(a=>a.meta),[assets]),videoAssets=useMemo(()=>assets.filter(a=>assetKind(a.meta)==='video'),[assets]);
 const scopeRef=useRef(accountId);scopeRef.current=accountId;
 const [extractSupported,setExtractSupported]=useState(false);useEffect(()=>setExtractSupported(audioExtractionSupported()),[]);
 const [offlineSupport,setOfflineSupport]=useState<ReturnType<typeof offlineTimingSupport>|null>(null),[pitchAccepted,setPitchAccepted]=useState(false);
 const timingMode=project.localExportMode==='offline-timing',timingRequiresPitch=timingMode&&project.clips.some(c=>c.speed!==1);
 useEffect(()=>setPitchAccepted(false),[project]);
 const duration=projectDuration(project),chosen=selectedTrack?undefined:project.clips.find(c=>c.id===selected),chosenAsset=assets.find(a=>a.meta.id===chosen?.assetId),located=locatePlayhead(project,position);
 const activeAsset=assets.find(a=>a.meta.id===located?.clip.assetId);
 const chosenOverlay=selectedTrack?.kind==='image'?project.overlays?.find(c=>c.id===selectedTrack.id):undefined;
 const chosenVideoOverlay=selectedTrack?.kind==='video'?project.videoOverlays?.find(c=>c.id===selectedTrack.id):undefined;
 const chosenAudio=selectedTrack?.kind==='audio'?project.audioTracks?.find(c=>c.id===selectedTrack.id):undefined;
 const chosenIndependent=chosenOverlay??chosenAudio??chosenVideoOverlay;
 const chosenTrackAsset=assets.find(a=>a.meta.id===(chosenOverlay??chosenAudio??chosenVideoOverlay)?.assetId);
 const videoOverlayTrimKey=project.videoOverlays?.[0]&&!project.videoOverlays[0].hidden?videoOverlayKey(project.videoOverlays[0]):'';
 const overlayKeys=Array.from(new Set((project.overlays??[]).filter(c=>!c.hidden).map(c=>c.assetId))).sort().join(',');
 const [libraryWorking,setLibraryWorking]=useState(false),[autoSaving,setAutoSaving]=useState(false),[referenceBusy,setReferenceBusy]=useState(false);
 const [voiceoverBusy,setVoiceoverBusy]=useState(false);
 const voiceoverSession=useRef<{ticket:VoiceoverTicket;project:Project;assets:LocalAsset[];accountId:string|null}|null>(null);
 const blockedWithoutReference=Boolean(busy)||libraryWorking||boundaryOpen||voiceoverBusy;
 const blocked=blockedWithoutReference||referenceBusy||canvasManipulating;
 const mediaAnalysis=useManualTimelineAnalysis(videoAssets,{scope:accountId,active,blocked:blocked||autoSaving,playing});
 const [motionEngine,setMotionEngine]=useState<'loading'|'blood'|'fallback'>(()=>motionBloodReady()?'blood':'loading');
 useEffect(()=>{if(!active)return;if(motionBloodReady()){setMotionEngine('blood');return}const controller=new AbortController();setMotionEngine('loading');void loadCreativeBloodKernel(controller.signal).then(kernel=>{if(controller.signal.aborted)return;installMotionBloodEase(kernel.ease);setMotionEngine('blood')}).catch(()=>{if(!controller.signal.aborted)setMotionEngine('fallback')});return()=>controller.abort()},[active]);
 const dim=manualDimensions(project.aspect,360);
 const releaseTrackPreview=useCallback(()=>{trackPreparing.current?.abort();trackPreparing.current=null;trackPreview.current?.dispose();trackPreview.current=null},[]);
 const paint=useCallback(()=>{if(previewSuspended.current)return;const c=canvas.current,ctx=c?.getContext('2d'),v=video.current;if(ctx)try{const projectNow=current.current.project,visibleProject=canvasDraft.current?.base===projectNow?canvasDraft.current.preview:projectNow;if((visibleProject.overlays??[]).some(c=>!c.hidden&&!overlayImages.current.has(c.assetId))||visibleProject.videoOverlays?.[0]&&!visibleProject.videoOverlays[0].hidden&&videoOverlayFrames.current?.key!==videoOverlayKey(visibleProject.videoOverlays[0])){ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);return}drawManualFrame(ctx,visibleProject.clips.length&&!v?.seeking?v:null,visibleProject,playPos.current,overlayImages.current,videoOverlayFrames.current)}catch{v?.pause();releaseTrackPreview();isPlaying.current=false;setPlaying(false);setError('Unable to draw this local preview frame.')}
  if(v&&!v.seeking&&v.readyState>=2&&v.videoWidth&&v.videoHeight&&!isPlaying.current){const a=current.current.assets.find(a=>a.url===v.getAttribute('src'));if(a&&!thumbnailCache.current.has(a.meta.id)){try{const t=document.createElement('canvas');t.width=84;t.height=48;const x=t.getContext('2d');if(x){x.fillStyle='#000';x.fillRect(0,0,84,48);const scale=Math.min(84/v.videoWidth,48/v.videoHeight),w=v.videoWidth*scale,h=v.videoHeight*scale;x.drawImage(v,(84-w)/2,(48-h)/2,w,h);const data=t.toDataURL('image/jpeg',.6);thumbnailCache.current.set(a.meta.id,data);setThumbs(o=>({...o,[a.meta.id]:data}));}t.width=0;t.height=0}catch{/* Thumbnail failure must never interrupt editing. */}}}
 },[releaseTrackPreview]);
 const stop=useCallback(()=>{releaseTrackPreview();isPlaying.current=false;setPlaying(false);setPosition(playPos.current);video.current?.pause();cancelAnimationFrame(anim.current)},[releaseTrackPreview]);
 function detachResultVideo(){const result=resultVideo.current;if(result){result.pause();result.removeAttribute('src');result.load()}}
 function releaseOutputUrl(){detachResultVideo();if(outputRef.current)URL.revokeObjectURL(outputRef.current);outputRef.current=''}
 function clearOutput(){releaseOutputUrl();setOutput(null);setOutputPrevious(false)}
 function markPreviousOutput(){if(outputRef.current)setOutputPrevious(true)}
 function clearThumbnails(){thumbnailCache.current.clear();setThumbs({})}
 const releasePreview=useCallback(()=>{stop();if(restoreTimer.current){clearTimeout(restoreTimer.current);restoreTimer.current=null}previewSuspended.current=true;slot.current='';pending.current=null;const v=video.current;if(v){v.pause();v.removeAttribute('src');v.load()}},[stop]);
 const seek=useCallback((raw:number,sampleFrame=false)=>{
  if(restoreTimer.current){clearTimeout(restoreTimer.current);restoreTimer.current=null}if(previewSuspended.current)return;
  trackPreview.current?.pause();
  const data=current.current,p=locatePlayhead(data.project,Math.max(0,Math.min(projectDuration(data.project),raw))),v=video.current;
  playPos.current=Math.max(0,Math.min(projectDuration(data.project),raw));setPosition(playPos.current);
  if(!p||!v){slot.current='';pending.current=null;v?.removeAttribute('src');v?.load();paint();return}
  const media=data.assets.find(a=>a.meta.id===p.clip.assetId);if(!media)return;
  slot.current=p.clip.id;
  // A rounded container PTS can lie just after the authored frame onset.
  // On frame-step sample the authored interval center in the chosen clip,
  // matching the deterministic export, without changing output playhead time.
  const frameIndex=outputFrameIndex(playPos.current,projectDuration(data.project));
  const onFrame=frameIndex!==null&&outputFrameUs(frameIndex)===Math.round(playPos.current*1000);
  const frame=(sampleFrame||onFrame&&!isPlaying.current)&&frameIndex!==null?planFrames(data.project.clips)[frameIndex]:undefined;
  pending.current=(frame&&frame.clipIndex===p.index?sampleSourceFrameCenter(frame,data.project.clips):p.sourceMs)/1000;v.preservesPitch=current.current.project.localExportMode!=='offline-timing';v.playbackRate=p.clip.speed;v.volume=p.clip.volume;
  if(v.getAttribute('src')!==media.url){v.pause();v.src=media.url;v.load();return}
  if(v.readyState>=1){try{v.currentTime=pending.current;pending.current=null;if(isPlaying.current)void v.play().catch(e=>{if(isPlaying.current&&!(e instanceof DOMException&&e.name==='AbortError')){stop();setError(err(e))}})}catch(e){setError(err(e));stop()}}
 },[stop,paint]);
 // Playback time is derived from the actual decoded source rather than a wall-clock animation.
 const tick=useCallback(function step(now:number){
  if(!isPlaying.current)return;
  const data=current.current,v=video.current,p=locatePlayhead(data.project,playPos.current);
  if(p&&v&&pending.current===null&&!v.seeking&&v.readyState>=2&&slot.current===p.clip.id){
   if(v.currentTime*1000>=p.clip.outMs-12||v.ended){
    if(p.index===data.project.clips.length-1){stop();seek(projectDuration(data.project));return}
    seek(p.endMs+0.001);
   }else{
    const next=Math.max(p.startMs,Math.min(p.endMs,p.startMs+(v.currentTime*1000-p.clip.inMs)/p.clip.speed));
    const advanced=next>playPos.current+.01;
    if(advanced){lastTrackAdvance.current=now;if(!v.paused)try{trackPreview.current?.sync(next,p.endMs)}catch(e){stop();setError(err(e));return}}
    else if(v.paused||now-lastTrackAdvance.current>150)trackPreview.current?.pause();
    playPos.current=next;if(now-lastUi.current>=80){setPosition(next);lastUi.current=now;}
   }
  }else trackPreview.current?.pause();
  if(now-lastPaint.current>=1000/24){paint();lastPaint.current=now;}anim.current=requestAnimationFrame(step);
 },[seek,stop,paint]);
 function playback(){
  if(isPlaying.current||trackPreparing.current){stop();return}
  if(!duration||blocked||autoSaving||overlayState!=='ready'||videoOverlayState!=='ready')return;
  resultVideo.current?.pause();
  const begin=()=>{if(!mounted.current||!activeRef.current)return;isPlaying.current=true;setPlaying(true);lastPaint.current=0;lastUi.current=0;lastTrackAdvance.current=performance.now();seek(position>=duration-1?0:position);cancelAnimationFrame(anim.current);anim.current=requestAnimationFrame(tick)};
  if(!(project.audioTracks??[]).some(audioTrackAudible)){begin();return}
  const c=new AbortController();trackPreparing.current=c;setPlaying(true);setNotice('Preparing local audio layers…');
  // Begin in this explicit user gesture so Web Audio can resume even on mobile.
  void createManualTrackPreview(project,new Map(assets.map(a=>[a.meta.id,a])),c.signal).then(preview=>{
   if(c.signal.aborted||!mounted.current||!activeRef.current||trackPreparing.current!==c){preview?.dispose();return}
   trackPreparing.current=null;trackPreview.current=preview;setNotice('Playing video and local audio layers.');begin()
  }).catch(e=>{if(trackPreparing.current===c&&!c.signal.aborted){stop();setError(err(e))}})
 }
 function metadataReady(){const v=video.current;if(!v||previewSuspended.current||pending.current===null)return;const p=locatePlayhead(current.current.project,playPos.current);if(p){v.preservesPitch=current.current.project.localExportMode!=='offline-timing';v.playbackRate=p.clip.speed;v.volume=p.clip.volume}try{v.currentTime=pending.current;pending.current=null;if(isPlaying.current)void v.play().catch(e=>{if(isPlaying.current&&!(e instanceof DOMException&&e.name==='AbortError')){stop();setError(err(e))}})}catch(e){stop();setError(err(e))}}
 useEffect(()=>{mounted.current=true;setSupport(manualExportSupport());setOfflineSupport(offlineTimingSupport());return()=>{mounted.current=false;if(restoreTimer.current)clearTimeout(restoreTimer.current);operation.current?.abort();releaseTrackPreview();disposeOverlayImages(overlayImages.current);overlayImages.current=new Map();disposeVideoOverlayFrames(videoOverlayFrames.current);videoOverlayFrames.current=null;cancelAnimationFrame(anim.current);video.current?.pause();resultVideo.current?.pause();for(const a of assetsRef.current)disposeMedia(a);if(outputRef.current)URL.revokeObjectURL(outputRef.current)}},[releaseTrackPreview]);
 useEffect(()=>{
  const c=new AbortController();
  disposeOverlayImages(overlayImages.current);overlayImages.current=new Map();
  if(!active||busy==='export'||!overlayKeys){setOverlayState('ready');return()=>c.abort()}
  setOverlayState('loading');paint();
  void loadOverlayImages(current.current.project,new Map(assets.map(a=>[a.meta.id,a])),c.signal).then(images=>{
   if(c.signal.aborted){disposeOverlayImages(images);return}
   overlayImages.current=images;setOverlayState('ready');paint()
  }).catch(e=>{if(!c.signal.aborted){setOverlayState('error');setError(err(e))}});
  return()=>{c.abort();disposeOverlayImages(overlayImages.current);overlayImages.current=new Map()}
 },[active,busy==='export',overlayKeys,assets,paint]);
 useEffect(()=>{
  const c=new AbortController();disposeVideoOverlayFrames(videoOverlayFrames.current);videoOverlayFrames.current=null;
  if(!active||busy==='export'||!videoOverlayTrimKey){setVideoOverlayState('ready');return()=>c.abort()}
  setVideoOverlayState('loading');paint();
  void loadVideoOverlayFrames(current.current.project,new Map(assets.map(a=>[a.meta.id,a])),c.signal).then(frames=>{
   if(c.signal.aborted){disposeVideoOverlayFrames(frames);return}
   videoOverlayFrames.current=frames;setVideoOverlayState('ready');paint();
  }).catch(e=>{if(!c.signal.aborted){setVideoOverlayState('error');setError(err(e))}});
  return()=>{c.abort();disposeVideoOverlayFrames(videoOverlayFrames.current);videoOverlayFrames.current=null}
 },[active,busy==='export',videoOverlayTrimKey,assets,paint]);
 useEffect(()=>{stop();seek(playPos.current);paint()},[project,assets,seek,stop,paint]);
 useEffect(()=>{if(!active){releasePreview();resultVideo.current?.pause();operation.current?.abort()}else if(!exportingRef.current){previewSuspended.current=false;seek(playPos.current)}},[active,releasePreview,seek]);
 useEffect(()=>{const visibility=()=>{if(document.hidden)stop()};document.addEventListener('visibilitychange',visibility);return()=>document.removeEventListener('visibilitychange',visibility)},[stop]);
 useEffect(()=>{if(chosen){setTrimIn(seconds(chosen.inMs));setTrimOut(seconds(chosen.outMs))}},[chosen?.id,chosen?.inMs,chosen?.outMs]);
 useEffect(()=>{setEditName(project.name)},[project.name]);
 function commit(next:Project){stop();markPreviousOutput();setPast(p=>[...p.slice(-historyLimit+1),project]);setFuture([]);setProject(next);if(selectedTrack&&!(selectedTrack.kind==='image'?next.overlays:selectedTrack.kind==='video'?next.videoOverlays:next.audioTracks)?.some(c=>c.id===selectedTrack.id))setSelectedTrack(null);if(!next.clips.some(c=>c.id===selected))setSelected(next.clips[0]?.id??'');setError('')}
 function change(fn:()=>Project){try{commit(fn())}catch(e){setError(err(e))}}
 function undo(){if(!past.length)return;stop();markPreviousOutput();const next=past.at(-1)!;setFuture(f=>[project,...f].slice(0,historyLimit));setPast(p=>p.slice(0,-1));setProject(next);setSelectedTrack(null);setSelected(next.clips[0]?.id??'')}
 function redo(){if(!future.length)return;stop();markPreviousOutput();const next=future[0];setPast(p=>[...p.slice(-historyLimit+1),project]);setFuture(f=>f.slice(1));setProject(next);setSelectedTrack(null);setSelected(next.clips[0]?.id??'')}
 async function addFiles(files:FileList|null,binOnly=false){if(!files?.length||operation.current)return;stop();setBusy('import');setError('');const controller=new AbortController();operation.current=controller;
  let nextAssets=[...assetsRef.current],nextProject=project,added=0,appended=0;const failures:string[]=[];
  try{for(const file of Array.from(files)){
   if(controller.signal.aborted)break;
   try{const a=await inspectMedia(file,nextAssets.map(x=>x.meta),{name:file.name,signal:controller.signal});if(controller.signal.aborted||!mounted.current){disposeMedia(a);break}
    nextAssets=[...nextAssets,a];assetsRef.current=nextAssets;added++;
    if(!binOnly)try{nextProject=appendClip(nextProject,a.meta.id,nextAssets.map(x=>x.meta));appended++}catch(e){failures.push(a.meta.name+': added to bin only ('+err(e)+')')}
   }catch(e){if(!controller.signal.aborted)failures.push(file.name+': '+err(e))}
  }}finally{if(mounted.current){setAssets(nextAssets);if(appended){commit(nextProject);setSelectedTrack(null);setSelected(nextProject.clips.at(-1)?.id??'')}if(failures.length)setError(failures.join(' · '));setNotice(controller.signal.aborted?'Import stopped. Accepted clips remain local.':added+' media file(s) added; '+appended+' placed on timeline.');setBusy('');if(fileInput.current)fileInput.current.value='';if(overlayFileInput.current)overlayFileInput.current.value=''}if(operation.current===controller)operation.current=null}
 }
 function placement(p:Project,a:AssetMetadata,at:number,meta:readonly AssetMetadata[]):{next:Project;selection:TrackSelection}{
  const remaining=Math.floor(projectDuration(p)),kind=assetKind(a);
  if(remaining<MIN_CLIP_MS)throw Error('Add base video footage before placing an audio or image layer.');
  const startMs=Math.max(0,Math.floor(at));
  if(remaining-startMs<MIN_CLIP_MS)throw Error('Move the playhead at least 0.1 seconds before the end of the video.');
  if(kind==='image'){const id=newId();return {next:upsertImageOverlay(p,{id,assetId:a.id,startMs,endMs:Math.min(remaining,startMs+2000),visual:{...DEFAULT_CLIP_VISUAL,scale:.5}},meta),selection:{kind:'image',id}}}
  if(kind==='audio'){const id=newId();return {next:upsertAudioTrack(p,{id,assetId:a.id,startMs,inMs:0,outMs:Math.min(a.durationMs,remaining-startMs),volume:.7,fadeInMs:0,fadeOutMs:0},meta),selection:{kind:'audio',id}}}
  throw Error('Choose an image or audio file.');
 }
 function beginVoiceover():VoiceoverTicket{
  if(blocked||playing||autoSaving||mediaAnalysis.analyzing||operation.current||voiceoverSession.current||!activeRef.current)throw Error('The editor is busy. Try again after the current operation.');
  const prior=assetsRef.current,before=current.current.project,ticket={id:newId(),...planVoiceover(before,prior.map(a=>a.meta),playPos.current)};
  stop();resultVideo.current?.pause();voiceoverSession.current={ticket,project:before,assets:prior,accountId:scopeRef.current};setVoiceoverBusy(true);return ticket;
 }
 const endVoiceover=useCallback((id:string)=>{if(voiceoverSession.current?.ticket.id===id){voiceoverSession.current=null;setVoiceoverBusy(false)}},[]);
 async function placeVoiceover(id:string,blob:Blob,signal:AbortSignal){
  const session=voiceoverSession.current;
  const valid=()=>!!session&&voiceoverSession.current===session&&!signal.aborted&&mounted.current&&activeRef.current&&current.current.project===session.project&&assetsRef.current===session.assets&&scopeRef.current===session.accountId;
  if(!session||session.ticket.id!==id||!valid()||operation.current)throw Error('The open project changed. Discard this take and record again.');
  const c=new AbortController(),abort=()=>c.abort();signal.addEventListener('abort',abort,{once:true});operation.current=c;
  let inspected:LocalAsset|undefined,attached=false;
  try{
   inspected=await inspectTrackMedia(blob,session.assets.map(a=>a.meta),{name:'Voiceover '+id.slice(0,8)+'.wav',signal:c.signal});
   if(!valid()||c.signal.aborted)throw Error('Voiceover placement cancelled. Your project is unchanged.');
   if(assetKind(inspected.meta)!=='audio'||inspected.meta.durationMs>session.ticket.maxDurationMs)throw Error('Recording duration did not match the local time limit.');
   const nextAssets=[...session.assets,inspected],placed=placement(session.project,inspected.meta,session.ticket.startMs,nextAssets.map(a=>a.meta));
   assetsRef.current=nextAssets;attached=true;setAssets(nextAssets);commit(placed.next);setSelectedTrack(placed.selection);setSelected('');setNotice('Voiceover placed at the playhead. Edit, undo, or save it like any other local audio layer.');
  }finally{
   signal.removeEventListener('abort',abort);if(inspected&&!attached)disposeMedia(inspected);if(operation.current===c)operation.current=null
  }
 }
 let voiceoverAvailability:{startMs:number;maxDurationMs:number}|string;
 try{voiceoverAvailability=planVoiceover(project,metadata,position)}catch(e){voiceoverAvailability=err(e)}
 function placeVideoOverlay(a:LocalAsset){
  if(blocked||operation.current)return;
  try{
   const startMs=Math.max(0,Math.floor(playPos.current)),outMs=Math.min(a.meta.durationMs,Math.floor(duration)-startMs,MAX_VIDEO_OVERLAY_MS),id=newId();
   if(outMs<MIN_CLIP_MS)throw Error('Move the playhead at least 0.1 seconds before the base video ends.');
   commit(upsertVideoOverlay(project,{id,assetId:a.meta.id,startMs,inMs:0,outMs,visual:{...DEFAULT_CLIP_VISUAL,scale:.5}},metadata));
   setSelectedTrack({kind:'video',id});setSelected('');setNotice('V2 placed. Its source audio is muted; adjust trim and transform in the inspector.');
  }catch(e){setError(err(e))}
 }
 async function freezeHere(freezeMs:number){
  if(blocked||operation.current||playing||autoSaving||!activeRef.current||!offlineSupport?.supported)return;
  const before=project,prior=assetsRef.current;let plan:ReturnType<typeof planFreeze>;
  try{plan=planFreeze(before,playPos.current,freezeMs,metadata)}catch(e){setError(err(e));return}
  const source=prior.find(a=>a.meta.id===plan.assetId);if(!source){setError('Original source missing.');return}
  releasePreview();const c=new AbortController();operation.current=c;setBusy('freeze');setError('');setNotice('Capturing a native silent local freeze frame…');let derived:LocalAsset|undefined,attached=false;
  try{
   derived=await (await import('@/lib/manual-editor/freeze-frame')).deriveFreezeFrame(source,plan,before.aspect,prior.map(a=>a.meta),c.signal);
   if(c.signal.aborted||!mounted.current||!activeRef.current||current.current.project!==before||assetsRef.current!==prior)throw Error('Freeze preparation cancelled. Timeline unchanged.');
   const next=[...prior,derived],result=insertFreeze(before,plan,derived.meta,next.map(a=>a.meta));
   assetsRef.current=next;setAssets(next);attached=true;commit(result.project);setSelectedTrack(null);setSelected(result.clipId);playPos.current=result.startMs;setPosition(result.startMs);setNotice('Freeze inserted as a silent editable clip. Original source unchanged.');
  }catch(e){if(mounted.current){if(c.signal.aborted)setNotice('Freeze cancelled. Your timeline is unchanged.');else setError(err(e))}}
  finally{if(derived&&!attached)disposeMedia(derived);if(operation.current===c)operation.current=null;if(mounted.current){setBusy('');if(activeRef.current){previewSuspended.current=false;seek(playPos.current)}}}
 }
 async function reverseSelected(){
  if(blocked||operation.current||playing||autoSaving||!activeRef.current||!offlineSupport?.supported||!chosen)return;
  const before=project,prior=assetsRef.current;let plan:ReturnType<typeof planReverse>;
  try{plan=planReverse(before,chosen.id,metadata)}catch(e){setError(err(e));return}
  const source=prior.find(a=>a.meta.id===plan.assetId);if(!source){setError('Original reverse source missing.');return}
  const outputStart=project.clips.slice(0,project.clips.findIndex(c=>c.id===chosen.id)).reduce((n,c)=>n+clipDuration(c),0);
  releasePreview();const c=new AbortController();operation.current=c;setBusy('reverse');setError('');setNotice('Reversing muted source frames locally. Keep the tab visible.');let derived:LocalAsset|undefined,attached=false;
  try{
   derived=await (await import('@/lib/manual-editor/reverse-render')).deriveReverseClip(source,plan,prior.map(a=>a.meta),{signal:c.signal,onProgress:f=>{if(mounted.current&&!c.signal.aborted&&f<1)setNotice('Reversing source frames locally · '+Math.round(f*100)+'%')}});
   if(c.signal.aborted||!mounted.current||!activeRef.current||current.current.project!==before||assetsRef.current!==prior)throw Error('Reverse preparation cancelled. Timeline unchanged.');
   const next=[...prior,derived],result=applyReverse(before,plan,derived.meta,next.map(a=>a.meta));
   assetsRef.current=next;setAssets(next);attached=true;commit(result);setSelectedTrack(null);setSelected(plan.clipId);playPos.current=outputStart;setPosition(outputStart);setNotice('Muted clip reversed. Original source unchanged; editable timeline preserved.');
  }catch(e){if(mounted.current){if(c.signal.aborted)setNotice('Reverse cancelled. Your timeline is unchanged.');else setError(err(e))}}
  finally{if(derived&&!attached)disposeMedia(derived);if(operation.current===c)operation.current=null;if(mounted.current){setBusy('');if(activeRef.current){previewSuspended.current=false;seek(playPos.current)}}}
 }
 function extractionReason(){
  if(!extractSupported)return 'This browser does not support native local audio decoding.';
  if(!chosen)return 'Select a primary video clip first.';
  try{planExtractAudio(project,chosen.id,metadata);return undefined}catch(e){return err(e)}
 }
 async function extractSelected(mode:ExtractAudioMode){
  if(blocked||operation.current||playing||autoSaving||mediaAnalysis.analyzing||!activeRef.current||!extractSupported||!chosen)return;
  const before=project,prior=assetsRef.current,scope=scopeRef.current;let plan:ReturnType<typeof planExtractAudio>;
  try{plan=planExtractAudio(before,chosen.id,metadata)}catch(e){setError(err(e));return}
  const source=prior.find(a=>a.meta.id===plan.assetId);if(!source){setError('Original audio source missing.');return}
  releasePreview();const c=new AbortController();operation.current=c;setBusy('extract-audio');setError('');setNotice('Decoding selected source audio locally. Keep the tab visible.');let derived:LocalAsset|undefined,attached=false;
  try{
   derived=await (await import('@/lib/manual-editor/audio-extract-native')).deriveExtractedAudio(source,plan,prior.map(a=>a.meta),c.signal);
   if(c.signal.aborted||!mounted.current||!activeRef.current||current.current.project!==before||assetsRef.current!==prior||scopeRef.current!==scope)throw Error('Audio extraction cancelled. Timeline unchanged.');
   const next=[...prior,derived],result=applyExtractAudio(before,plan,mode,derived.meta,next.map(a=>a.meta));
   assetsRef.current=next;setAssets(next);attached=true;commit(result.project);setSelectedTrack({kind:'audio',id:result.trackId});setSelected('');playPos.current=plan.startMs;setPosition(plan.startMs);
   setNotice(mode==='copy'?'Audio WAV copied to a muted independent layer. Original video and its sound are unchanged.':'Audio WAV detached to an independent layer. Only this video clip is muted; the original file is unchanged.');
  }catch(e){if(mounted.current&&scopeRef.current===scope){if(c.signal.aborted)setNotice('Audio extraction cancelled. Your timeline is unchanged.');else setError(err(e))}}
  finally{if(derived&&!attached)disposeMedia(derived);if(operation.current===c)operation.current=null;if(mounted.current){setBusy('');if(activeRef.current){previewSuspended.current=false;seek(playPos.current)}}}
 }
 function rampSelected(steps:readonly Speed[]){if(blocked||!chosen||operation.current||!offlineSupport?.supported)return;try{commit(applySteppedRamp(project,chosen.id,steps,metadata));setNotice('Stepped speed ramp applied. Edit each step or Undo the entire ramp.')}catch(e){setError(err(e))}}
 function selectTrack(selection:TrackSelection,startMs:number){stop();setSelectedTrack(selection);setSelected('');seek(startMs)}
 function selectAudio(id:string){stop();setSelectedTrack({kind:'audio',id});setSelected('');}
 function selectCanvasOverlay(id:string){stop();setSelectedTrack({kind:'image',id});setSelected('');}
 function startCanvasOverlay(id:string){selectCanvasOverlay(id);canvasDraft.current=null;setCanvasManipulating(true)}
 function draftCanvasOverlay(id:string,visual:ClipVisual){try{const base=current.current.project,overlay=base.overlays?.find(o=>o.id===id);if(!overlay)throw Error('The image layer no longer exists.');canvasDraft.current={base,preview:editMotionVisualAt(base,'image',id,playPos.current-overlay.startMs,visual,current.current.assets.map(a=>a.meta))};paint()}catch(e){canvasDraft.current=null;paint();setError(err(e))}}
 function cancelCanvasOverlay(){canvasDraft.current=null;setCanvasManipulating(false);paint()}
 function commitCanvasOverlay(id:string,visual:ClipVisual){canvasDraft.current=null;setCanvasManipulating(false);selectCanvasOverlay(id);change(()=>{const overlay=project.overlays?.find(o=>o.id===id);if(!overlay)throw Error('The image layer no longer exists.');return editMotionVisualAt(project,'image',id,playPos.current-overlay.startMs,visual,metadata)})}

 function placeTrack(a:LocalAsset){if(blocked||operation.current)return;try{const add=placement(project,a.meta,playPos.current,metadata);commit(add.next);setSelectedTrack(add.selection);setSelected('');setNotice('Layer placed at the playhead. Adjust its timing and settings in the inspector.')}catch(e){setError(err(e))}}
 async function importTrackFiles(files:readonly File[]){
  if(!files.length||operation.current||blocked||!activeRef.current)return;
  stop();const c=new AbortController();operation.current=c;setBusy('import');setError('');
  let nextAssets=[...assetsRef.current],accepted=0;const failures:string[]=[];
  try{
   for(const file of files){
    if(c.signal.aborted)break;
    try{
     const a=await inspectTrackMedia(file,nextAssets.map(x=>x.meta),{name:file.name,signal:c.signal});
     if(c.signal.aborted||!mounted.current||!activeRef.current){disposeMedia(a);break}
     nextAssets=[...nextAssets,a];assetsRef.current=nextAssets;accepted++;
    }catch(e){if(!c.signal.aborted)failures.push(file.name+': '+err(e))}
   }
  }finally{
   if(mounted.current){setAssets(nextAssets);if(failures.length)setError(failures.join(' · '));setNotice(c.signal.aborted?'Import stopped. Accepted files remain local.':accepted+' image or audio file(s) added to media bin. Select Place at playhead to use them.');setBusy('');if(trackFileInput.current)trackFileInput.current.value=''}
   if(operation.current===c)operation.current=null
  }
 }
 async function importTemplateMedia(files:readonly File[],signal:AbortSignal):Promise<readonly LocalAsset[]>{
  if(!files.length||operation.current||!activeRef.current||blockedWithoutReference||playing||autoSaving)throw Error('The editor is busy; try again when the current action finishes.');
  stop();const before=project,priorAssets=assetsRef.current,created:LocalAsset[]=[];let attached=false;
  try{
   for(const file of files){if(signal.aborted)throw Error('Replacement import cancelled.');const meta=[...priorAssets,...created].map(a=>a.meta),isImage=file.type.startsWith('image/')||/\.(png|jpe?g|webp)$/i.test(file.name);const media=isImage?await inspectTrackMedia(file,meta,{name:file.name,signal}):await inspectMedia(file,meta,{name:file.name,signal});created.push(media);if(!['image','video'].includes(assetKind(media.meta)))throw Error('Choose local replacement photos or videos.');}
   if(signal.aborted||!mounted.current||!activeRef.current||current.current.project!==before||assetsRef.current!==priorAssets)throw Error('Replacement import cancelled. Your existing timeline is unchanged.');
   const next=[...priorAssets,...created];assetsRef.current=next;setAssets(next);attached=true;return created;
  }finally{if(!attached)created.forEach(disposeMedia)}
 }
 function applyTemplateProject(next:Project,generated:readonly LocalAsset[]=[],recipe?:BoundaryTransitionRecipe){
  if(!mounted.current||!activeRef.current||operation.current)throw Error('The open editor changed. Your prior timeline is unchanged.');
  const nextAssets=[...assetsRef.current,...generated],validated=validateProject(next,nextAssets.map(a=>a.meta));
  const seed=recipe?validateBoundaryTransitionRecipe(recipe,validated):undefined;
  stop();assetsRef.current=nextAssets;setAssets(nextAssets);commit(validated);setSelectedTrack(null);setSelected(validated.clips[0]?.id??'');playPos.current=0;setPosition(0);setNotice('Local template applied. All clips and effects are editable; Undo restores the prior timeline.');if(seed?.transitions.length){setBoundarySeed(seed);setBoundaryOpen(true)}
 }
 // In-app use differs from a bulk import: validation and placement are atomic
 // for this single asset. A failed placement never fills an otherwise untouched
 // media bin, and source credit is retained with each project's asset metadata.
 const useSavedAsset:SavedAssetUse=async(file,asset,externalSignal)=>{
  if(operation.current||blocked||playing||autoSaving||!activeRef.current)throw Error('The editor is busy. Try again after the current operation.');
  const before=project,priorAssets=assetsRef.current,at=playPos.current,remaining=Math.floor(projectDuration(before));
  if(remaining<MIN_CLIP_MS)throw Error('Add base video footage before using this asset. You can Save for later instead.');
  if(remaining-Math.floor(at)<MIN_CLIP_MS)throw Error('Move the playhead at least 0.1 seconds before the end of the video.');
  if(priorAssets.length>=MAX_ASSETS)throw Error('The project media bin is full. Remove an unused source before adding this asset.');
  if(asset.kind==='audio'&&(before.audioTracks??[]).length>=MAX_AUDIO_TRACKS)throw Error('The project already has the maximum audio layers. Remove one before adding more.');
  if(asset.kind==='image'&&(before.overlays??[]).length>=MAX_IMAGE_OVERLAYS)throw Error('The project already has the maximum image layers. Remove one before adding more.');
  if(externalSignal?.aborted)throw Error('Asset transfer cancelled.');
  const credit=attributionFromSavedAsset(asset);
  stop();const c=new AbortController();operation.current=c;setBusy('import');setError('');
  const abort=()=>c.abort();externalSignal?.addEventListener('abort',abort,{once:true});
  let inspected:LocalAsset|undefined,attached=false;
  try{
   inspected=await inspectTrackMedia(file,priorAssets.map(x=>x.meta),{name:asset.origin==='local'?asset.filename:asset.title+'.'+asset.filename.split('.').at(-1),signal:c.signal});
   if(c.signal.aborted||!mounted.current||!activeRef.current||current.current.project!==before||assetsRef.current!==priorAssets)throw Error('Asset transfer cancelled. Your project is unchanged.');
   if(assetKind(inspected.meta)!==asset.kind)throw Error('The file did not decode as the selected asset type.');
   const item:LocalAsset={...inspected,meta:validateAssetMetadata({...inspected.meta,attribution:credit})};
   const nextAssets=[...priorAssets,item],placed=placement(before,item.meta,at,nextAssets.map(x=>x.meta));
   assetsRef.current=nextAssets;attached=true;setAssets(nextAssets);commit(placed.next);setSelectedTrack(placed.selection);setSelected('');setAssistantOpen(false);
   const message='Asset added at the playhead without a browser download. Source & credit stay with this project.';
   setNotice(message);return message;
  }finally{
   externalSignal?.removeEventListener('abort',abort);
   if(inspected&&!attached)disposeMedia(inspected);
   if(operation.current===c)operation.current=null;
   if(mounted.current)setBusy('');
  }
 };
 const pendingTransfer=pendingAsset&&pendingAsset.scope===accountId?pendingAsset:null;
 async function placePending(){
  if(!pendingTransfer||galleryOpen)return;
  try{await useSavedAsset(pendingTransfer.file,pendingTransfer.asset);onClearPending?.(pendingTransfer.requestId)}catch(e){setError(err(e))}
 }
 const removeTrack=()=>{if(!selectedTrack)return;if(chosenIndependent?.locked){setError('Unlock this layer before editing it.');return;}change(()=>selectedTrack.kind==='image'?removeImageOverlay(project,selectedTrack.id,metadata):selectedTrack.kind==='video'?removeVideoOverlay(project,selectedTrack.id,metadata):removeAudioTrack(project,selectedTrack.id,metadata));setSelectedTrack(null)};
 function removeAsset(id:string){if(blocked||assetIsUsed(project,id))return;const a=assets.find(x=>x.meta.id===id);if(!a)return;const affected=[...past,...future].some(p=>assetIsUsed(p,id));if(affected&&!window.confirm('Remove this unused file? Undo history referring to that media will be cleared.'))return;stop();if(affected){setPast([]);setFuture([])}disposeMedia(a);thumbnailCache.current.delete(id);setThumbs(prev=>{const next={...prev};delete next[id];return next});const remaining=assets.filter(x=>x.meta.id!==id);assetsRef.current=remaining;setAssets(remaining);setNotice('Unused source removed from the local bin. The original file is unchanged.')}
 function chooseClip(id:string){const i=project.clips.findIndex(c=>c.id===id);if(i<0)return;stop();setSelectedTrack(null);setSelected(id);seek(project.clips.slice(0,i).reduce((sum,c)=>sum+clipDuration(c),0))}
 function captionEdit(c?:Caption){setSelectedTrack(null);setCaptionId(c?.id??'');setCaptionText(c?.text??'');setCaptionStart(seconds(c?.startMs??Math.min(Math.floor(position),Math.max(0,Math.floor(duration)-100))));setCaptionEnd(seconds(c?.endMs??Math.min(Math.floor(duration),Math.floor(position)+2000)))}
 function commitCaptionTiming(result:CaptionEdit){commit(result.project);captionEdit(result.caption)}
 function duplicateSelectedCaption(){if(blocked||!captionId)return;try{const result=duplicateCaption(project,captionId,metadata);commit(result.project);captionEdit(result.caption);setNotice('Caption duplicated with its style and animation.')}catch(e){setError(err(e))}}
 function removeCaptionFromTimeline(id:string){change(()=>removeCaption(project,id,metadata));if(captionId===id)captionEdit()}
 function applyCaption(){try{commit(upsertCaption(project,{id:captionId||newId(),text:captionText,startMs:ms(captionStart),endMs:ms(captionEnd)},metadata));captionEdit()}catch(e){setError(err(e))}}
 function clearWorkspace(next:Project){releasePreview();resultVideo.current?.pause();markPreviousOutput();clearThumbnails();for(const a of assetsRef.current)disposeMedia(a);assetsRef.current=[];setAssets([]);setProject(next);setPast([]);setFuture([]);setSelected('');setSelectedTrack(null);setCaptionId('');setCaptionText('');setCaptionStart('0');setCaptionEnd('1');setZoom(0);playPos.current=0;setPosition(0);setError('')}
 function resetLocal(){if(!window.confirm('Clear the current timeline and media bin? The saved project and last successful export are unchanged.'))return;clearWorkspace(createProject(project.name,project.aspect));previewSuspended.current=false;setNotice('Current editor cleared.')}
 function closeWorkspace(){clearWorkspace(createProject());setGalleryOpen(true);setNotice('Returned to your projects.')}
 function startWorkspace(){setAssistantOpen(false);clearWorkspace(createProject());setGalleryOpen(false);setNotice('New local project ready.')}
 function openWorkspace(saved:{project:Project;assets:import('@/lib/manual-editor/media').StoredAsset[]}){setAssistantOpen(false);restoreProject(saved);setGalleryOpen(false)}
 function restoreProject(saved:{project:Project;assets:import('@/lib/manual-editor/media').StoredAsset[]}){stop();const restored:LocalAsset[]=[];try{for(const a of saved.assets)restored.push(restoreMedia(a))}catch(e){restored.forEach(disposeMedia);throw e}for(const a of assetsRef.current)disposeMedia(a);assetsRef.current=restored;markPreviousOutput();clearThumbnails();setAssets(restored);setProject(saved.project);setPast([]);setFuture([]);setSelected(saved.project.clips[0]?.id??'');setSelectedTrack(null);playPos.current=0;setPosition(0);setCaptionId('');setCaptionText('');setCaptionStart('0');setCaptionEnd('1');setZoom(0);setNotice('Saved project loaded from this device.')}
 async function storage(action:'save'|'delete'){if(operation.current)return;if(action==='save'&&!window.confirm('Save or replace the separate earlier-format device copy? Your named project library is unchanged.'))return;if(action==='delete'&&!window.confirm('Delete the separate earlier-format device copy? Named projects and current timeline stay intact.'))return;
  stop();const c=new AbortController();operation.current=c;setBusy('storage');setError('');
  try{if(action==='save'){await saveProject(accountId,project,assets.map(a=>({meta:a.meta,blob:a.blob})));if(!c.signal.aborted&&mounted.current)setNotice('Project and source media saved on this device only.')}
   else{await clearProject(accountId);if(!c.signal.aborted&&mounted.current)setNotice('Earlier-format device copy removed from this device.')}
  }catch(e){if(mounted.current&&!c.signal.aborted)setError(err(e))}finally{if(operation.current===c)operation.current=null;if(mounted.current)setBusy('')}
 }
 function downloadProject(){const url=URL.createObjectURL(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='megan-manual-project.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 async function importProject(file?:File){if(!file||operation.current)return;const c=new AbortController();operation.current=c;setBusy('import');stop();try{if(file.size>64000)throw Error('Project JSON must be under 64 KB.');const next=parseProjectJson(await file.text(),metadata);if(mounted.current&&!c.signal.aborted)commit(next)}catch(e){if(mounted.current&&!c.signal.aborted)setError(err(e))}finally{if(operation.current===c)operation.current=null;if(mounted.current)setBusy('');if(jsonInput.current)jsonInput.current.value=''}}
 async function render(){if(operation.current||!duration||!active||autoSaving||videoOverlayState!=='ready'||(timingMode?(!offlineSupport?.supported||(timingRequiresPitch&&!pitchAccepted)):!support?.supported))return;releasePreview();detachResultVideo();markPreviousOutput();const c=new AbortController();operation.current=c;exportingRef.current=true;setBusy('export');setError('');setNotice(timingMode?'Encoding and verifying deterministic local frame/sample timing. Keep this tab visible.':'Recording and verifying the edited timeline locally. Keep this tab visible.');let lastProgress=0;
  try{await settleExportUI(c.signal);if(c.signal.aborted)throw c.signal.reason;const map=new Map(assets.map(a=>[a.meta.id,a])),onProgress=(f:number)=>{const now=performance.now();if(mounted.current&&!c.signal.aborted&&(f>=1||now-lastProgress>=200)){lastProgress=now;if(progressEl.current)progressEl.current.value=Math.min(1,Math.max(0,f))}};const result=timingMode?await (await import('@/lib/manual-editor/offline/offline-export')).exportOfflineTiming(project,map,{signal:c.signal,acceptPitchChange:pitchAccepted,onProgress}):await exportManualVideo(project,map,{height,signal:c.signal,onProgress});
   if(c.signal.aborted||!mounted.current)return;const url=URL.createObjectURL(result.blob);releaseOutputUrl();outputRef.current=url;setOutputPrevious(false);setOutput({url,mime:result.mime,extension:result.extension,width:result.width,height:result.height,size:result.blob.size,durationMs:result.durationMs,playback:result.playback,projectName:project.name});if(progressEl.current)progressEl.current.value=1;setNotice(result.playback.status==='smooth'?'Local export complete. Download your video.':'Local export complete. Review playback before sharing; your download is ready.')}
  catch(e){if(mounted.current){if(c.signal.aborted)setNotice('Export cancelled. Your timeline is unchanged.'+(outputRef.current?' Previous export is still available.':''));else {setError(err(e));setNotice('Export failed. Your timeline is unchanged.'+(outputRef.current?' Previous export is still available.':''))}}}
  finally{if(operation.current===c)operation.current=null;exportingRef.current=false;if(mounted.current){setBusy('');if(activeRef.current){previewSuspended.current=false;restoreTimer.current=setTimeout(()=>{restoreTimer.current=null;if(mounted.current&&activeRef.current&&!operation.current)seek(playPos.current)},300)}}}
 }
 function stepFrame(direction:-1|1){
  if(blocked||!duration)return;const next=stepOutputFrame(playPos.current,duration,direction);
  if(next===null)return;stop();seek(next,true);
 }
 function seekMarker(at:number){stop();seek(at)}
 function addMarker(label:string){if(blocked||operation.current||!duration)return false;try{commit(addTimelineMarker(project,playPos.current,label,metadata));return true}catch(e){setError(err(e));return false}}
 const canSplit=!!located&&position>located.startMs+1&&position<located.endMs-1;
 function splitHere(){if(!blocked&&canSplit&&located)change(()=>splitClip(project,located.clip.id,position,metadata))}
 function onEditorKey(e:KeyboardEvent<HTMLElement>){
  if(!active||blocked||operation.current||e.defaultPrevented||e.repeat||e.altKey||!(e.target instanceof HTMLElement))return;
  if(e.target.closest('input,textarea,select,[contenteditable],video,a,summary,[data-editor-asset-assistant],[data-manual-voiceover],[aria-label="Timeline markers"],[aria-label="Timeline marker lane"]'))return;
  const key=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  if(mod){if(key==='z'){e.preventDefault();e.shiftKey?redo():undo()}else if(key==='y'){e.preventDefault();redo()}return;}
  if(key===' '&&!e.target.closest('button')){e.preventDefault();playback()}
  else if(key==='s'&&canSplit){e.preventDefault();splitHere()}
  else if(key==='delete'&&selectedTrack&&(!e.target.closest('button')||e.target.closest('[aria-pressed=true]'))){e.preventDefault();removeTrack()}
  else if(key==='delete'&&chosen&&(!e.target.closest('button')||e.target.closest('[aria-pressed=true]'))){e.preventDefault();change(()=>removeClip(project,chosen.id,metadata))}
  else if(duration&&['arrowleft','arrowright','home','end'].includes(key)){e.preventDefault();if(key==='arrowleft'||key==='arrowright')stepFrame(key==='arrowleft'?-1:1);else{stop();seek(key==='home'?0:duration)}}
 }
 function scrubRuler(e:PointerEvent<HTMLDivElement>){if(blocked||!duration)return;const r=e.currentTarget.getBoundingClientRect();if(r.width>0)seek(Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*duration)}
 function dragStart(e:DragEvent<HTMLButtonElement>,id:string){if(blocked||operation.current){e.preventDefault();return}draggedClip.current=id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-megan-clip',id)}
 function dragOver(e:DragEvent<HTMLButtonElement>,id:string){if(blocked||!draggedClip.current||draggedClip.current===id)return;e.preventDefault();e.dataTransfer.dropEffect='move';const r=e.currentTarget.getBoundingClientRect();setDropTarget(id+(e.clientX<r.left+r.width/2?':before':':after'))}
 function clearDrag(){draggedClip.current='';setDropTarget('')}
 function dropClip(e:DragEvent<HTMLButtonElement>,index:number){if(!draggedClip.current||blocked||operation.current)return;e.preventDefault();const source=project.clips.findIndex(c=>c.id===draggedClip.current);const r=e.currentTarget.getBoundingClientRect();const insertion=index+(e.clientX>=r.left+r.width/2?1:0);const dest=Math.max(0,Math.min(project.clips.length-1,insertion-(source<insertion?1:0)));const id=draggedClip.current;clearDrag();if(source<0||source===dest)return;change(()=>moveClip(project,id,dest,metadata));setSelectedTrack(null);setSelected(id)}
 const start=chosen?project.clips.slice(0,project.clips.indexOf(chosen)).reduce((sum,c)=>sum+clipDuration(c),0):0;
 const visual=chosen?motionVisualAt(chosen.visual??DEFAULT_CLIP_VISUAL,chosen.motionKeys,position-start,clipDuration(chosen)):DEFAULT_CLIP_VISUAL;
 const overlayVisual=chosenOverlay?motionVisualAt(chosenOverlay.visual??DEFAULT_CLIP_VISUAL,chosenOverlay.motionKeys,position-chosenOverlay.startMs,chosenOverlay.endMs-chosenOverlay.startMs):DEFAULT_CLIP_VISUAL;
 const caption=project.captions.find(c=>c.id===captionId),captionStyle=caption?.style??DEFAULT_CAPTION_STYLE;
 // Restore selected caption fields after an undo/redo or external timing
 // operation without overwriting an in-progress draft on unrelated updates.
 useEffect(()=>{if(!captionId)return;if(caption){setCaptionText(caption.text);setCaptionStart(seconds(caption.startMs));setCaptionEnd(seconds(caption.endMs))}else{setCaptionId('');setCaptionText('');setCaptionStart(seconds(Math.min(Math.floor(playPos.current),Math.max(0,Math.floor(duration)-100))));setCaptionEnd(seconds(Math.min(Math.floor(duration),Math.floor(playPos.current)+2000)))}},[captionId,caption?.text,caption?.startMs,caption?.endMs]);
 const [colorSupported,setColorSupported]=useState(false);
 useEffect(()=>{setColorSupported(manualColorAdjustmentsSupported())},[]);
 const changeVisual=(patch:Partial<ClipVisual>)=>{if(chosen)change(()=>editMotionVisualAt(project,'video',chosen.id,position-start,patch,metadata))};
 const changeOverlayVisual=(patch:Partial<ClipVisual>)=>{if(chosenOverlay)change(()=>editMotionVisualAt(project,'image',chosenOverlay.id,position-chosenOverlay.startMs,patch,metadata))};
 function commitMotion(kind:'video'|'image',id:string,key:MotionKeyframe,previousAt?:number){try{commit(upsertMotionKey(project,kind,id,key,metadata,previousAt));return true}catch(e){setError(err(e));return false}}
 const changeCaptionStyle=(patch:Partial<CaptionStyle>)=>{if(caption)change(()=>updateCaptionStyle(project,caption.id,patch,metadata))};

 const timelineWidth=zoom===0?'100%':Math.max(560,Math.ceil(duration/1000*zoom));
 const rulerStep=zoom===0?(duration<=5000?1000:duration<=20000?5000:10000):Math.max(1000,Math.ceil(70000/zoom/1000)*1000);
 const rulerTicks=duration?Array.from({length:Math.floor(duration/rulerStep)+1},(_,i)=>i*rulerStep).filter(t=>t===0||duration-t>=rulerStep*.45).concat(duration):[0];
 const boundaryReason=boundaryModeReason(project,metadata);
 return <section className={styles.editor} aria-label={galleryOpen?"Manual editor projects":"Manual video editor"} tabIndex={0} onKeyDown={galleryOpen||boundaryOpen?undefined:onEditorKey} data-exporting={busy==='export'?'true':undefined}>
  <div className={styles.boundaryBase} hidden={boundaryOpen} inert={boundaryOpen||undefined}>
  <header className={styles.header}><div><span className={styles.eyebrow}><Clapperboard size={14}/> LOCAL CREATIVE WORKSPACE</span><h1>{galleryOpen?'Your projects':'Manual edit'}<span>.</span></h1><p>Local editor · No credits, API key or upload required.</p></div><div className={styles.private}><ShieldCheck size={17}/> DEVICE ONLY {autoSaving&&<small aria-live="polite">Saving draft…</small>}<small>{accountId?'Account-scoped device save':'Guest device save'}</small></div></header>
  {pendingTransfer&&<div className={styles.pendingAsset} role="region" aria-label="Pending editor asset"><div><strong>Ready to use: {pendingTransfer.asset.title}</strong><p>{galleryOpen?'Choose a saved or new project below. Your selected asset stays ready on this device.':duration<MIN_CLIP_MS?'Add your base video first, then place this asset.':'Place this asset at the current playhead. Your existing edit stays intact.'} No browser download.</p></div><div className={styles.actions}>{!galleryOpen&&<button type="button" disabled={blocked||playing||autoSaving||duration-position<MIN_CLIP_MS} onClick={()=>void placePending()}><Plus size={15}/> Add at playhead</button>}<button type="button" disabled={busy==='import'} onClick={()=>onClearPending?.(pendingTransfer.requestId)}>Cancel transfer</button></div></div>}
  <ManualProjectLibrary key={accountId??"guest"} accountId={accountId} project={project} assets={assets} disabled={blocked||playing||mediaAnalysis.analyzing} active={active} gallery={galleryOpen} onRestore={openWorkspace} onNew={startWorkspace} onClose={closeWorkspace} onBusy={setLibraryWorking} onAutoBusy={setAutoSaving}/>
  {!galleryOpen&&<>
  <div className={styles.topbar}><div className={styles.projectName}><label htmlFor="manual-name">Project</label><input id="manual-name" maxLength={120} value={editName} disabled={blocked} onChange={e=>setEditName(e.target.value)} onBlur={()=>{if(editName!==project.name)change(()=>validateProject({...project,name:editName},metadata))}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></div><div className={styles.actions}><button disabled={!past.length||blocked} onClick={undo} title="Undo"><Undo2 size={16}/><span>Undo</span></button><button disabled={!future.length||blocked} onClick={redo} title="Redo"><Redo2 size={16}/><span>Redo</span></button><button type="button" disabled={blocked} aria-expanded={assistantOpen} aria-controls="manual-asset-assistant" onClick={()=>{if(!assistantOpen){stop();setAssistantOpened(true)}setAssistantOpen(!assistantOpen)}}>Assets &amp; AI assistant</button><button type="button" disabled={blocked||playing||autoSaving||mediaAnalysis.analyzing||!!boundaryReason} title={boundaryReason??'Create a separate muted transition draft'} onClick={()=>{if(boundaryReason||operation.current)return;releasePreview();resultVideo.current?.pause();setBoundarySeed(undefined);setBoundaryOpen(true)}}>Boundary transitions</button><button className={styles.jumpExport} disabled={blocked} onClick={()=>exportPanel.current?.scrollIntoView({behavior:'smooth',block:'start'})}><Download size={15}/> Export panel</button></div></div>
  {project.clips.length>=2&&boundaryReason&&<p className={styles.micro}>Boundary transitions: {boundaryReason}</p>}
  {assistantOpened&&<div id="manual-asset-assistant" data-editor-asset-assistant hidden={!assistantOpen}><EditorAssetAssistant accountId={accountId} active={active&&assistantOpen&&!playing&&busy!=='export'} onUseAsset={useSavedAsset}/></div>}
  <div className={styles.workspace}>
   <section className={styles.panel+' '+styles.bin} aria-label="Media bin"><div className={styles.panelHead}><span>01 · MEDIA</span><small>{assets.length}/{MAX_ASSETS}</small></div><input ref={fileInput} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" multiple aria-label="Select local videos" disabled={blocked} className={styles.hiddenInput} onChange={e=>void addFiles(e.target.files)}/><button className={styles.addMedia} disabled={blocked||assets.length>=MAX_ASSETS} onClick={()=>fileInput.current?.click()}><Plus size={20}/> Add local videos <small>MP4 / WebM / MOV*</small></button>
    <input ref={overlayFileInput} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" multiple aria-label="Select video overlay source" disabled={blocked} className={styles.hiddenInput} onChange={e=>void addFiles(e.target.files,true)}/><button className={styles.overlayImport} disabled={blocked||assets.length>=MAX_ASSETS} onClick={()=>overlayFileInput.current?.click()}><Film size={14}/> Import video to bin for V2</button>
    <input ref={trackFileInput} type="file" accept={[...TRACK_MIMES,'.jpg','.jpeg','.png','.webp','.mp3','.ogg','.wav'].join(',')} multiple aria-label="Select local audio or images" disabled={blocked} className={styles.hiddenInput} onChange={e=>void importTrackFiles(Array.from(e.target.files??[]))}/><button className={styles.addMedia} disabled={blocked||assets.length>=MAX_ASSETS} onClick={()=>trackFileInput.current?.click()}><Plus size={18}/> Add audio / images <small>MP3 / WAV / OGG / PNG / JPG / WebP*</small></button>
    <ManualVoiceover key={accountId??'guest'} active={active} disabled={blocked||playing||autoSaving||mediaAnalysis.analyzing} availability={voiceoverAvailability} onBegin={beginVoiceover} onEnd={endVoiceover} onPlace={placeVoiceover}/>
    <MediaBinOrganizer assets={assets} disabled={blocked}>{visible=>visible.length?visible.map(a=>{const kind=assetKind(a.meta),full=kind==='image'?(project.overlays??[]).length>=MAX_IMAGE_OVERLAYS:(project.audioTracks??[]).length>=MAX_AUDIO_TRACKS;return <article className={styles.asset} key={a.meta.id}>{kind==='image'?<img className={styles.assetThumb} src={a.url} alt="" loading="lazy"/>:kind==='audio'?<Music2 size={19}/>:thumbs[a.meta.id]?<img className={styles.assetThumb} src={thumbs[a.meta.id]} alt=""/>:<Film size={19}/>}<div><strong title={a.meta.name}>{a.meta.name}</strong><small>{kind==='image'?'Image · '+a.meta.width+'×'+a.meta.height:kind==='audio'?'Audio · '+seconds(a.meta.durationMs)+'s':seconds(a.meta.durationMs)+'s · '+a.meta.width+'×'+a.meta.height}</small>{a.meta.attribution&&<details className={styles.assetCredit}><summary>Source &amp; credit</summary><p>{a.meta.attribution.credit}</p>{a.meta.attribution.sourceUrl&&<a href={a.meta.attribution.sourceUrl} target="_blank" rel="noreferrer noopener">Verify source</a>}{a.meta.attribution.licenseUrl&&<a href={a.meta.attribution.licenseUrl} target="_blank" rel="noreferrer noopener">License</a>}{a.meta.attribution.previewOnly&&<small>Indexed audio preview</small>}</details>}</div>{kind==='video'?<><button aria-label={'Append '+a.meta.name} title="Append video" disabled={blocked||project.clips.length>=MAX_CLIPS||duration>=MAX_DURATION_MS} onClick={()=>change(()=>appendClip(project,a.meta.id,metadata))}><Plus size={16}/></button><button type="button" className={styles.videoOverlayPlace} aria-label={'Place video overlay '+a.meta.name} title="Place muted picture-in-picture on V2" disabled={blocked||duration-position<MIN_CLIP_MS||!!project.videoOverlays?.length} onClick={()=>placeVideoOverlay(a)}>V2</button></>:<button aria-label={'Place at playhead '+a.meta.name} title="Place layer at playhead" disabled={blocked||duration-position<MIN_CLIP_MS||full} onClick={()=>placeTrack(a)}><Plus size={16}/></button>}<button aria-label={'Remove unused '+a.meta.name} title="Remove unused media" disabled={blocked||assetIsUsed(project,a.meta.id)} onClick={()=>removeAsset(a.meta.id)}><Trash2 size={13}/></button></article>}):<p className={styles.emptyHint}>Select base footage from your device to create a first sequence. Then add image and audio layers.</p>}</MediaBinOrganizer>
    <p className={styles.micro}>8 local files · video 100 MiB each · image/audio 25 MiB each · 200 MiB total. *Browser-playable only. Files are never uploaded.</p>
   </section>
   <section className={styles.panel+' '+styles.monitorPanel} aria-label="Preview monitor"><div className={styles.panelHead}><span>02 · PREVIEW</span><label>Canvas <select aria-label="Canvas aspect" value={project.aspect} disabled={blocked} onChange={e=>change(()=>validateProject({...project,aspect:e.target.value as Aspect},metadata))}>{['9:16','16:9','1:1'].map(a=><option key={a}>{a}</option>)}</select></label></div><div className={styles.monitor}><div className={styles.canvas} style={{aspectRatio:ratio(project.aspect),width:'auto',height:'100%',maxWidth:'100%',maxHeight:'100%'}}><video ref={video} aria-label="Manual timeline preview" playsInline preload="metadata" onLoadedMetadata={metadataReady} onSeeked={paint} onSeeking={()=>trackPreview.current?.pause()} onWaiting={()=>trackPreview.current?.pause()} onPause={()=>trackPreview.current?.pause()} onLoadedData={paint} onError={()=>{if(activeAsset&&!previewSuspended.current){stop();setError('Unable to decode the selected source clip.')}}} style={{visibility:'hidden'}}/><canvas ref={canvas} width={dim.width} height={dim.height} aria-label="Composited timeline frame"/><ManualOverlayCanvas project={project} assets={metadata} position={position} selectedId={chosenOverlay?.id} frameWidth={dim.width} frameHeight={dim.height} disabled={blockedWithoutReference||referenceBusy||playing||!active||overlayState!=='ready'||videoOverlayState!=='ready'} onSelect={selectCanvasOverlay} onStart={startCanvasOverlay} onDraft={draftCanvasOverlay} onCommit={commitCanvasOverlay} onCancel={cancelCanvasOverlay}/>{!activeAsset&&<div className={styles.placeholder}><MonitorPlay size={34}/><strong>Your edit starts here.</strong><small>Add a video to the timeline.</small></div>}{videoOverlayState!=='ready'&&<div className={styles.placeholder} role="status"><strong>{videoOverlayState==='loading'?'Preparing native V2 frames…':'V2 preview unavailable.'}</strong><small>{videoOverlayState==='loading'?'Local 24 fps frame cache · up to 35 seconds.':'Shorten the selected V2 trim or remove the layer.'}</small></div>}{overlayState!=='ready'&&<div className={styles.placeholder} role="status"><strong>{overlayState==='loading'?'Preparing local image overlays…':'Overlay preview unavailable.'}</strong><small>{overlayState==='error'?'Remove the affected layer or re-import its source.':'Waiting for validated image pixels.'}</small></div>}</div></div>
    <div className={styles.transport}><button aria-label={playing?'Pause timeline':'Play timeline'} disabled={!duration||blocked||autoSaving||overlayState!=='ready'||videoOverlayState!=='ready'} onClick={playback}>{playing?<Pause size={18}/>:<Play size={18}/>}</button><button aria-label="Jump to start" disabled={!duration||blocked} onClick={()=>{stop();seek(0)}}><ArrowLeft size={15}/></button><button type="button" aria-label="Previous output frame" title="Previous output frame (Left arrow)" disabled={blocked||stepOutputFrame(position,duration,-1)===null} onClick={()=>stepFrame(-1)}>−1f</button><span>{clock(position)} / {clock(duration)}</span><button type="button" aria-label="Next output frame" title="Next output frame (Right arrow)" disabled={blocked||stepOutputFrame(position,duration,1)===null} onClick={()=>stepFrame(1)}>+1f</button><button aria-label="Jump to end" disabled={!duration||blocked} onClick={()=>{stop();seek(duration)}}><ArrowRight size={15}/></button></div><small className={styles.micro} data-output-frame-position={outputFrameIndex(position,duration)??undefined}>{duration>0?`Output frame ${(outputFrameIndex(position,duration)??0)+1}/${outputFrameCount(duration)} · 24 fps grid · ${position.toFixed(3)} ms`:'Output frame —'} (native source frames may differ)</small><input aria-label="Timeline playhead" type="range" min={0} max={Math.max(1,Math.floor(duration))} step={1} value={Math.min(Math.floor(position),Math.floor(duration))} disabled={!duration||blocked} onChange={e=>{stop();seek(Number(e.target.value))}}/>{chosenOverlay&&!chosenOverlay.locked&&!chosenOverlay.hidden&&<small className={styles.micro}>Drag the selected image in the preview to move it. Use the corner handles to resize, the circular handle to rotate, or focus a handle and use arrow keys. Escape cancels. These controls never appear in export.</small>}<small className={styles.micro}>{located?('Source: '+activeAsset?.meta.name+' · '+seconds(located.sourceMs)+'s'):'Nothing to preview yet.'}</small>
   </section>
   <section className={styles.panel+' '+styles.inspector} aria-label="Clip inspector"><div className={styles.panelHead}><span>03 · INSPECTOR</span><small>{chosenVideoOverlay?'VIDEO LAYER V2':chosenOverlay?'IMAGE LAYER':chosenAudio?'AUDIO LAYER':chosen?'CLIP '+(project.clips.indexOf(chosen)+1):'NO SELECTION'}</small></div>{chosenIndependent&&selectedTrack&&<IndependentLayerControls kind={selectedTrack.kind} layer={chosenIndependent} disabled={blocked||playing} imageStack={project.overlays??[]} onFlag={(flag,value)=>change(()=>setIndependentLayerFlag(project,selectedTrack.kind,selectedTrack.id,flag,value,metadata))} onMove={direction=>change(()=>moveImageOverlayStack(project,selectedTrack.id,direction,metadata))}/>}{chosenVideoOverlay&&chosenTrackAsset?<VideoOverlayInspector key={chosenVideoOverlay.id} layer={chosenVideoOverlay} asset={chosenTrackAsset.meta} duration={duration} disabled={blocked||!!chosenVideoOverlay.locked} onApply={next=>change(()=>upsertVideoOverlay(project,next,metadata))} onCrop={crop=>change(()=>updateVideoOverlayCrop(project,chosenVideoOverlay.id,crop,metadata))} onChroma={key=>change(()=>updateVideoOverlayChromaKey(project,chosenVideoOverlay.id,key,metadata))} chromaEngine={videoOverlayState==='ready'&&videoOverlayFrames.current?.key===videoOverlayKey(chosenVideoOverlay)?videoOverlayFrames.current.chromaEngine:undefined} onRemove={removeTrack} onError={e=>setError(err(e))}/>:chosenOverlay&&chosenTrackAsset?<><ImageTrackInspector key={chosenOverlay.id} overlay={chosenOverlay} displayVisual={overlayVisual} asset={chosenTrackAsset.meta} duration={duration} disabled={blocked||!!chosenOverlay.locked} onApply={next=>change(()=>upsertImageOverlay(project,next,metadata))} onVisual={changeOverlayVisual} colorSupported={colorSupported} onRemove={removeTrack} onError={e=>setError(err(e))}/><MotionKeyframeEditor key={chosenOverlay.id+':motion'} kind="image" keys={chosenOverlay.motionKeys} visual={overlayVisual} duration={chosenOverlay.endMs-chosenOverlay.startMs} start={chosenOverlay.startMs} position={position} disabled={blocked||playing||!!chosenOverlay.locked} engine={motionEngine} onUpsert={(key,previous)=>commitMotion('image',chosenOverlay.id,key,previous)} onRemove={at=>change(()=>removeMotionKey(project,'image',chosenOverlay.id,at,metadata))} onClear={()=>change(()=>clearMotionKeys(project,'image',chosenOverlay.id,metadata))} onSeek={at=>{stop();seek(at)}} onError={e=>setError(err(e))}/></>:chosenAudio&&chosenTrackAsset?<AudioTrackInspector key={chosenAudio.id} track={chosenAudio} asset={chosenTrackAsset.meta} duration={duration} position={position} onSeek={at=>{stop();seek(at)}} disabled={blocked||playing||!!chosenAudio.locked} mode={audioEditMode} onMode={setAudioEditMode} project={project} assets={metadata} onProject={commit} onApply={next=>change(()=>upsertAudioTrack(project,next,metadata))} onRemove={removeTrack} onError={e=>setError(err(e))}/>:chosen&&chosenAsset?<><strong className={styles.assetName}>{chosenAsset.meta.name}</strong><div className={styles.trimFields}><label>In (s)<input aria-label="Trim start seconds" type="number" min={0} max={seconds(chosenAsset.meta.durationMs)} step=".001" value={trimIn} disabled={blocked} onChange={e=>setTrimIn(e.target.value)}/></label><label>Out (s)<input aria-label="Trim end seconds" type="number" min={.1} max={seconds(chosenAsset.meta.durationMs)} step=".001" value={trimOut} disabled={blocked} onChange={e=>setTrimOut(e.target.value)}/></label></div><button disabled={blocked} onClick={()=>change(()=>trimClip(project,chosen.id,ms(trimIn),ms(trimOut),metadata))}>Apply trim</button><label>Speed<select aria-label="Clip speed" value={chosen.speed} disabled={blocked} onChange={e=>change(()=>updateClip(project,chosen.id,{speed:Number(e.target.value) as Speed},metadata))}>{[.5,1,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}</select></label><label><Volume2 size={14}/> Volume <span>{Math.round(chosen.volume*100)}%</span></label><input aria-label="Clip volume" type="range" min={0} max={1} step={.1} value={chosen.volume} disabled={blocked} onChange={e=>change(()=>updateClip(project,chosen.id,{volume:Number(e.target.value)},metadata))}/><button disabled={blocked} onClick={()=>change(()=>updateClip(project,chosen.id,{volume:chosen.volume===0?1:0},metadata))}>{chosen.volume===0?'Unmute source':'Mute source'}</button><AudioExtractionControls key={chosen.id+':extract-audio'} disabled={blocked||playing||autoSaving||mediaAnalysis.analyzing} busy={busy==='extract-audio'} reason={extractionReason()} rate={chosen.speed} onExtract={mode=>void extractSelected(mode)} onCancel={()=>operation.current?.abort()}/><details className={styles.details}><summary>Transform &amp; color</summary><label>Fit <select aria-label="Clip fit" value={visual.fit} disabled={blocked} onChange={e=>changeVisual({fit:e.target.value as ClipVisual['fit']})}><option value="contain">Contain</option><option value="cover">Fill / crop</option></select></label>
 {([['scale','Scale',.25,3,.05],['x','Horizontal position',-1,1,.05],['y','Vertical position',-1,1,.05],['rotation','Rotation',-180,180,5],['opacity','Opacity',0,1,.05],['brightness','Brightness',0,2,.05],['contrast','Contrast',0,2,.05],['saturation','Saturation',0,2,.05]] as const).map(([k,label,min,max,step])=><label key={k}>{label} · {visual[k]}<input aria-label={label} type="range" min={min} max={max} step={step} value={visual[k]} disabled={blocked||!colorSupported&&['brightness','contrast','saturation'].includes(k)} onChange={e=>changeVisual({[k]:Number(e.target.value)})}/></label>)}
 <CreativeLookPresets key={chosen.id} disabled={blocked} colorSupported={colorSupported} onApply={changeVisual} onError={e=>setError(err(e))}/>
 {!colorSupported&&<small>Color controls need Canvas filter support in this browser.</small>}<button disabled={blocked} onClick={()=>changeVisual({...DEFAULT_CLIP_VISUAL})}>Reset transform &amp; color</button></details><VideoCropControls key={chosen.id+':crop'} kind="primary" crop={chosen.crop} disabled={blocked||playing} onApply={crop=>change(()=>updateClipCrop(project,chosen.id,crop,metadata))} onError={e=>setError(err(e))}/><MotionKeyframeEditor key={chosen.id+':motion'} kind="video" keys={chosen.motionKeys} visual={visual} duration={clipDuration(chosen)} start={start} position={position} disabled={blocked||playing} engine={motionEngine} onUpsert={(key,previous)=>commitMotion('video',chosen.id,key,previous)} onRemove={at=>change(()=>removeMotionKey(project,'video',chosen.id,at,metadata))} onClear={()=>change(()=>clearMotionKeys(project,'video',chosen.id,metadata))} onSeek={at=>{stop();seek(at)}} onError={e=>setError(err(e))}/><details className={styles.details}><summary>Motion &amp; transitions</summary><TemplateStyleControls label="Clip template" style={chosen.templateStyle} disabled={blocked} onChange={style=>change(()=>updateClipTemplateStyle(project,chosen.id,style,metadata))}/><small className={styles.micro}>Original editable motion and transitions. Wipes reveal against black.</small></details><AdvancedTimingControls disabled={blocked||playing||autoSaving||!offlineSupport?.supported} freezeBusy={busy==='freeze'} canFreeze={!!located&&assets.length<MAX_ASSETS} onFreeze={n=>void freezeHere(n)} onCancel={()=>operation.current?.abort()} reverseBusy={busy==='reverse'} canReverse={chosen.volume===0&&chosen.outMs-chosen.inMs<=MAX_REVERSE_SOURCE_MS&&assets.length<MAX_ASSETS} reverseReason={chosen.volume!==0?'Mute source first to reverse without audio.':chosen.outMs-chosen.inMs>MAX_REVERSE_SOURCE_MS?'Trim or split to 12 seconds of source first.':assets.length>=MAX_ASSETS?'Free a media slot first.':undefined} onReverse={()=>void reverseSelected()} onRamp={rampSelected} reason={offlineSupport&&!offlineSupport.supported?offlineSupport.reason:undefined}/><small className={styles.micro}>Output {seconds(start)}–{seconds(start+clipDuration(chosen))}s · ripple timeline</small><div className={styles.actions}><button aria-label="Move clip earlier" disabled={blocked||project.clips.indexOf(chosen)===0} onClick={()=>change(()=>moveClip(project,chosen.id,project.clips.indexOf(chosen)-1,metadata))}><ArrowUp size={15}/></button><button aria-label="Move clip later" disabled={blocked||project.clips.indexOf(chosen)===project.clips.length-1} onClick={()=>change(()=>moveClip(project,chosen.id,project.clips.indexOf(chosen)+1,metadata))}><ArrowDown size={15}/></button><button disabled={blocked} onClick={()=>change(()=>removeClip(project,chosen.id,metadata))}><Trash2 size={14}/> Remove clip</button></div></>:<p className={styles.emptyHint}>Select a video clip, image overlay or audio layer in the timeline to edit it.</p>}</section>
  </div>
  <section className={styles.panel+' '+styles.timelinePanel} aria-label="Sequence timeline"><div className={styles.panelHead}><span>04 · TIMELINE</span><div className={styles.actions}><button disabled={blocked||!canSplit} onClick={splitHere}><Scissors size={15}/> Split at playhead</button><TimelineAnalysisControl analysis={mediaAnalysis} disabled={!active||blocked||playing}/><label>Zoom <select aria-label="Timeline zoom" value={zoom} disabled={blocked} onChange={e=>setZoom(Number(e.target.value))}><option value={0}>Fit</option>{[50,100,200,400].map(n=><option key={n} value={n}>{n} px/s</option>)}</select></label><small>{project.clips.length}/{MAX_CLIPS} cuts · {seconds(duration)} / 60s</small></div></div>
   <div className={styles.timelineScroll}><div className={styles.timelineBody} style={{width:timelineWidth}}><div className={styles.ruler} title="Drag ruler to scrub" onPointerDown={e=>{if(e.button!==0||blocked||!duration)return;stop();e.currentTarget.setPointerCapture(e.pointerId);scrubRuler(e)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))scrubRuler(e)}} onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){scrubRuler(e);e.currentTarget.releasePointerCapture(e.pointerId)}}}>{rulerTicks.map(t=><span key={t} style={{left:(duration?t/duration:0)*100+'%'}}>{seconds(t)}s</span>)}</div><MarkerLane markers={project.markers??[]} duration={duration} disabled={blocked} onSeek={seekMarker}/><div className={styles.track} data-primary-clip-row=""><div className={styles.trackLabel}>V1</div>{project.clips.map((c,i)=>{const a=assets.find(x=>x.meta.id===c.assetId);return <button key={c.id} aria-label={'Select clip '+(i+1)+' '+a?.meta.name} aria-pressed={!selectedTrack&&selected===c.id} disabled={blocked} draggable={!blocked} onDragStart={e=>dragStart(e,c.id)} onDragOver={e=>dragOver(e,c.id)} onDragLeave={()=>setDropTarget('')} onDrop={e=>dropClip(e,i)} onDragEnd={clearDrag} data-drop={dropTarget===c.id+':before'?'before':dropTarget===c.id+':after'?'after':undefined} className={styles.clip} style={{flexBasis:duration?clipDuration(c)/duration*100+'%':'0'}} onClick={()=>chooseClip(c.id)}>{mediaAnalysis.entries.get(c.assetId)?.thumbnails?.length||mediaAnalysis.entries.get(c.assetId)?.audio?.status==="ready"?<TimelineMediaStrip entry={mediaAnalysis.entries.get(c.assetId)} inMs={c.inMs} outMs={c.outMs} showTransients/>:a&&thumbs[a.meta.id]?<img className={styles.clipThumb} src={thumbs[a.meta.id]} alt=""/>:<Film size={14}/>}<span>{a?.meta.name??'Clip '+(i+1)}</span><small>{seconds(clipDuration(c))}s · {c.speed}×</small></button>})}{!project.clips.length&&<div className={styles.noClips}>Add local footage to start.</div>}<PrimaryClipTrimHandles project={project} assets={metadata} selectedId={chosen?.id} position={position} disabled={blocked||playing} onCommit={commit} onError={e=>setError(err(e))}/></div><ManualCaptionTimeline project={project} assets={metadata} duration={duration} position={position} selectedId={captionId} disabled={blocked||playing} onSelect={c=>{stop();captionEdit(c)}} onCommit={commitCaptionTiming} onRemove={removeCaptionFromTimeline} onError={e=>setError(err(e))}/><VideoOverlayRow project={project} assets={metadata} duration={duration} selected={selectedTrack?.kind==='video'} disabled={blocked} onSelect={layer=>selectTrack({kind:'video',id:layer.id},layer.startMs)} onCommit={commit} onError={e=>setError(err(e))}/><ManualTrackRows project={project} assets={metadata} duration={duration} selected={selectedTrack} disabled={blocked} mode={audioEditMode} onSelect={selectTrack} onSelectAudio={selectAudio} onCommit={commit} onError={e=>setError(err(e))}/>{duration>0&&<div className={styles.playhead} aria-hidden style={{left:'calc('+Math.min(100,position/duration*100)+'% + '+28*(1-Math.min(1,position/duration))+'px)'}}/>}</div></div><MarkerList key={project.name} markers={project.markers??[]} duration={duration} disabled={blocked} onAdd={addMarker} onSeek={seekMarker} onRemove={id=>change(()=>removeTimelineMarker(project,id,metadata))}/><small className={styles.micro}>V1 video · V2 picture-in-picture · CC captions · I image overlays · A audio layers. Drag a caption to move, use its selected edge handles to trim; snap to nearby cuts, cue edges and playhead (hold Shift to bypass). Focus a caption or handle to nudge with arrows; Delete removes that caption. Images and audio have independent positions within the video duration. Drag image overlays or audio clips to move. Select an image for duration handles or audio for trim/stretch handles; arrow keys nudge 50ms, Shift+arrow 500ms. Drag video clip bodies to reorder, or the selected V1 edge handles to ripple trim (snap to cuts/playhead; arrows nudge). Space plays, S splits video, Delete removes selected clip/layer, Ctrl/Cmd+Z undoes.</small>
  </section>
  <div className={styles.bottom}>
   <section className={styles.panel} aria-label="Caption editor"><div className={styles.panelHead}><span>05 · CAPTIONS</span><button disabled={blocked||!duration} onClick={()=>captionEdit()}><Plus size={14}/> New caption</button></div><label>Text<input aria-label="Caption text" value={captionText} maxLength={100} disabled={blocked||!duration} onChange={e=>setCaptionText(e.target.value)} placeholder="Concise on-screen caption"/></label><div className={styles.trimFields}><label>Start (s)<input aria-label="Caption start seconds" type="number" value={captionStart} min={0} step=".001" disabled={blocked||!duration} onChange={e=>setCaptionStart(e.target.value)}/></label><label>End (s)<input aria-label="Caption end seconds" type="number" value={captionEnd} min={0} step=".001" disabled={blocked||!duration} onChange={e=>setCaptionEnd(e.target.value)}/></label></div><button disabled={blocked||!duration||!captionText.trim()} onClick={applyCaption}>{captionId?'Update caption':'Add caption'}</button>{caption&&<button type="button" disabled={blocked||playing} onClick={duplicateSelectedCaption}>Duplicate caption</button>}{caption&&<CaptionStyleControls key={caption.id} style={captionStyle} disabled={blocked} onChange={changeCaptionStyle} engine={motionEngine} onPreview={()=>{stop();seek((caption.startMs+caption.endMs)/2)}}/>}{project.captions.map(c=><div className={styles.captionRow} key={c.id}><button disabled={blocked} onClick={()=>captionEdit(c)}><span>{c.text}</span><small>{seconds(c.startMs)}–{seconds(c.endMs)}s</small></button><button aria-label={'Remove caption '+c.text} disabled={blocked} onClick={()=>change(()=>removeCaption(project,c.id,metadata))}><Trash2 size={15}/></button></div>)}</section>
   <section ref={exportPanel} className={styles.panel} aria-label="Local export"><div className={styles.panelHead}><span>06 · EXPORT</span><small>DEVICE ONLY</small></div><label>Output size<select aria-label="Export quality" value={timingMode?360:height} disabled={blocked||timingMode} onChange={e=>{markPreviousOutput();setHeight(Number(e.target.value) as 360|720)}}><option value={360}>360p equivalent · recommended</option><option value={720} disabled={!support?.supported||!('experimental720' in support)||support.experimental720!==true}>720p equivalent · experimental</option></select></label><p className={styles.micro}>{timingMode?(offlineSupport?.supported?'Deterministic local timing export':offlineSupport?.reason??'Checking native timing support…'):support?.supported?'Browser-supported '+support.extension?.toUpperCase()+' · 24fps target; Recording and local playback verification each run in real time; performance depends on your device. Keep this tab visible. Video source audio and added audio layers are mixed at their selected volumes; image overlays are composited.':support?.reason??'Checking your browser’s local renderer…'}</p>
    {timingMode&&timingRequiresPitch&&<label><input type="checkbox" aria-label="Accept offline source audio pitch changes" checked={pitchAccepted} disabled={blocked} onChange={e=>setPitchAccepted(e.target.checked)}/> Accept pitch changes during speed-step audio resampling.</label>}
    {busy==='export'?<><progress ref={progressEl} aria-label="Local export recording and verification progress" value={0} max={1}/><button onClick={()=>operation.current?.abort()}>Cancel export</button></>:<button className={styles.primary} disabled={blocked||autoSaving||!duration||videoOverlayState!=='ready'||(timingMode?(!offlineSupport?.supported||(timingRequiresPitch&&!pitchAccepted)):!support?.supported)} onClick={()=>void render()}><Download size={16}/> Export local video</button>}
    {output&&<div className={styles.result}><div className={styles.resultHead}><strong>{outputPrevious?'Previous export':'Current export'}</strong><button disabled={blocked} onClick={clearOutput} aria-label="Discard export"><Trash2 size={13}/> Discard</button></div>{outputPrevious&&<p>This is the last successful export of {output.projectName}. It may not match the current edit.</p>}{busy==='export'?<p>Previous video is retained. Its preview will return after recording.</p>:<video ref={resultVideo} src={output.url} preload="metadata" controls playsInline aria-label="Exported manual video" onPlay={stop}/>}<p>{output.width}×{output.height} · {output.extension.toUpperCase()} · {seconds(output.durationMs)}s · {(output.size/1048576).toFixed(2)} MiB</p>{output.playback.status==='review'?<p className={styles.error}>{output.playback.message}</p>:<p className={styles.micro}>{output.playback.message}</p>}{busy!=='export'&&<a className={styles.primary} href={output.url} download={'megan-manual-edit.'+output.extension}><Download size={16}/> Download {output.extension.toUpperCase()}</a>}</div>}
   </section>
  </div>
  <div className={styles.status} role="status">{notice}</div>{error&&<p className={styles.error} role="alert">{error}</p>}
  <ReferenceTemplateExtractor key={accountId??"guest"} accountId={accountId} assets={assets} active={active} disabled={blockedWithoutReference||playing||autoSaving||mediaAnalysis.analyzing} onBusyChange={setReferenceBusy} onApply={applyTemplateProject} onImportReplacements={importTemplateMedia}/>

  <details className={styles.details}><summary>Project files & storage</summary><p>Named projects and the separate legacy device copy include the timeline and local source media. Saves are separate for guest and each account. No cloud synchronization. JSON contains timeline instructions only and requires matching local asset IDs.</p><div className={styles.actions}><button disabled={blocked} onClick={downloadProject}>Download project JSON</button><input className={styles.hiddenInput} ref={jsonInput} type="file" accept=".json,application/json" aria-label="Import local project JSON" onChange={e=>void importProject(e.target.files?.[0])}/><button disabled={blocked} onClick={()=>jsonInput.current?.click()}>Import project JSON</button><button disabled={blocked} onClick={resetLocal}>Clear current edit</button><button disabled={blocked} onClick={()=>void storage('save')}>Save legacy device copy</button><button disabled={blocked} onClick={()=>void storage('delete')}>Delete legacy device copy</button></div><p>Prefer a native desktop editor? <a href="https://concatapp.com/" target="_blank" rel="noreferrer">Official Concat <ArrowUpRight size={12}/></a> is a separate app; this browser editor is independently built and has a simpler workflow.</p></details>
  </>}
  </div>
  {boundaryOpen&&<BoundaryTransitionStudio active={studioActive} project={project} assets={assets} initialRecipe={boundarySeed} onClose={()=>{setBoundaryOpen(false);setBoundarySeed(undefined)}}/>}
 </section>
}
