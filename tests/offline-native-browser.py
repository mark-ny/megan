"""Native Chromium integration fixture: all test media is synthetic color and calibration tones (not music)."""
import os, subprocess, tempfile, json, threading, hashlib, math
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright
import numpy as np
ROOT=Path(__file__).resolve().parents[1]
DEST=Path(os.environ.get('MEGAN_OFFLINE_PROOF_DIR',ROOT/'native-proof'));DEST.mkdir(parents=True,exist_ok=True)
MODES=os.environ.get('MEGAN_OFFLINE_MODES','freeze,ramp,layered,freeze-start,freeze-end').split(',')
def run(*args):subprocess.run(args,check=True,stdout=subprocess.DEVNULL)
def media(file):return {'name':file.name,'mime':'video/webm' if file.suffix=='.webm' else 'audio/wav' if file.suffix=='.wav' else 'image/png','data':list(file.read_bytes())}
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
with tempfile.TemporaryDirectory(prefix='megan-timing-native-') as tmp:
 t=Path(tmp);source=t/'source.webm';v2=t/'v2.webm';image=t/'image.png';sfx=t/'sfx.wav';muted=t/'muted.wav'
 cmd=['ffmpeg','-hide_banner','-loglevel','error','-y']
 for color in ['red','green','blue']:cmd+=['-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d=2']
 cmd+=['-f','lavfi','-i','sine=frequency=420:sample_rate=48000:duration=6','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]','-map','[v]','-map','3:a','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-c:a','libopus','-shortest',str(source)];run(*cmd)
 run('ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=magenta:s=160x90:r=24:d=2','-f','lavfi','-i','sine=frequency=880:sample_rate=48000:duration=2','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-c:a','libopus','-shortest',str(v2))
 run('ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=cyan:s=64x64','-frames:v','1','-threads','1',str(image))
 for target,f in [(sfx,730),(muted,1130)]:run('ffmpeg','-v','error','-y','-f','lavfi','-i',f'sine=frequency={f}:sample_rate=48000:duration=2','-c:a','pcm_s16le',str(target))
 digest=hashlib.sha256(source.read_bytes()).hexdigest()
 run(str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'tests/offline-native-fixture.ts'),'--bundle','--format=iife','--platform=browser','--outfile='+str(t/'bundle.js'))
 (t/'index.html').write_text('<html><body><script src="bundle.js"></script></body></html>')
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=tmp));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_port}'
 proof={}
 try:
  with sync_playwright() as w:
   browser=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);outside=[]
   for kind in MODES:
    page=browser.new_page();page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') or route.request.url.startswith('blob:') else (outside.append(route.request.url),route.abort()))
    page.goto(base+'/index.html');page.wait_for_function('typeof window.runOffline==="function"');result=page.evaluate('([kind,raw])=>window.runOffline(kind,raw)',[kind,[media(f) for f in ([source,v2,image,sfx,muted] if kind in ['layered','keyed-layered'] else [source])]]);page.close()
    out=DEST/(kind+'.webm');out.write_bytes(bytes(result.pop('data')))
    probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-show_packets','-of','json',str(out)]))
    target=8.25 if kind=='ramp' else 7;assert abs(float(probe['format']['duration'])-target)<.002
    vp=[float(p['pts_time']) for p in probe['packets'] if p['stream_index']==0];assert len(vp)==int(target*24);assert max(abs(v-i/24) for i,v in enumerate(vp))<.0011
    pcm=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-']),dtype='<i2').astype(float)
    assert len(pcm)==round(target*48000),(kind,len(pcm),target)
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:v:0','-pix_fmt','rgb24','-f','rawvideo','-threads','1','-']);frames=np.frombuffer(raw,dtype=np.uint8).reshape((-1,360,360,3))
    assert len(frames)==len(vp)
    def tone(f,a,b):
     i=np.arange(round(a*48000),round(b*48000));p=pcm[i];angle=2*np.pi*f*i/48000;return float(2*np.hypot(np.dot(p,np.sin(angle)),np.dot(p,np.cos(angle)))/len(p))
    def rms(a,b):return float(np.sqrt(np.mean(pcm[round(a*48000):round(b*48000)]**2)))
    if kind not in ['layered','keyed-layered']:
     # Decode every authored RGB frame, not only metadata.
     for i,frame in enumerate(frames):
      at=i/24;rgb=frame[180,180];cursor=at;expected=0
      for c in result['project']['clips']:
       span=(c['outMs']-c['inMs'])/c['speed']/1000
       if cursor<span-1e-8:
        if c['volume']==0: sec=0 if kind=='freeze-start' else 5.99 if kind=='freeze-end' else 3
        else:sec=c['inMs']/1000+cursor*c['speed']
        expected=min(2,int((sec+.000001)//2));break
       cursor-=span
      assert rgb[expected]>100 and max(rgb[j] for j in range(3) if j!=expected)<50,(kind,i,rgb.tolist(),expected)
     if kind=='ramp':
      sound=[tone(210,.4,.9),tone(420,6.25,6.7),tone(840,7.7,8.1)];assert min(sound)>300,sound
     else:
      start=0 if kind=='freeze-start' else 6 if kind=='freeze-end' else 3;sound=[rms(start+.2,start+.8),tone(420,1.3,1.8)];assert sound[0]<50 and sound[1]>300,sound
    else:
     # V2 magenta at known transform, cyan image moves, native caption pixels,
     # independent audio fade and mute vs base silence.
     mag=frames[36,108,270];assert mag[0]>150 and mag[2]>150 and mag[1]<80,mag
     cyan1=frames[78,180,122];cyan2=frames[114,180,236];assert cyan1[1]>150 and cyan1[2]>150 and cyan2[1]>150 and cyan2[2]>150,(cyan1,cyan2)
     cyanmute=frames[132,180,236];assert max(cyanmute)-min(cyanmute)<20,cyanmute
     title=frames[85,230:350,80:280,:];assert np.count_nonzero(np.all(title>220,axis=2))>35
     sound=[tone(730,3.05,3.15),tone(730,3.5,3.9),tone(730,4.85,4.95),tone(1130,3.5,3.9),tone(880,1.2,1.7)]
     assert sound[1]>500 and sound[0]<sound[1]*.65 and sound[2]<sound[1]*.65 and max(sound[3:])<100,sound
    proof[kind]={k:v for k,v in result.items() if k!='project'}|{'decodedPCM':len(pcm),'decodedFrames':len(frames),'maxPtsError':max(abs(v-i/24) for i,v in enumerate(vp)),'calibration':sound,'sha256':hashlib.sha256(out.read_bytes()).hexdigest()}
    print(kind,json.dumps(proof[kind]),flush=True)
   browser.close();assert not outside,outside
 finally:server.shutdown()
 assert hashlib.sha256(source.read_bytes()).hexdigest()==digest
 proof['sourceUnchanged']=True;proof['externalRequests']=[];(DEST/'proof.json').write_text(json.dumps(proof,indent=2)+'\n')
