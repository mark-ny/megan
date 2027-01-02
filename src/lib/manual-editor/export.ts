/** Browser-local playback/canvas export. No provider, worker, URL fetch or server path. */
import {clipDuration,projectDuration,validateProject,locatePlayhead,DEFAULT_CLIP_VISUAL,DEFAULT_CAPTION_STYLE,type Project,type Clip} from './timeline';
import {planTemplateFrame,clipTemplateWipe,drawTemplateVeil} from './template-style-render';
import {loadVideoOverlayFrames,disposeVideoOverlayFrames,drawVideoOverlay,type VideoOverlayFrames} from './video-overlay-render';
import {inspectMedia,disposeMedia,type LocalAsset} from './media';
import {motionVisualAt} from './motion-keyframes';
import {loadOverlayImages,disposeOverlayImages,drawImageOverlays,loadTrackAudio,scheduleTrackAudio,type OverlayImages,type TrackMix} from './track-render';

export type ManualExportExtension='mp4'|'webm';
export type ManualExportSupport={supported:true;mime:string;extension:ManualExportExtension;experimental720:boolean}|{supported:false;mime:null;extension:null;reason:string;experimental720:false};
export type ManualPlaybackAssessment={status:'smooth'|'review';message:string};
export type ManualExportResult={blob:Blob;mime:string;extension:ManualExportExtension;width:number;height:number;durationMs:number;playback:ManualPlaybackAssessment};
export type ManualExportOptions={height:360|720;signal?:AbortSignal;onProgress?:(fraction:number)=>void};
const MAX_RECORD_BYTES=64*1024*1024;
const FPS=24;
const formats=[
  {mime:'video/mp4;codecs=avc1.42001f,mp4a.40.2',extension:'mp4'},
  {mime:'video/webm;codecs=vp8,opus',extension:'webm'},
  {mime:'video/webm;codecs=vp9,opus',extension:'webm'}
] as const;
function supportedFormats(){
  if(typeof window==='undefined'||typeof MediaRecorder==='undefined'||typeof MediaRecorder.isTypeSupported!=='function'||
    typeof MediaStream==='undefined'||typeof AudioContext==='undefined'||typeof HTMLCanvasElement==='undefined'||
    typeof HTMLCanvasElement.prototype.captureStream!=='function')return [];
  return formats.filter(f=>{try{return MediaRecorder.isTypeSupported(f.mime);}catch{return false;}});
}
export function manualExportSupport():ManualExportSupport{
  const format=typeof HTMLVideoElement!=='undefined'&&typeof HTMLVideoElement.prototype.requestVideoFrameCallback==='function'?supportedFormats()[0]:undefined;
  return format?{supported:true,...format,experimental720:typeof HTMLVideoElement!=='undefined'&&typeof HTMLVideoElement.prototype.requestVideoFrameCallback==='function'}:{supported:false,mime:null,extension:null,experimental720:false,reason:'This browser does not support the required canvas/audio recording formats. Use a supported desktop browser or download the project and edit locally.'};
}
/** Some browsers advertise canvas recording yet lack the Canvas 2D filter API. */
export function manualColorAdjustmentsSupported():boolean{
 if(typeof document==='undefined')return false;
 try{const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d');if(!ctx||!('filter' in ctx))return false;ctx.filter='brightness(0.5)';return ctx.filter!=='none';}catch{return false;}
}
export function manualDimensions(aspect:Project['aspect'],height:360|720){
  if(height!==360&&height!==720)throw Error('Select 360p or 720p export.');
  if(aspect==='9:16')return {width:height,height:height*16/9};
  if(aspect==='16:9')return {width:height*16/9,height};
  if(aspect==='1:1')return {width:height,height};
  throw Error('Unsupported frame aspect.');
}
function linesFor(ctx:CanvasRenderingContext2D,value:string,maxWidth:number){
  const lines:string[]=[];let line='';
  for(const word of value.trim().split(/\s+/u)){
    if(line&&ctx.measureText(line+' '+word).width<=maxWidth){line+=' '+word;continue;}
    if(line){lines.push(line);line='';}
    for(const c of Array.from(word)){
      if(line&&ctx.measureText(line+c).width>maxWidth){lines.push(line);line='';}
      line+=c;
    }
  }
  if(line)lines.push(line);
  return lines;
}
/** Exact shared preview/export framing; captions are inert canvas text. Never fetch assets. */
export function drawManualFrame(ctx:CanvasRenderingContext2D,video:HTMLVideoElement|null,project:Project,outputMs:number,images?:OverlayImages,videoOverlay?:VideoOverlayFrames|null){
  const {width:w,height:h}=ctx.canvas;
  ctx.save();
  try{
    ctx.setTransform(1,0,0,1,0,0);
    ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
    if('filter' in ctx)ctx.filter='none';
    ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
    if(video&&video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0){
      // Clip visual settings use output-relative coordinates and the same frame graph
      // for preview and export, so changing resolution does not change framing.
      const location=locatePlayhead(project,outputMs),visual=location?motionVisualAt(location.clip.visual??DEFAULT_CLIP_VISUAL,location.clip.motionKeys,outputMs-location.startMs,location.endMs-location.startMs):DEFAULT_CLIP_VISUAL;
      const style=planTemplateFrame(location?.clip.templateStyle,outputMs-(location?.startMs??0),location?location.endMs-location.startMs:0);
      const scale=(visual.fit==='cover'?Math.max(w/video.videoWidth,h/video.videoHeight):Math.min(w/video.videoWidth,h/video.videoHeight))*visual.scale*style.scale;
      const vw=video.videoWidth*scale,vh=video.videoHeight*scale;
      ctx.save();
      try{
        clipTemplateWipe(ctx,style);
        ctx.translate(w/2+(visual.x+style.x)*w,h/2+(visual.y+style.y)*h);
        if(visual.rotation+style.rotation)ctx.rotate((visual.rotation+style.rotation)*Math.PI/180);
        ctx.globalAlpha=visual.opacity;
        if(visual.brightness!==1||visual.contrast!==1||visual.saturation!==1){
          // All values originate in bounded numeric project fields, not CSS supplied by users.
          if(!('filter' in ctx))throw Error('This browser does not support clip color adjustments. Reset color adjustments or use a supported browser.');
          ctx.filter='brightness('+visual.brightness+') contrast('+visual.contrast+') saturate('+visual.saturation+')';
        }
        ctx.drawImage(video,-vw/2,-vh/2,vw,vh);
      }finally{ctx.restore();}
      drawTemplateVeil(ctx,style);
    }
    drawVideoOverlay(ctx,project,outputMs,videoOverlay);
    drawImageOverlays(ctx,project,outputMs,images);
    const active=project.captions.filter(c=>c.startMs<=outputMs&&outputMs<c.endMs);
    if(!active.length)return;
    const text=active.map(c=>c.text).join(' '),style=active[0].style??DEFAULT_CAPTION_STYLE;
    const short=Math.min(w,h), margin=Math.ceil(short*.075);
    const maxWidth=w-margin*2;
    let fontSize=Math.max(12,Math.round(short*.061*style.fontScale)), lines:string[]=[];
    const maxPanelHeight=h*.36;
    for(;;){
      ctx.font='600 '+fontSize+'px Arial, sans-serif';
      lines=linesFor(ctx,text,maxWidth-fontSize);
      if(lines.length*fontSize*1.24+fontSize<=maxPanelHeight||fontSize<=10)break;
      fontSize--;
    }
    if(!lines.length)return;
    const lineHeight=fontSize*1.24,padding=Math.ceil(fontSize*.42);
    const visibleLines=Math.min(lines.length,Math.max(1,Math.floor((maxPanelHeight-padding*2)/lineHeight)));
    // Typical bounded nonoverlapping captions fit directly. If a malformed draft
    // outside project validation overflows, clip inside the safe area, never spill.
    const shown=lines.slice(0,visibleLines);
    if(visibleLines<lines.length){
      let last=shown[shown.length-1];
      while(last&&ctx.measureText(last+'…').width>maxWidth-fontSize)last=Array.from(last).slice(0,-1).join('');
      shown[shown.length-1]=last+'…';
    }
    const panelH=shown.length*lineHeight+padding*2;
    const panelW=Math.min(maxWidth,Math.ceil(Math.max(...shown.map(l=>ctx.measureText(l).width))+padding*2));
    const x=(w-panelW)/2,y=style.position==='top'?Math.ceil(h*.12):style.position==='center'?(h-panelH)/2:h-Math.ceil(h*.12)-panelH;
    ctx.fillStyle=style.background;ctx.globalAlpha=style.backgroundOpacity;ctx.fillRect(x,y,panelW,panelH);ctx.globalAlpha=1;
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=style.color;
    for(let i=0;i<shown.length;i++)ctx.fillText(shown[i],w/2,y+padding+lineHeight*(i+.5),maxWidth-padding*2);
  }finally{ctx.restore();}
}
function failure(signal:AbortSignal){
  return signal.reason instanceof Error?signal.reason:new DOMException('Manual export cancelled.','AbortError');
}
function check(signal:AbortSignal){if(signal.aborted)throw failure(signal);}
function waitEvent(target:EventTarget,type:string,signal:AbortSignal,timeoutMs:number,trigger?:()=>void){
  check(signal);
  return new Promise<Event>((resolve,reject)=>{
    let timer:ReturnType<typeof setTimeout>;
    const cleanup=()=>{clearTimeout(timer);target.removeEventListener(type,ok);target.removeEventListener('error',bad);signal.removeEventListener('abort',cancel);};
    const ok=(event:Event)=>{cleanup();resolve(event);};
    const bad=()=>{cleanup();reject(Error('The local browser media operation failed.'));};
    const cancel=()=>{cleanup();reject(failure(signal));};
    timer=setTimeout(()=>{cleanup();reject(Error('The browser media operation timed out ('+type+').'));},timeoutMs);
    target.addEventListener(type,ok,{once:true});target.addEventListener('error',bad,{once:true});
    signal.addEventListener('abort',cancel,{once:true});
    try{trigger?.();}catch(e){cleanup();reject(e);}
    if(signal.aborted)cancel();
  });
}
function awaitBounded<T>(promise:Promise<T>,signal:AbortSignal,timeoutMs:number,label:string):Promise<T>{
  check(signal);
  return new Promise<T>((resolve,reject)=>{
    let done=false;
    let timer:ReturnType<typeof setTimeout>;
    const finish=(error:unknown,value?:T)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);if(error)reject(error);else resolve(value as T);};
    const cancel=()=>finish(failure(signal));
    timer=setTimeout(()=>finish(Error(label+' timed out.')),timeoutMs);
    signal.addEventListener('abort',cancel,{once:true});
    promise.then(v=>finish(null,v),e=>finish(e));
    if(signal.aborted)cancel();
  });
}
async function ready(video:HTMLVideoElement,signal:AbortSignal){
  check(signal);if(video.error)throw Error('The local video cannot be decoded.');
  if(video.readyState<2)await waitEvent(video,'loadeddata',signal,8000);
  if(video.readyState<2||!video.videoWidth||!video.videoHeight)throw Error('The local video cannot be decoded.');
}
async function prepare(video:HTMLVideoElement,url:string,clip:Clip,signal:AbortSignal){
  check(signal);video.pause();
  if(video.src!==url){
    await waitEvent(video,'loadedmetadata',signal,8000,()=>{video.src=url;video.load();});
  }
  if(Number.isFinite(video.duration)&&clip.outMs>video.duration*1000+100)throw Error('A clip exceeds the actual local video duration.');
  video.playbackRate=clip.speed;video.defaultPlaybackRate=clip.speed;
  video.preservesPitch=true;
  const start=clip.inMs/1000;
  if(Math.abs(video.currentTime-start)>.002||video.seeking)
    await waitEvent(video,'seeked',signal,8000,()=>{video.currentTime=start;});
  await ready(video,signal);
  if(Math.abs(video.currentTime-start)>.08)throw Error('Browser could not seek to the selected trim.');
}
function renderClip(video:HTMLVideoElement,ctx:CanvasRenderingContext2D,project:Project,clip:Clip,offset:number,total:number,outputClock:number,signal:AbortSignal,progress:(fraction:number)=>void,track:CanvasCaptureMediaStreamTrack,manualFrames:boolean,images?:OverlayImages,videoOverlay?:VideoOverlayFrames|null){
  const end=clip.outMs/1000, span=clipDuration(clip);
  return new Promise<void>((resolve,reject)=>{
    let timer:ReturnType<typeof setTimeout>,done=false;
    const started=performance.now();
    let lastTime=video.currentTime,lastAdvance=started,nextDraw=started+1000/FPS;
    const cleanup=()=>{clearTimeout(timer);video.removeEventListener('error',bad);signal.removeEventListener('abort',abort);};
    const finish=(error?:unknown)=>{if(done)return;done=true;cleanup();if(error)reject(error);else resolve();};
    const abort=()=>finish(failure(signal));
    const bad=()=>finish(Error('A local clip stopped decoding.'));
    const next=()=>{
      const now=performance.now();
      if(signal.aborted){abort();return;}
      if(video.error){bad();return;}
      const current=video.currentTime;
      const timelineElapsed=now-outputClock;
      if(timelineElapsed>=offset+span||current>=end-.001||video.ended){
        if(current<end-.1||timelineElapsed>offset+span+120||timelineElapsed<offset+span-120){finish(Error('Local playback could not stay synchronized with the selected trim. Close other tabs and try again.'));return;}
        progress((offset+span)/total);finish();return;
      }
      if(current>lastTime+.002){lastAdvance=now;lastTime=current;}
      if(now-lastAdvance>2600||now-started>span+4000){finish(Error('Local playback stalled. Keep the editor visible and try again.'));return;}
      try{
        if(video.readyState>=2&&now+2>=nextDraw){
          // Advance target clock without attempting to burst-catch-up after stalls.
          nextDraw=Math.max(nextDraw+1000/FPS,now+1000/FPS/2);
          const elapsed=Math.max(0,Math.min(span,timelineElapsed-offset));
          if(Math.abs((current*1000-clip.inMs)/clip.speed-elapsed)>120){finish(Error('Local playback fell behind the edit timeline ('+Math.round((current*1000-clip.inMs)/clip.speed-elapsed)+' ms). Close other tabs and try again.'));return;}
          drawManualFrame(ctx,video,project,offset+elapsed,images,videoOverlay);if(manualFrames)track.requestFrame();progress((offset+elapsed)/total);
        }
      }catch(e){finish(e);return;}
      timer=setTimeout(next,Math.max(4,Math.min(12,(end-video.currentTime)*1000/clip.speed)));
    };
    signal.addEventListener('abort',abort,{once:true});video.addEventListener('error',bad,{once:true});
    if(signal.aborted){abort();return;}
    timer=setTimeout(next,Math.max(4,Math.min(12,(end-video.currentTime)*1000/clip.speed)));
  });
}
async function verifyContainer(blob:Blob,extension:ManualExportExtension){
  if(blob.size<64||blob.size>MAX_RECORD_BYTES)throw Error('The browser did not produce a valid bounded video.');
  const h=new Uint8Array(await blob.slice(0,16).arrayBuffer());
  const ok=extension==='mp4'?h[4]===102&&h[5]===116&&h[6]===121&&h[7]===112:h[0]===0x1a&&h[1]===0x45&&h[2]===0xdf&&h[3]===0xa3;
  if(!ok)throw Error('The browser recorded a different video container than expected.');
}
/** Frame callbacks measure presentation on this device, not the complete
 * encoded frame sequence. A completed, decodable file can miss callbacks
 * on a busy CPU; flag that uncertainty instead of discarding the file.
 * Metadata/duration/container/decode errors still reject the export. */
