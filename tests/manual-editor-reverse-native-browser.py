"""Actual local reverse source + deterministic composed exports. Synthetic color and calibration tones only."""
import os, tempfile, subprocess, json, threading, hashlib
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
import numpy as np
ROOT=Path(__file__).resolve().parents[1];DEST=Path(os.environ.get('MEGAN_REVERSE_PROOF_DIR',ROOT/'reverse-native-proof'));DEST.mkdir(parents=True,exist_ok=True)
def run(*args):subprocess.run(args,check=True,stdout=subprocess.DEVNULL)
def content(f):return {'name':f.name,'mime':'video/webm' if f.suffix=='.webm' else 'audio/wav','data':list(f.read_bytes())}
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
with tempfile.TemporaryDirectory(prefix='megan-reverse-native-') as tmp,sync_playwright() as w:
 t=Path(tmp);source=t/'source.webm';sfx=t/'sfx.wav'
 # Every source frame includes a moving white marker with unique position.
 # Reversal must reverse frame-level motion, not merely reverse scene order.
 synthetic=np.empty((144,180,320,3),dtype=np.uint8)
 for i in range(144):
  synthetic[i,:,:,:]=[(255,0,0),(0,160,0),(0,0,255)][i//48]
  x=10+2*i;synthetic[i,8:22,x:x+12,:]=255
 subprocess.run(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-video_size','320x180','-framerate','24','-i','-','-f','lavfi','-i','sine=frequency=420:sample_rate=48000:duration=6','-map','0:v','-map','1:a','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-c:a','libopus','-shortest',str(source)],input=synthetic.tobytes(),check=True);run('ffmpeg','-v','error','-y','-f','lavfi','-i','sine=frequency=730:sample_rate=48000:duration=1','-c:a','pcm_s16le',str(sfx))
 digest=hashlib.sha256(source.read_bytes()).hexdigest();run(str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'tests/manual-editor-reverse-native-fixture.ts'),'--bundle','--format=iife','--platform=browser','--outfile='+str(t/'bundle.js'));(t/'index.html').write_text('<html><body><script src="bundle.js"></script></body></html>')
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=tmp));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_port}';outside=[];proof={}
 try:
  browser=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);page=browser.new_page();page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') or route.request.url.startswith('blob:') else (outside.append(route.request.url),route.abort()));page.goto(base+'/index.html');page.wait_for_function('typeof window.reverseProof==="function"')
  result=page.evaluate('raw=>window.reverseProof(raw)',[content(source),content(sfx)]);browser.close()
 finally:server.shutdown()
 assert not outside,outside;assert hashlib.sha256(source.read_bytes()).hexdigest()==digest;assert result['cancelled'] and result['rejectedUnmuted'];assert result['project']['clips'][0]['inMs']==0 and result['project']['clips'][0]['outMs']==4000
 for kind,speed,data in [('derivative',1,result['derivative']),('normal',1,result['normal']['data']),('fast',1.5,result['fast']['data']),('cropped',1,result['cropped']['data'])]:
  out=DEST/(kind+'.webm');out.write_bytes(bytes(data));target=4/speed
  info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-show_streams','-show_packets','-of','json',str(out)]));duration=float(info['format']['duration']);assert abs(duration-target)<.002,(kind,duration,target)
  video=info['streams'][0];width,height=video['width'],video['height'];vp=[float(p['pts_time']) for p in info['packets'] if p['stream_index']==0];assert len(vp)==round(target*24),(kind,len(vp),target);assert max(abs(t-i/24) for i,t in enumerate(vp))<.0011
  raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:v:0','-pix_fmt','rgb24','-f','rawvideo','-threads','1','-']);frames=np.frombuffer(raw,dtype=np.uint8).reshape((-1,height,width,3));assert len(frames)==len(vp)
  # Reverse 1–5s original source: blue first, green middle, red last.
  for i,frame in enumerate(frames):
   at=i/24*speed;expected=2 if at<1-1e-8 else 1 if at<3-1e-8 else 0;rgb=frame[height//2,width//2];assert rgb[expected]>100 and max(rgb[j] for j in range(3) if j!=expected)<50,(kind,i,at,rgb.tolist(),expected)
  markerPositions=[]
  if kind=='cropped':
   # Top source crop removes the marker, and contain has a true black top
   # letterbox while center pixels still show the reversed source sequence.
   assert all(np.max(frame[:max(1,height//30),:,:])<20 for frame in frames)
   assert all(np.count_nonzero(np.all(frame[:int(height*.20),:,:]>195,axis=2))==0 for frame in frames)
  else:
   for i,frame in enumerate(frames):
    region=frame[:int(height*.20),:,:];ys,xs=np.where(np.all(region>195,axis=2))
    assert len(xs)>30,(kind,i,'missing source motion marker')
    center=float(np.median(xs))*320/width;expectedCenter=15.5+2*(119-int(i*speed+1e-8))
    assert abs(center-expectedCenter)<6,(kind,i,center,expectedCenter)
    markerPositions.append(center)
   assert all(a>b for a,b in zip(markerPositions,markerPositions[1:])),(kind,'non-reversed marker motion')
   assert markerPositions[0]-markerPositions[-1]>175,(kind,'insufficient reversed motion span')
  pcm=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-']),dtype='<i2').astype(float);assert abs(len(pcm)-round(target*48000))<=1
  def tone(freq,a,b):
   i=np.arange(round(a*48000),round(b*48000));s=pcm[i];angle=2*np.pi*freq*i/48000;return float(2*np.hypot(np.dot(s,np.sin(angle)),np.dot(s,np.cos(angle)))/len(s))
  if kind=='derivative':assert np.max(np.abs(pcm))==0;sound={'maxSilent':0}
  else:
   sound={'original420':tone(420,1.3,1.7),'independent730':tone(730,1.3,1.7),'beforeRms':float(np.sqrt(np.mean(pcm[24000:38400]**2)))}
   assert sound['original420']<30 and sound['independent730']>300 and sound['beforeRms']<30,sound
  proof[kind]={'duration':duration,'frames':len(frames),'sampleCount':len(pcm),'sound':sound,'RGBAllReversed':True,'allMotionMarkersReversed':kind!='cropped','cropRemovedMarkerAndLetterboxed':kind=='cropped','markerFirstLast':[markerPositions[0],markerPositions[-1]] if markerPositions else None,'sha256':hashlib.sha256(out.read_bytes()).hexdigest()};print(kind,json.dumps(proof[kind]),flush=True)
 proof.update(sourceUnchanged=True,externalRequests=[],rejectedUnmuted=True,cancelled=True);(DEST/'proof.json').write_text(json.dumps(proof,indent=2)+'\n')
