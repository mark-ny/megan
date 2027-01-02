"""Native local photo -> seekable VP8 WebM -> mixed template -> real export.
Synthetic fixture only; no external network, generated user-content, or provider."""
import base64,hashlib,json,os,pathlib,subprocess,tempfile
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
def run(*a):return subprocess.check_output(a,stderr=subprocess.DEVNULL)
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 d=pathlib.Path(td);bundle=d/'stills.js';video=d/'replacement.webm'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'tests/reference-template-stills-fixture.ts'),'--bundle','--platform=browser','--format=iife','--global-name=StillTest',f'--outfile={bundle}'],check=True,cwd=ROOT)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x240:r=24:d=2','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(video)],check=True)
 vh=hashlib.sha256(video.read_bytes()).hexdigest()
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page(viewport={'width':1024,'height':800})
 unexpected=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route(r):
  if r.request.url=='http://127.0.0.1:41311/':r.fulfill(body='<!doctype html><meta charset=utf-8><title>Local photo clip fixture</title><body></body>',content_type='text/html')
  elif r.request.url.startswith(('blob:','data:')):r.continue_()
  else:unexpected.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto('http://127.0.0.1:41311/');page.add_script_tag(path=str(bundle))
 result=page.evaluate('''async input=>{
 const api=window.StillTest,count={},saved=[];
 const eq=(condition,label)=>{if(!condition)throw Error(label);count[label]=true};
 const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
 const b64=async blob=>{const b=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)};
 const makePhoto=async(type,w=1200,h=800)=>{
  const c=document.createElement('canvas');c.width=w;c.height=h;const cx=c.getContext('2d');
  cx.fillStyle='#e14632';cx.fillRect(0,0,w,h);cx.fillStyle='#31bd55';cx.fillRect(0,0,Math.floor(w/4),h);
  return new Promise(resolve=>c.toBlob(b=>{c.width=0;c.height=0;resolve(b)},type,.9));
 };
 async function picture(asset,t){
  const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';document.body.append(v);
  const wait=(evt,action)=>new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{cleanup();reject(Error('native '+evt+' timeout'));},7000);const cleanup=()=>{clearTimeout(timeout);v.removeEventListener(evt,ready);v.removeEventListener('error',bad)};const ready=()=>{cleanup();resolve()};const bad=()=>{cleanup();reject(Error('native video decoding error'))};v.addEventListener(evt,ready);v.addEventListener('error',bad);action()});
  try{
   await wait('loadeddata',()=>{v.src=asset.url;v.load()});
   if(t>0)await wait('seeked',()=>v.currentTime=t);
   const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d');ctx.drawImage(v,0,0);const mid=Array.from(ctx.getImageData(c.width/2|0,c.height/2|0,1,1).data),left=Array.from(ctx.getImageData(c.width/8|0,c.height/2|0,1,1).data);
   return {mid,left,w:c.width,h:c.height,duration:v.duration,time:v.currentTime};
  }finally{v.pause();v.removeAttribute('src');v.load();v.remove()}
 }
 async function rejects(f,pattern,label){try{await f();throw Error('Unexpected success')}catch(e){eq(pattern.test(String(e)),label+': '+e)}}
 const original=await makePhoto('image/png'),origHash=await hash(original);
 const photo=await api.inspectTrackMedia(original,[],{name:'Fixture photo.png'});
 photo.meta={...photo.meta,attribution:{title:'Fixture photo',creator:'Synthetic test',source:'Local import',license:'user-provided',licenseVersion:'',credit:'Original synthetic color board; local test.',previewOnly:false}};
 const raw=Uint8Array.from(atob(input),c=>c.charCodeAt(0));
 const moving=await api.inspectMedia(new Blob([raw],{type:'video/webm'}),[photo.meta],{name:'Original blue.webm'});
 const before=performance.now(),progress=[];
 const still=await api.convertTemplateStill(photo,1253,'9:16',[photo.meta,moving.meta],{onProgress:p=>progress.push(p)});
 eq(still.meta.durationMs>=1253&&still.meta.durationMs<=1255,'native verified duration');
 eq(still.meta.width===720&&still.meta.height===480,'bounded native photo aspect');
 eq(progress[0]>0&&progress.at(-1)===1,'conversion progress completes');
 const first=await picture(still,0),middle=await picture(still,.61),end=await picture(still,1.24);
 const red=p=>p.mid[0]>185&&p.mid[1]<110&&p.mid[2]<100&&p.left[1]>125&&p.left[0]<110;
 eq(red(first)&&red(middle)&&red(end),'native seek and pixel identity');
 eq(end.time>=1.2,'native seek near end');
 const short=await api.convertTemplateStill(photo,100,'1:1',[photo.meta,moving.meta]);eq(short.meta.durationMs>=100&&short.meta.durationMs<=102,'100 ms minimum native clip');const shortData=await b64(short.blob);
 const longStarted=performance.now(),long=await api.convertTemplateStill(photo,60000,'16:9',[photo.meta,moving.meta]);
 const longElapsed=performance.now()-longStarted;eq(long.meta.durationMs>=60000&&long.meta.durationMs<=60002&&longElapsed<20000,'60 second source without realtime waiting');
 const last=await picture(long,59.9);eq(red(last)&&last.time>=59.8,'60s native seek near end');
 eq(long.blob.size<=25*1024*1024,'bounded 25MiB derived bytes');const longData=await b64(long.blob);api.disposeMedia(long);api.disposeMedia(short);
 // Force the no-WebCodecs native canvas WebP path; still must be dense.
 const originalEncoder=window.VideoEncoder;let fallback;try{Object.defineProperty(window,'VideoEncoder',{value:undefined,writable:true,configurable:true});fallback=await api.convertTemplateStill(photo,1253,'9:16',[photo.meta,moving.meta]);eq(red(await picture(fallback,1.24)),'forced WebP fallback near-end native decode');}finally{Object.defineProperty(window,'VideoEncoder',{value:originalEncoder,writable:true,configurable:true})}
 const fallbackData=await b64(fallback.blob);api.disposeMedia(fallback);
 for(const type of ['image/jpeg','image/webp']){
  const raw=await makePhoto(type,333,555);const asset=await api.inspectTrackMedia(raw,[],{name:type==='image/jpeg'?'Portrait.jpg':'Portrait.webp'});
  const converted=await api.convertTemplateStill(asset,200,'9:16',[asset.meta]);
  eq(converted.meta.height===556&&converted.meta.width===334&&red(await picture(converted,.1)),'portrait '+type+' real native decode');
  api.disposeMedia(converted);api.disposeMedia(asset)
 }
 const controller=new AbortController();controller.abort();await rejects(()=>api.convertTemplateStill(photo,100,'9:16',[photo.meta],{signal:controller.signal}),/cancelled/,'pre-abort');
 const midway=new AbortController();await rejects(()=>api.convertTemplateStill(photo,100,'9:16',[photo.meta],{signal:midway.signal,onProgress:p=>{if(p>=.25)midway.abort()}}),/cancelled/,'mid-conversion abort');
 await rejects(()=>api.convertTemplateStill(photo,60001,'9:16',[photo.meta]),/0.1–60/,'duration cap');
 await rejects(()=>api.convertTemplateStill(photo,100,'9:16',[moving.meta]),/original photo/,'source must be retained');
 const full=[photo.meta,...Array.from({length:7},(_,i)=>({...moving.meta,id:'full'+i}))];await rejects(()=>api.convertTemplateStill(photo,100,'9:16',full),/eight local media/,'slot budget');
 await rejects(()=>api.convertTemplateStill(moving,100,'9:16',[moving.meta]),/image/,'reject video as photo');
 eq(await hash(photo.blob)===origHash,'original source bytes unchanged');
 const template={schema:'megan-reference-template-v1',engine:'blood-0.0.30',title:'Mixed photos and video',aspect:'9:16',observed:{durationMs:2600,width:360,height:640,samplePeriodMs:125,sampleCount:20},shots:[
  {id:'shot-01',referenceStartMs:0,referenceEndMs:800,durationMs:800,boundaryStrength:null,motionChange:0},
  {id:'shot-02',referenceStartMs:800,referenceEndMs:1800,durationMs:1000,boundaryStrength:800,motionChange:100},
  {id:'shot-03',referenceStartMs:1800,referenceEndMs:2600,durationMs:800,boundaryStrength:900,motionChange:0}]};
 const assets=[photo,moving,still];const bindings=[{slotId:'shot-01',assetId:still.meta.id,inMs:0,speed:1},{slotId:'shot-02',assetId:moving.meta.id,inMs:100,speed:1},{slotId:'shot-03',assetId:still.meta.id,inMs:0,speed:1}];
 const project=api.applyReferenceTemplate(template,assets.map(a=>a.meta),bindings);
 eq(api.projectDuration(project)===2600&&project.clips[0].assetId===project.clips[2].assetId,'mixed template exact 2600ms reuses one photo clip');
 const exportStart=performance.now();const finished=await api.exportManualVideo(project,new Map(assets.map(a=>[a.meta.id,a])),{height:360});
 eq(finished.blob.size>0&&finished.durationMs>=2600-100,'actual mixed template export');
 const stillData=await b64(still.blob),exportData=await b64(finished.blob),stillHash=await hash(still.blob);
 for(const a of assets)api.disposeMedia(a);
 return {validations:count,sourceMeta:still.meta,sourceDuration:first.duration,sourceSize:still.blob.size,stillData,shortData,longData,fallbackData,exportData,stillHash,exportDuration:finished.durationMs,exportPlayback:finished.playback.status,exportElapsed:Math.round(performance.now()-exportStart),longElapsed:Math.round(longElapsed),elapsed:Math.round(performance.now()-before),originalHash:origHash};
 }''',base64.b64encode(video.read_bytes()).decode())
 still=d/'still.webm';still.write_bytes(base64.b64decode(result.pop('stillData')));mixed=d/'mixed';mixed.write_bytes(base64.b64decode(result.pop('exportData')))
 short=d/'short.webm';short.write_bytes(base64.b64decode(result.pop('shortData')));long=d/'long.webm';long.write_bytes(base64.b64decode(result.pop('longData')));fallback=d/'fallback.webm';fallback.write_bytes(base64.b64decode(result.pop('fallbackData')))
 assert hashlib.sha256(still.read_bytes()).hexdigest()==result['stillHash']
 assert hashlib.sha256(video.read_bytes()).hexdigest()==vh
 probe=json.loads(run('ffprobe','-v','error','-show_streams','-show_format','-of','json',str(still)))
 assert len(probe['streams'])==1 and probe['streams'][0]['codec_name']=='vp8'
 assert abs(float(probe['format']['duration'])-1.254)<.002,probe['format']
 assert 'Original synthetic color board' in str(probe['format'].get('tags',{})),probe['format']
 def rgb(f,t):
  return run('ffmpeg','-v','error','-ss',str(t),'-i',str(f),'-frames:v','1','-vf','crop=2:2:(iw-2)/2:(ih-2)/2','-f','rawvideo','-pix_fmt','rgb24','-')
 a,b,c=rgb(still,.1),rgb(still,.65),rgb(still,1.1)
 assert all(x[0]>185 and x[1]<110 and x[2]<100 for x in (a,b,c)) and max(abs(int(x)-int(y)) for other in (b,c) for x,y in zip(a,other))<=8,(a,b,c)
 def dense(f,duration,expected_fps=None):
  rows=json.loads(run('ffprobe','-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=key_frame,best_effort_timestamp_time','-of','json',str(f)))['frames'];pts=[float(x['best_effort_timestamp_time']) for x in rows];keys=sum(x['key_frame'] for x in rows)
  assert pts[0]==0 and all(0<y-x<=.086 for x,y in zip(pts,pts[1:])) and duration-pts[-1]<=.086,(f.name,len(rows),pts[-1],duration)
  if expected_fps==24:assert max(y-x for x,y in zip(pts,pts[1:]))<=.043,(f.name,pts[:10])
  return {'frames':len(rows),'keyframes':keys,'last_frame_s':pts[-1],'max_gap_ms':round(1000*max(y-x for x,y in zip(pts,pts[1:])),4)}
 result['dense_source']=dense(still,1.254,24);result['dense_minimum']=dense(short,.101,24);result['dense_maximum']=dense(long,60.001,24);result['dense_forced_fallback']=dense(fallback,1.254)
 assert result['dense_source']['keyframes']<result['dense_source']['frames'],'actual native WebCodecs delta frames expected'
 assert result['dense_forced_fallback']['keyframes']==result['dense_forced_fallback']['frames'],'forced WebP fallback should be all real keyframes'
 result['ffmpeg_static_color_range']=[list(x[:3]) for x in (a,b,c)]
 e1,e2,e3=rgb(mixed,.3),rgb(mixed,1.2),rgb(mixed,2.3)
 assert e1[0]>170 and e1[2]<100 and e2[2]>160 and e2[0]<80 and e3[0]>170 and e3[2]<100,(e1,e2,e3)
 result['ffprobe_vp8_silent']=True;result['ffprobe_exact_source_duration']=probe['format']['duration'];result['provenance_tags']=probe['format']['tags'];result['ffmpeg_native_still_pixels']=list(a[:3]);result['mixed_cut_pixels']=[list(x[:3]) for x in [e1,e2,e3]]
 assert not errors and not unexpected,(errors,unexpected)
 print(json.dumps(result),flush=True)
 browser.close()