export function assessManualPlayback(stamps:readonly number[],durationMs:number,height:360|720):ManualPlaybackAssessment{
  if(!Number.isFinite(durationMs)||durationMs<=0||!stamps.length||stamps.length>2000||
    stamps.some((t,i)=>!Number.isFinite(t)||t<0||(i>0&&t<stamps[i-1])))
    throw Error('Recorded video did not produce valid decoded playback frames.');
  const distinct=stamps.filter((t,i)=>i===0||t>stamps[i-1]);
  const expected=durationMs/1000;
  const maxGap=distinct.slice(1).reduce((max,t,i)=>Math.max(max,t-distinct[i]),0);
  if(distinct.length<Math.max(1,Math.floor(expected*(height===720?16:14)))||distinct[0]>.18||
    distinct[distinct.length-1]<expected-.16||maxGap>.25)
    return {status:'review',message:'The file played to the end, but this device could not confirm smooth playback. Preview it before sharing. Download is available; try closing other tabs or using 360p if it looks choppy.'};
  return {status:'smooth',message:'Local playback check passed.'};
}
async function verifyPlayback(blob:Blob,durationMs:number,height:360|720,signal:AbortSignal):Promise<ManualPlaybackAssessment>{
  const video=document.createElement('video');
  if(typeof video.requestVideoFrameCallback!=='function')throw Error('Decoded video verification is unavailable in this browser. Use a supported desktop browser.');
  video.preload='auto';video.muted=true;video.playsInline=true;
  video.setAttribute('aria-hidden','true');video.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:.01;pointer-events:none;z-index:-1';
  const url=URL.createObjectURL(blob);
  let callback=0;
  try{
    document.body.appendChild(video);
    await waitEvent(video,'loadedmetadata',signal,8000,()=>{video.src=url;video.load();});
    await ready(video,signal);
    const stamps:number[]=[];
    let bad=false;
    const sample:VideoFrameRequestCallback=(_now,metadata)=>{
      if(signal.aborted)return;
      if(!Number.isFinite(metadata.mediaTime)||metadata.mediaTime<0||stamps.length>=2000)bad=true;
      else if(stamps.length&&metadata.mediaTime<stamps[stamps.length-1])bad=true;
      else if(!stamps.length||metadata.mediaTime>stamps[stamps.length-1])stamps.push(metadata.mediaTime);
      callback=video.requestVideoFrameCallback(sample);
    };
    callback=video.requestVideoFrameCallback(sample);
    const ended=waitEvent(video,'ended',signal,Math.min(65000,durationMs+4500));
    await Promise.all([ended,awaitBounded(video.play(),signal,2600,'Recorded video playback verification')]);
    if(bad||video.error||!video.ended)throw Error('Recorded video did not complete valid decoded playback.');
    return assessManualPlayback(stamps,durationMs,height);
  }finally{
    try{video.cancelVideoFrameCallback(callback);}catch{/* released */}
    releaseVideo(video);video.remove();URL.revokeObjectURL(url);
  }
}
function releaseVideo(video:HTMLVideoElement){
  video.pause();video.removeAttribute('src');video.load();
}
/** Real-time 24fps target. At most one video element plays and contributes to
 * one audio track. Pause recording while seeking trims; no source upload/fetch. */
