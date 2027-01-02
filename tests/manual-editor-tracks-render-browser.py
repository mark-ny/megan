"""Browser-native independent track preview, shared canvas and encoded RGB/PCM proof.

Only generated original color cards and non-musical diagnostic sine frequencies.
Run from any directory with Python/Pillow/numpy/Playwright, ffmpeg and Chromium.
Optional MEGAN_TRACK_PROOF_DIR preserves the proof download and measurements.
"""
import hashlib,json,os,subprocess,tempfile
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
REPO=Path(__file__).resolve().parent.parent
STRETCHED_EXPORT=os.getenv('MEGAN_STRETCHED_EXPORT')=='1'
with tempfile.TemporaryDirectory(prefix='megan-tracks-') as folder:
 work=Path(folder); (work/'entry.ts').write_text('\n'.join('export * from '+json.dumps(str(REPO/'src/lib/manual-editor'/m))+';' for m in ('timeline.ts','media.ts','track-render.ts','export.ts')))
 subprocess.run([str(REPO/'node_modules/.bin/esbuild'),str(work/'entry.ts'),'--bundle','--format=iife','--global-name=MeganTrackQA','--target=chrome110','--outfile='+str(work/'bundle.js')],check=True)
 def ff(*args):subprocess.run(['ffmpeg','-v','error','-y',*args],check=True)
 base=work/'base.webm'
 ff('-f','lavfi','-i','color=c=red:s=320x180:r=24:d=4','-f','lavfi','-i','sine=frequency=310:sample_rate=48000:duration=4','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-c:a','libopus','-shortest',str(base))
 green=work/'green.png';blue=work/'blue.png'
 Image.new('RGBA',(64,64),(0,255,0,255)).save(green);Image.new('RGBA',(64,64),(0,0,255,255)).save(blue)
 audio=work/'tone-a.wav';second=work/'tone-b.wav'
 ff('-f','lavfi','-i','sine=frequency=1900:sample_rate=48000:duration=0.5','-f','lavfi','-i','sine=frequency=730:sample_rate=48000:duration=2','-f','lavfi','-i','sine=frequency=2000:sample_rate=48000:duration=0.5','-filter_complex','[0:a][1:a][2:a]concat=n=3:v=0:a=1[a]','-map','[a]','-c:a','pcm_s16le',str(audio))
 ff('-f','lavfi','-i','sine=frequency=1130:sample_rate=48000:duration=2','-c:a','pcm_s16le',str(second))
 mp3=work/'sfx.mp3';ogg=work/'sfx.ogg'
 ff('-f','lavfi','-i','sine=frequency=710:sample_rate=44100:duration=2','-c:a','libmp3lame',str(mp3))
 ff('-f','lavfi','-i','sine=frequency=1310:sample_rate=44100:duration=2','-c:a','libvorbis',str(ogg))
 files=[base,green,blue,audio,second,mp3,ogg];hashes={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  page=browser.new_page(accept_downloads=True)
  remote=[]
  page.route('http://**/*',lambda r:(remote.append(r.request.url),r.abort()))
  page.route('https://**/*',lambda r:(remote.append(r.request.url),r.abort()))
  page.set_content('<video muted playsinline></video><canvas width="360" height="360"></canvas><input type=file multiple><button id=preview>Preview track</button><button id=run>Export</button><button id=cancel>Cancel</button><a id=download hidden>Download</a>')
  page.add_script_tag(path=str(work/'bundle.js'))
  page.locator('input').set_input_files(list(map(str,files)))
  preview=page.evaluate("""async(stretchedExport)=>{
   const m=MeganTrackQA,assets=new Map(),v=document.querySelector('video'),canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false});
   for(const file of document.querySelector('input').files){
    const asset=file.type.startsWith('video')?await m.inspectMedia(file,[...assets.values()].map(a=>a.meta)):await m.inspectTrackMedia(file,[...assets.values()].map(a=>a.meta));
    assets.set(asset.meta.id,asset);
   }
   const [video,green,blue,a,b,mp3,ogg]=[...assets.values()],meta=[...assets.values()].map(a=>a.meta);
   v.src=video.url;await new Promise((resolve,reject)=>{v.onloadeddata=resolve;v.onerror=reject;v.load()});
   // Await an actual presented decoded frame, not merely loadeddata metadata.
   const firstFrame=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Native video frame not presented')),3000);v.requestVideoFrameCallback(()=>{clearTimeout(timer);resolve()})});await v.play();await firstFrame;v.pause();
   let p=m.createProject('Track proof','1:1');
   p=m.appendClip(p,video.meta.id,meta);p=m.trimClip(p,p.clips[0].id,0,4000,meta);
   const visual=m.DEFAULT_CLIP_VISUAL;
   p=m.validateProject({...p,overlays:[
    {id:'green',assetId:green.meta.id,startMs:500,endMs:2600,visual:{...visual,scale:.5}},
    {id:'blue',assetId:blue.meta.id,startMs:1400,endMs:2200,visual:{...visual,scale:.25}}
   ],audioTracks:[
    {id:'tone-a',assetId:a.meta.id,startMs:600,inMs:500,outMs:2500,volume:.8,fadeInMs:400,fadeOutMs:400},
    {id:'tone-b',assetId:b.meta.id,startMs:1500,inMs:0,outMs:1700,volume:.5,fadeInMs:0,fadeOutMs:0}
   ],captions:[{id:'caption',text:'TOP',startMs:1400,endMs:2200,style:{...m.DEFAULT_CAPTION_STYLE,position:'center',background:'#ff00ff',backgroundOpacity:1}}]},meta);
   const images=await m.loadOverlayImages(p,assets);
   const pixel=(x,y)=>[...ctx.getImageData(x,y,1,1).data].slice(0,3);
   const red=q=>q[0]>220&&q[1]<35&&q[2]<35,greenP=q=>q[1]>220&&q[0]<35&&q[2]<35,blueP=q=>q[2]>220&&q[0]<35&&q[1]<35;
   const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
   const graph=(t)=>{m.drawManualFrame(ctx,v,p,t,images);return [pixel(180,180),pixel(180,145),pixel(110,160)]};
   const before=graph(499),begin=graph(500),overlap=graph(1550),endBlue=graph(2200),endGreen=graph(2600);
   assert(red(before[1])&&greenP(begin[1])&&blueP(overlap[1])&&greenP(overlap[2])&&greenP(endBlue[1])&&red(endGreen[1]),'Overlay ordering/boundaries '+JSON.stringify({before,begin,overlap,endBlue,endGreen}));
   m.drawManualFrame(ctx,v,p,1500,images);
   const data=ctx.getImageData(120,155,120,50).data;let magenta=0,white=0;
   for(let i=0;i<data.length;i+=4){if(data[i]>230&&data[i+1]<20&&data[i+2]>230)magenta++;if(data[i]>240&&data[i+1]>240&&data[i+2]>240)white++}
   assert(magenta>500&&white>30,'Caption must draw above overlapping images '+[magenta,white]);
   let missing=false;try{m.drawManualFrame(ctx,v,p,1500,new Map())}catch{missing=true}assert(missing,'Missing overlay silently skipped');
   m.disposeOverlayImages(images);assert([...images.values()].every(img=>img.width===0),'Image bitmap released');
   // Native offline PCM verification of the same scheduler used by preview and export.
   const audioContext=new AudioContext();const buffers=await m.loadTrackAudio(p,assets,audioContext);await audioContext.close();
   const offline=new OfflineAudioContext(1,4*48000,48000);
   const mix=m.scheduleTrackAudio(offline,offline.destination,p.audioTracks,buffers,0,4000,0);
   const rendered=await offline.startRendering(),samples=rendered.getChannelData(0);
   const amp=(freq,from,to)=>{let cos=0,sin=0,n=0;for(let i=Math.round(from*48000);i<Math.round(to*48000);i++){const angle=2*Math.PI*freq*i/48000;cos+=samples[i]*Math.cos(angle);sin+=samples[i]*Math.sin(angle);n++}return 2*Math.hypot(cos,sin)/n};
   const exact={silence:amp(730,.15,.45),fade:amp(730,.68,.75),full:amp(730,1.1,1.35),overlapA:amp(730,1.7,2),overlapB:amp(1130,1.7,2),tailA:amp(730,2.75,2.95),tailB:amp(1130,2.75,2.95),wrongTrim:amp(1900,.65,1),end:amp(1130,3.35,3.65)};
   assert(exact.silence<.001&&exact.fade>.005&&exact.fade<exact.full*.45&&exact.full>.07&&exact.overlapA>.07&&exact.overlapB>.045&&exact.tailA<.001&&exact.tailB>.045&&exact.wrongTrim<.001&&exact.end<.001,'Incorrect native scheduler PCM '+JSON.stringify(exact));
   mix.dispose();buffers.clear();
   // A real compressed preview can advertise nominal encoder padding beyond
   // its actual gapless AudioBuffer. Use each full observed container duration.
   const compressed=m.validateProject({...p,audioTracks:[mp3,ogg].map((asset,i)=>({id:'compressed-'+i,assetId:asset.meta.id,startMs:0,inMs:0,outMs:asset.meta.durationMs,volume:.5,fadeInMs:0,fadeOutMs:0}))},meta);
   const dc=new AudioContext(),compressedBuffers=await m.loadTrackAudio(compressed,assets,dc);await dc.close();
   const off=new OfflineAudioContext(1,4*48000,48000),compressedMix=m.scheduleTrackAudio(off,off.destination,compressed.audioTracks,compressedBuffers,0,4000,0);
   const cs=(await off.startRendering()).getChannelData(0);
   const ca=(freq,from,to)=>{let c=0,s=0,n=0;for(let i=Math.round(from*48000);i<Math.round(to*48000);i++){const angle=2*Math.PI*freq*i/48000;c+=cs[i]*Math.cos(angle);s+=cs[i]*Math.sin(angle);n++}return 2*Math.hypot(c,s)/n};
   const compressedPCM={mp3NominalMs:mp3.meta.durationMs,mp3DecodedMs:compressedBuffers.get(mp3.meta.id).duration*1000,oggNominalMs:ogg.meta.durationMs,oggDecodedMs:compressedBuffers.get(ogg.meta.id).duration*1000,mp3Signal:ca(710,.3,1.3),oggSignal:ca(1310,.3,1.3),after:ca(1310,2.1,2.5)};
   assert(compressedPCM.mp3Signal>.045&&compressedPCM.oggSignal>.045&&compressedPCM.after<.001,'Compressed full-duration trim failed '+JSON.stringify(compressedPCM));
   compressedMix.dispose();compressedBuffers.clear();
   const stretched=m.validateProject({...p,audioTracks:[
    {id:'slow-wav',assetId:a.meta.id,startMs:600,inMs:500,outMs:1500,outputDurationMs:2000,volume:1.6,fadeInMs:400,fadeOutMs:400},
    {id:'fast-mp3',assetId:mp3.meta.id,startMs:1500,inMs:0,outMs:2000,outputDurationMs:1000,volume:1.5,fadeInMs:0,fadeOutMs:0}
   ]},meta);
   const ac2=new AudioContext(),stretchedBuffers=await m.loadTrackAudio(stretched,assets,ac2);await ac2.close();
   const off2=new OfflineAudioContext(1,4*48000,48000),stretchMix=m.scheduleTrackAudio(off2,off2.destination,stretched.audioTracks,stretchedBuffers,0,4000,0);
   const ss=(await off2.startRendering()).getChannelData(0);
   const sa=(freq,from,to)=>{let c=0,s=0,n=0;for(let i=Math.round(from*48000);i<Math.round(to*48000);i++){const angle=2*Math.PI*freq*i/48000;c+=ss[i]*Math.cos(angle);s+=ss[i]*Math.sin(angle);n++}return 2*Math.hypot(c,s)/n};
   const stretchedPCM={before:sa(365,.15,.45),fade:sa(365,.68,.75),slowBoosted:sa(365,1.1,1.35),slowOverlap:sa(365,1.8,2),fastBoosted:sa(1420,1.8,2),wrongRate:sa(730,1.1,1.35),fastAfter:sa(1420,2.55,2.7),slowAfter:sa(365,2.75,2.95),trimExcluded:sa(950,.7,.9)};
   assert(stretchedPCM.before<.001&&stretchedPCM.fade>.02&&stretchedPCM.fade<stretchedPCM.slowBoosted*.45&&stretchedPCM.slowBoosted>.17&&stretchedPCM.slowOverlap>.17&&stretchedPCM.fastBoosted>.15&&stretchedPCM.wrongRate<.002&&stretchedPCM.fastAfter<.001&&stretchedPCM.slowAfter<.001&&stretchedPCM.trimExcluded<.002,'Stretched native PCM mismatch '+JSON.stringify(stretchedPCM));
   stretchMix.dispose();stretchedBuffers.clear();
   window.local={assets,p:stretchedExport?stretched:p};
   return {before,begin,overlap,endBlue,endGreen,magenta,white,nativeOfflinePCM:exact,compressedPCM,stretchedPCM};
  }""",STRETCHED_EXPORT)
  print('Native preview and PCM checks:',json.dumps(preview),flush=True)
  page.evaluate("""()=>{
   const Native=AudioContext,logs=[];window.previewLogs=logs;
   // Native context and sources are retained; count actual start/stop/close
   // calls to prove preview lifecycle without fabricating speaker results.
   window.AudioContext=class extends Native{
    createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...args)=>{logs.push(['start',...args]);return start(...args)};s.stop=(...args)=>{logs.push(['stop']);return stop(...args)};return s}
    close(){logs.push(['close']);return super.close()}
   };
   document.querySelector('#preview').onclick=async()=>{
    try{
     const m=MeganTrackQA,{p,assets}=window.local,ctrl=new AbortController();
     const session=await m.createManualTrackPreview(p,assets,ctrl.signal);
     if(!session)throw Error('Audio preview session absent');
     session.sync(800,1400);await new Promise(r=>setTimeout(r,80));session.pause();
     session.sync(1800,2200);await new Promise(r=>setTimeout(r,60));session.dispose();
     window.previewDone=true;
    }catch(e){window.previewError=String(e)}finally{window.AudioContext=Native}
   };
   let ctrl=null;
   document.querySelector('#run').onclick=async()=>{
    const {p,assets}=window.local;ctrl=new AbortController();window.runStatus='running';window.exportError=null;
    try{
     const result=await MeganTrackQA.exportManualVideo(p,assets,{height:360,signal:ctrl.signal});
     window.result={duration:result.durationMs,bytes:result.blob.size,mime:result.mime,extension:result.extension,playback:result.playback};
     const link=document.querySelector('#download');link.hidden=false;link.href=URL.createObjectURL(result.blob);link.download='tracks.'+result.extension;window.runStatus='complete';
    }catch(e){window.exportError=String(e);window.runStatus=ctrl.signal.aborted?'cancelled':'error'}
   };
   document.querySelector('#cancel').onclick=()=>ctrl?.abort();
  }""")
  page.locator('#preview').click();page.wait_for_function('window.previewDone||window.previewError',timeout=30000)
  assert page.evaluate('window.previewDone===true'),page.evaluate('window.previewError')
  logs=page.evaluate('window.previewLogs')
  assert sum(x[0]=='start' for x in logs)==3 and sum(x[0]=='stop' for x in logs)==3 and sum(x[0]=='close' for x in logs)==1,logs
  if STRETCHED_EXPORT:
   starts=[x for x in logs if x[0]=='start'];assert abs(starts[0][2]-.6)<1e-6 and abs(starts[0][3]-.3)<1e-6 and abs(starts[1][2]-1.1)<1e-6 and abs(starts[2][2]-.6)<1e-6,starts
  page.locator('#run').click();page.wait_for_function("window.runStatus==='running'");page.wait_for_timeout(250);page.locator('#cancel').click()
  page.wait_for_function("window.runStatus!=='running'",timeout=30000);assert page.evaluate('window.runStatus')=='cancelled',page.evaluate('window.exportError')
  page.locator('#run').click();page.wait_for_function("window.runStatus!=='running'",timeout=55000)
  result=page.evaluate('window.result||null');assert result,page.evaluate('window.exportError')
  with page.expect_download() as download:page.locator('#download').click()
  output=work/download.value.suggested_filename;download.value.save_as(output)
  assert output.stat().st_size==result['bytes'];assert remote==[],remote
  browser.close()
 assert hashes=={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in files},'Source bytes changed'
 info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(output)]))
 video=next(s for s in info['streams'] if s['codec_type']=='video');audioStream=next(s for s in info['streams'] if s['codec_type']=='audio')
 assert (video['width'],video['height'])==(360,360),video
 assert abs(result['duration']-4000)<220,result
 # Actual independently decoded native RGB samples of layer transitions.
 def rgb(seconds,x,y):
  frame=subprocess.check_output(['ffmpeg','-v','error','-ss',str(seconds),'-i',str(output),'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-threads','1','-'])
  pos=(y*360+x)*3;return list(frame[pos:pos+3])
 colors=[rgb(t,180,145) for t in (.2,.85,1.8,2.4,3.1)]
 assert all(c and c[channel]>190 and max(c[i] for i in range(3) if i!=channel)<55 for c,channel in zip(colors,(0,1,2,1,0))),colors
 pcm=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(output),'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-']),dtype='<i2').astype(np.float64)/32768
 def amp(freq,start,end):
  i=np.arange(round(start*48000),round(end*48000));s=pcm[i];angle=2*np.pi*freq*i/48000
  return float(2*np.hypot(np.dot(s,np.cos(angle)),np.dot(s,np.sin(angle)))/len(s))
 if STRETCHED_EXPORT:
  measured={'base_before':amp(310,.2,.45),'base_after':amp(310,3.4,3.8),'a_before':amp(365,.2,.45),
   'a_fade':amp(365,.69,.76),'a_full':amp(365,1.15,1.35),'a_overlap':amp(365,1.8,2),'b_overlap':amp(1420,1.8,2),
   'a_after':amp(365,2.76,2.96),'b_after':amp(1420,2.7,2.9),'trim_excluded':amp(950,.7,.95),'wrong_rate':amp(730,1.15,1.35)}
  assert measured['base_before']>.035 and measured['base_after']>.035 and measured['a_before']<.012 and measured['a_full']>.12 and measured['a_overlap']>.12 and measured['b_overlap']>.11 and measured['a_after']<.012 and measured['b_after']<.012 and measured['trim_excluded']<.015 and measured['wrong_rate']<.015,measured
  assert measured['a_fade']<measured['a_full']*.7,measured
 else:
  measured={
   'base_before':amp(310,.2,.45),'base_after':amp(310,3.4,3.8),'a_before':amp(730,.2,.45),
   'a_fade':amp(730,.69,.76),'a_full':amp(730,1.15,1.35),'a_overlap':amp(730,1.8,2),
   'b_overlap':amp(1130,1.8,2),'a_after':amp(730,2.76,2.96),'b_after_a':amp(1130,2.76,2.96),
   'b_after':amp(1130,3.4,3.7),'trim_excluded':amp(1900,.7,.95)}
  assert measured['base_before']>.035 and measured['base_after']>.035 and measured['a_before']<.012 and measured['a_full']>.06 and measured['a_overlap']>.06 and measured['b_overlap']>.035 and measured['a_after']<.012 and measured['b_after_a']>.035 and measured['b_after']<.012 and measured['trim_excluded']<.015,measured
  assert measured['a_fade']<measured['a_full']*.7,measured
 evidence={'preview':preview,'previewLifecycle':logs,'export':result,'decodedRGB':colors,'decodedPCM':measured,'sourceHashes':hashes,'zeroExternalRequests':True,'cancelledBeforeRetry':True,'audioCodec':audioStream['codec_name'],'videoCodec':video['codec_name']}
 print(json.dumps(evidence,indent=2))
 if os.getenv('MEGAN_TRACK_PROOF_DIR'):
  p=Path(os.environ['MEGAN_TRACK_PROOF_DIR']);p.mkdir(parents=True,exist_ok=True)
  (p/'track-render-proof.json').write_text(json.dumps(evidence,indent=2)+'\n')
  (p/output.name).write_bytes(output.read_bytes())
