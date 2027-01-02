"""Actual Chromium decode of an original synthetic video and tone bursts.
Bundles the production analysis module into an isolated localhost fixture;
does not contact any external provider, fetch remote assets, or store media.
Run from repository root: python tests/manual-editor-media-analysis-browser.py
"""
import contextlib, hashlib, http.server, json, os, pathlib, subprocess, tempfile, threading
from playwright.sync_api import sync_playwright

ROOT=pathlib.Path(__file__).resolve().parents[1]
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def command(*args): subprocess.run(list(args),check=True)

@contextlib.contextmanager
def serve(directory):
 class QuietHandler(http.server.SimpleHTTPRequestHandler):
  def __init__(self,*a,**kw):super().__init__(*a,directory=directory,**kw)
  def log_message(self,*_):pass
 server=http.server.ThreadingHTTPServer(('127.0.0.1',0),QuietHandler)
 thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
 try:yield f'http://127.0.0.1:{server.server_port}'
 finally:server.shutdown();server.server_close();thread.join()

with tempfile.TemporaryDirectory() as work:
 folder=pathlib.Path(work)
 source=folder/'fixture.webm'; silent=folder/'silent.webm'; mp4=folder/'fixture.mp4'
 command('ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc2=s=640x360:r=24:d=6','-f','lavfi','-i',
  r'aevalsrc=0.7*sin(2*PI*480*t)*(between(t\,1\,1.20)+between(t\,3\,3.18)+between(t\,4.8\,5.00)):s=48000:d=6',
  '-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-b:v','500k','-c:a','libopus','-shortest',str(source))
 command('ffmpeg','-v','error','-y','-i',str(source),'-c:v','copy','-an',str(silent))
 command('ffmpeg','-v','error','-y','-i',str(source),'-c:v','libx264','-preset','ultrafast','-threads','2','-pix_fmt','yuv420p','-c:a','aac',str(mp4))
 hashes={f.name:sha(f) for f in [source,silent,mp4]}
 entry=folder/'entry.ts'
 entry.write_text('export * from '+json.dumps(str(ROOT/'src/lib/manual-editor/media-analysis.ts'))+';\nexport * from '+json.dumps(str(ROOT/'src/lib/manual-editor/media.ts'))+';')
 command(str(ROOT/'node_modules/.bin/esbuild'),str(entry),'--bundle','--format=iife','--global-name=LocalAnalysis','--outfile='+str(folder/'app.js'))
 (folder/'index.html').write_text('<!doctype html><meta charset=utf-8><title>Local media analysis test</title><input type=file id=media><script src=app.js></script>')
 with serve(work) as url,sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
  page=browser.new_page();page.set_default_timeout(45000);outside=[];errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def intercept(route):
   if not route.request.url.startswith(url) and not route.request.url.startswith(('blob:','data:')):
    outside.append(route.request.url);route.abort()
   else:route.continue_()
  page.route('**/*',intercept);page.goto(url)
  page.locator('#media').set_input_files(str(source))
  result=page.evaluate("""async()=>{
    const m=LocalAnalysis, file=document.querySelector('#media').files[0], a=await m.inspectMedia(file,[]);
    let made=0,revoked=0,active=0,maxActive=0;
    const origCreate=URL.createObjectURL,origRevoke=URL.revokeObjectURL;
    URL.createObjectURL=function(blob){made++;active++;maxActive=Math.max(active,maxActive);return origCreate.call(this,blob)};
    URL.revokeObjectURL=function(id){revoked++;active--;return origRevoke.call(this,id)};
    try{
     // A deliberately foreign URL must never be used—the original Blob is the sole input.
     const asset={...a,url:'https://not-used.invalid/video'};
     const controller=new AbortController();
     const batch=m.extractThumbnails(asset,{count:4,startMs:600,endMs:5400});
     const queued=m.extractThumbnails(asset,{count:2,signal:controller.signal}).then(()=>false,e=>e.name==='AbortError');
     controller.abort();
     const wave=m.analyzeAudioWaveform(asset,{bins:240});
     const [thumbs,queuedAbort,audio]=await Promise.all([batch,queued,wave]);
     if(audio.status!=='ready')throw Error('Audio analysis unavailable: '+audio.reason);
     const imgs=[];
     for(const t of thumbs){
      const img=new Image();img.src=t.dataUrl;await img.decode();
      imgs.push({timeMs:t.timeMs,w:img.naturalWidth,h:img.naturalHeight,bytes:t.dataUrl.length});
     }
     const activeAbort=new AbortController();
     const aborted=m.extractThumbnails(asset,{count:12,signal:activeAbort.signal}).then(()=>false,e=>e.name==='AbortError');
     activeAbort.abort();const cancelled=await aborted;
     const range=m.extractThumbnails(asset,{count:1,startMs:100,endMs:900});
     const afterAbort=await range;
     const highs=[1,3,4.8].map(s=>Math.max(...audio.peaks.slice(Math.round(s/6*240)-2,Math.round((s+.2)/6*240)+2)));
     return {imgs,distinct:new Set(thumbs.map(x=>x.dataUrl)).size,queuedAbort,cancelled,afterAbort:afterAbort.length,
      duration:audio.durationMs,bins:audio.peaks.length,highs,quiet:Math.max(...audio.peaks.slice(20,30)),
      transients:audio.transientCandidatesMs,made,revoked,active,maxActive};
    }finally{URL.createObjectURL=origCreate;URL.revokeObjectURL=origRevoke;m.disposeMedia(a)}
  }""")
  assert len(result['imgs'])==4 and result['distinct']==4,result
  assert [i['timeMs'] for i in result['imgs']]==[1200,2400,3600,4800],result
  assert all(max(i['w'],i['h'])==160 and i['bytes']<40000 for i in result['imgs']),result
  assert result['queuedAbort'] and result['cancelled'] and result['afterAbort']==1,result
  assert result['bins']==240 and all(x>.3 for x in result['highs']) and result['quiet']<.025,result
  assert all(any(abs(t-target)<150 for t in result['transients']) for target in [1000,3000,4800]),result
  assert result['made']==result['revoked'] and result['active']==0 and result['maxActive']==1,result
  page.locator('#media').set_input_files(str(silent))
  silence=page.evaluate("""async()=>{
   const m=LocalAnalysis,a=await m.inspectMedia(document.querySelector('#media').files[0],[]);
   try{return await m.analyzeAudioWaveform(a)}finally{m.disposeMedia(a)}
  }""")
  assert silence['status']=='unavailable',silence
  mp4_result={'status':'unsupported in this browser'}
  if page.evaluate("""Boolean(document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E,mp4a.40.2"'))"""):
   page.locator('#media').set_input_files(str(mp4))
   mp4_result=page.evaluate("""async()=>{
    const m=LocalAnalysis,a=await m.inspectMedia(document.querySelector('#media').files[0],[]);
    try{const [t,w]=await Promise.all([m.extractThumbnails(a,{count:3}),m.analyzeAudioWaveform(a,{bins:240})]);
    return {thumbs:t.length,wave:w.status,distinct:new Set(t.map(x=>x.dataUrl)).size,transients:w.status==='ready'?w.transientCandidatesMs:[]}}
    finally{m.disposeMedia(a)}
   }""")
   assert mp4_result['thumbs']==3 and mp4_result['distinct']==3,mp4_result
   assert mp4_result['wave']=='ready',mp4_result
  # Actual MediaRecorder output may have initially indeterminate duration.
  # Import through the original media validation path, then re-extract.
  recorder_result=page.evaluate("""async()=>{
   const m=LocalAnalysis,canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
   const ctx=canvas.getContext('2d');document.body.append(canvas);
   const stream=canvas.captureStream(24),recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'}),parts=[];
   let f=0;const timer=setInterval(()=>{ctx.fillStyle=f++%2?'red':'blue';ctx.fillRect(0,0,320,180);ctx.fillStyle='white';ctx.fillRect(f*5%320,70,25,40)},40);
   try{
    const complete=new Promise((resolve,reject)=>{recorder.ondataavailable=e=>parts.push(e.data);recorder.onstop=resolve;recorder.onerror=reject});
    recorder.start();await new Promise(r=>setTimeout(r,1300));recorder.stop();await complete;
    const blob=new Blob(parts,{type:'video/webm'}),a=await m.inspectMedia(blob,[],{name:'recorder.webm'});
    try{const t=await m.extractThumbnails(a,{count:3});return {duration:a.meta.durationMs,thumbs:t.length,distinct:new Set(t.map(x=>x.dataUrl)).size};}
    finally{m.disposeMedia(a)}
   }finally{clearInterval(timer);stream.getTracks().forEach(t=>t.stop());canvas.remove()}
  }""")
  assert recorder_result['thumbs']==3 and recorder_result['distinct']>=2,recorder_result
  assert not outside and not errors,(outside,errors)
  browser.close()
  assert all(sha(f)==hashes[f.name] for f in [source,silent,mp4])
  print(json.dumps({'actual_browser_analysis':result,'silent_source':silence,'mp4':mp4_result,'recorder':recorder_result,'source_bytes_unchanged':True,'external_requests':outside}))