export async function exportManualVideo(input:Project,assets:ReadonlyMap<string,LocalAsset>,options:ManualExportOptions):Promise<ManualExportResult>{
  const support=manualExportSupport();
  if(!support.supported)throw Error(support.reason);
  if(options.height===720&&!support.experimental720)throw Error('720p verification is unavailable in this browser. Select 360p.');
  if(document.hidden||document.visibilityState!=='visible')throw Error('Keep the editor in the foreground while exporting.');
  if(options.signal?.aborted)throw options.signal.reason??new DOMException('Manual export cancelled.','AbortError');
  const project=validateProject(input,[...assets.values()].map(a=>a.meta));
  const total=projectDuration(project);
  // Splitting a continuous source region is a timeline edit, not a visual
  // transition. Coalesce identical contiguous playback ranges to avoid an
  // unnecessary decoder restart and audio discontinuity at the split.
  const playbackClips:Clip[]=[];
  for(const clip of project.clips){
    const previous=playbackClips[playbackClips.length-1];
    if(previous&&previous.assetId===clip.assetId&&previous.outMs===clip.inMs&&previous.speed===clip.speed&&previous.volume===clip.volume){
      previous.outMs=clip.outMs;
    }else playbackClips.push({...clip});
  }
  if(!project.clips.length||total<=0||total>60000)throw Error('Choose a timeline of up to 60 seconds.');
  const {width,height}=manualDimensions(project.aspect,options.height);
  const usedIds=new Set(project.clips.map(c=>c.assetId));
  // Never trust asset.url: only use new local object URLs made from provided Blobs.
  for(const id of usedIds){
    const asset=assets.get(id);
    if(!asset||asset.meta.id!==id||!(asset.blob instanceof Blob)||asset.blob.size!==asset.meta.size||asset.blob.type!==asset.meta.mime)
      throw Error('A selected local video is unavailable or changed. Reattach it.');
  }
  const controller=new AbortController(),signal=controller.signal;
  const cancel=()=>controller.abort(options.signal?.reason??new DOMException('Manual export cancelled.','AbortError'));
  const visibility=()=>{if(document.hidden||document.visibilityState!=='visible')controller.abort(Error('Export stopped because the editor left the foreground.'));};
  const leave=()=>controller.abort(Error('Export stopped because the page was left.'));
  options.signal?.addEventListener('abort',cancel,{once:true});
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('pagehide',leave,{once:true});
  const deadline=setTimeout(()=>controller.abort(Error('Manual export exceeded its time limit.')),Math.min(220000,total*2+45000+project.clips.length*2500));
  const urls=new Map<string,string>();
  const players=[document.createElement('video'),document.createElement('video')];
  for(const video of players){video.playsInline=true;video.preload='auto';video.muted=false;video.volume=1;}
  const sources:MediaElementAudioSourceNode[]=[],gains:GainNode[]=[];
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  let audio:AudioContext|undefined,destination:MediaStreamAudioDestinationNode|undefined;
  let captured:MediaStream|undefined,recorder:MediaRecorder|undefined;
  let videoOverlay:VideoOverlayFrames|null=null;
  let images:Map<string,ImageBitmap>|undefined,audioBuffers:Map<string,AudioBuffer>|undefined,independentMix:TrackMix|undefined;
  let chunks:Blob[]=[],bytes=0;
  let lastProgressAt=-Infinity,lastProgress=0;
  const progress=(fraction:number)=>{
    const now=performance.now();
    // React/UI progress should not compete with capture/encoding on every frame.
    if(now-lastProgressAt<125)return;
    lastProgressAt=now;lastProgress=Math.max(lastProgress,Math.min(.99,fraction));options.onProgress?.(lastProgress);
  };
  let onData:((event:BlobEvent)=>void)|undefined,onRecorderError:(()=>void)|undefined;
  try{
    check(signal);
    // Resume in the user's explicit click event, before the first await.
    audio=new AudioContext();
    const resumed=audio.resume();
    destination=audio.createMediaStreamDestination();
    for(const video of players){
      const mediaSource=audio.createMediaElementSource(video),gain=audio.createGain();
      gain.gain.value=0;mediaSource.connect(gain);gain.connect(destination);sources.push(mediaSource);gains.push(gain);
    }
    await awaitBounded(resumed,signal,4000,'Browser audio initialization');
    if(audio.state!=='running')throw Error('Browser audio export requires an active foreground user gesture.');
    // Decode supplemental local media once, before recording starts. No
    // image decode or PCM allocation competes against the real-time clock.
    if(project.videoOverlays?.length)videoOverlay=await loadVideoOverlayFrames(project,assets,signal);
    if(project.overlays?.length)images=await loadOverlayImages(project,assets,signal);
    if(project.audioTracks?.length)audioBuffers=await loadTrackAudio(project,assets,audio,signal);
    for(const id of usedIds)urls.set(id,URL.createObjectURL(assets.get(id)!.blob));
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error('Browser canvas export is unavailable.');
    const first=playbackClips[0],second=playbackClips[1];
    await Promise.all([prepare(players[0],urls.get(first.assetId)!,first,signal),
      ...(second?[prepare(players[1],urls.get(second.assetId)!,second,signal)]:[])]);
    // Warm each prepared element's playback/audio pipeline with zero gain
    // before recording starts; reset to the exact trim after the first
    // playback event so later cuts do not pay the decoder startup cost.
    await Promise.all([first,...(second?[second]:[])].map(async(clip,slot)=>{
      const player=players[slot];
      await awaitBounded(player.play(),signal,2600,'Local decoder warm-up');
      player.pause();await prepare(player,urls.get(clip.assetId)!,clip,signal);
    }));
    drawManualFrame(ctx,players[0],project,0,images,videoOverlay);
    captured=canvas.captureStream(0);
    let manualFrames=typeof (captured.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack|undefined)?.requestFrame==='function';
    if(!manualFrames){for(const t of captured.getTracks())t.stop();captured=canvas.captureStream(FPS);}
    if(captured.getVideoTracks().length!==1||destination.stream.getAudioTracks().length!==1)throw Error('Browser capture stream is unavailable.');
    const recording=new MediaStream([...captured.getVideoTracks(),...destination.stream.getAudioTracks()]);
    // Try only explicitly feature-supported formats, before any recording begins.
    let selected:typeof formats[number]|undefined;
    for(const format of supportedFormats()){
      try{recorder=new MediaRecorder(recording,{mimeType:format.mime,videoBitsPerSecond:options.height===720?2200000:1100000,audioBitsPerSecond:128000});selected=format;break;}
      catch{/* Constructor refused this advertised MIME. Try another known supported MIME before recording. */}
    }
    if(!recorder||!selected)throw Error('Browser could not initialize a supported video format.');
    const extension=selected.extension;
    onData=(event:BlobEvent)=>{
      if(signal.aborted||!event.data.size)return;
      bytes+=event.data.size;
      if(bytes>MAX_RECORD_BYTES){chunks=[];controller.abort(Error('Recording exceeded the 64 MiB export limit. Try a shorter timeline or 360p.'));return;}
      chunks.push(event.data);
    };
    onRecorderError=()=>controller.abort(Error('Browser recorder failed. The local project was preserved.'));
    recorder.addEventListener('dataavailable',onData);recorder.addEventListener('error',onRecorderError);
    let offset=0,outputClock=0;
    // Alternate just two pre-seeked local elements. Only the active one may
    // play or contribute audio. Prepare the following trim during playback,
    // avoiding recorder pause/resume timeline drift and recording seek gaps.
    let pending:{index:number;ready:boolean;error?:unknown}|undefined;
    for(let i=0;i<playbackClips.length;i++){
      check(signal);
      if(i>=2){
        if(pending?.index!==i||!pending.ready)throw pending?.error??Error('The next trim could not be prepared in real time. Try longer cuts or 360p.');
        pending=undefined;
      }
      const clip=playbackClips[i],slot=i%2,video=players[slot],gain=gains[slot];
      if(video.seeking||video.readyState<2||Math.abs(video.currentTime-clip.inMs/1000)>.08)
        throw Error('The next local cut is no longer ready. Try 360p or longer cuts.');
      const next=playbackClips[i+1];
      if(i>=1&&next){
        const preparation={index:i+1,ready:false} as {index:number;ready:boolean;error?:unknown};
        pending=preparation;
        void prepare(players[1-slot],urls.get(next.assetId)!,next,signal).then(()=>{preparation.ready=true;},error=>{preparation.error=error;});
      }
      if(i===0)outputClock=performance.now();
      gain.gain.setValueAtTime(clip.volume,audio.currentTime);
      const firstFrame=()=>{
        drawManualFrame(ctx,video,project,offset,images,videoOverlay);
        if(manualFrames)(captured!.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack).requestFrame();
      };
      const begin=i?Promise.resolve():waitEvent(recorder,'start',signal,4000,()=>{
        recorder!.start(250);
        if(audioBuffers)independentMix=scheduleTrackAudio(audio!,destination!,project.audioTracks??[],audioBuffers,0,total,audio!.currentTime);
        firstFrame();
      });
      if(i)firstFrame();
      const playback=awaitBounded(video.play(),signal,2600,'Local video playback');
      const rendering=renderClip(video,ctx,project,clip,offset,total,outputClock,signal,progress,captured!.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack,manualFrames,images,videoOverlay);
      await Promise.all([begin,playback,rendering]);
      video.pause();gain.gain.setValueAtTime(0,audio.currentTime);
      offset+=clipDuration(clip);
    }
    await waitEvent(recorder,'stop',signal,8000,()=>recorder!.stop());
    check(signal);
    const mime=recorder.mimeType||selected.mime;
    if(mime.toLowerCase().split(';')[0]!=='video/'+extension||chunks.some(c=>c.type&&c.type.toLowerCase().split(';')[0]!=='video/'+extension))
      throw Error('Browser recorder returned a different media format.');
    const blob=new Blob(chunks,{type:mime});
    await verifyContainer(blob,extension);check(signal);
    // Release source decoders, capture encoder tracks and source audio before
    // replay verification. The encoded bytes are independent of these objects.
    independentMix?.dispose();independentMix=undefined;audioBuffers?.clear();
    disposeVideoOverlayFrames(videoOverlay);videoOverlay=null;
    if(images){disposeOverlayImages(images);images=undefined}
    for(const player of players)releaseVideo(player);
    for(const track of [...captured.getTracks(),...destination.stream.getTracks()])track.stop();
    await awaitBounded(audio.close(),signal,3000,'Browser audio cleanup');
    // Re-inspect the actual recorded bytes locally, including a decoded frame
    // and finite observed duration (WebM recordings often omit initial duration).
    const inspected=await inspectMedia(blob.slice(0,blob.size,'video/'+extension),[],{name:'manual-edit.'+extension,signal});
    let durationMs:number;
    try{
      durationMs=inspected.meta.durationMs;
      if(inspected.meta.width!==width||inspected.meta.height!==height)throw Error('Recorded video dimensions differ from the selected export.');
      const tolerance=Math.max(220,Math.min(500,total*.02+project.clips.length*25));
      if(Math.abs(durationMs-total)>tolerance)throw Error('Recorded duration ('+durationMs+' ms) drifted beyond the selected edit ('+Math.round(total)+' ms). Try 360p or a shorter timeline.');
    }finally{disposeMedia(inspected);}
    check(signal);
    const playback=await verifyPlayback(blob,durationMs,options.height,signal);
    check(signal);
    options.onProgress?.(1);
    return {blob,mime,extension,width,height,durationMs,playback};
  }finally{
    if(!signal.aborted)controller.abort(Error('Local export finished.'));
    clearTimeout(deadline);options.signal?.removeEventListener('abort',cancel);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',leave);
    if(recorder){
      if(onData)recorder.removeEventListener('dataavailable',onData);
      if(onRecorderError)recorder.removeEventListener('error',onRecorderError);
      if(recorder.state!=='inactive'){try{recorder.stop();}catch{/* already stopped */}}
    }
    chunks=[];
    independentMix?.dispose();audioBuffers?.clear();if(images)disposeOverlayImages(images);disposeVideoOverlayFrames(videoOverlay);
    for(const video of players)releaseVideo(video);
    for(const gain of gains){try{if(audio)gain.gain.setValueAtTime(0,audio.currentTime);gain.disconnect();}catch{/* already released */}}
    for(const track of [...(captured?.getTracks()??[]),...(destination?.stream.getTracks()??[])])track.stop();
    for(const mediaSource of sources){try{mediaSource.disconnect();}catch{/* already released */}}
    if(audio&&audio.state!=='closed'){try{await Promise.race([audio.close(),new Promise<void>(resolve=>setTimeout(resolve,1500))]);}catch{/* already closed */}}
    for(const url of urls.values())URL.revokeObjectURL(url);
    canvas.width=0;canvas.height=0;
  }
}
