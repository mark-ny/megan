"""Real native video frame sampling + actual Blood Wasm. Synthetic, silent fixtures."""
import os,pathlib,subprocess,tempfile,json,hashlib,base64,shutil
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 d=pathlib.Path(tmp);entry=d/'entry.ts';entry.write_text(f'export * from {str(ROOT/"src/lib/reference-template/sample.ts")!r};')
 bundle=d/'fixture.js'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(entry),'--bundle','--platform=browser','--format=iife','--global-name=Reference','--outfile='+str(bundle)],check=True,cwd=ROOT)
 def make_video(name,draw_frame,count=48):
  frames=d/name;frames.mkdir()
  for i in range(count):draw_frame(i).save(frames/f'{i:03d}.png')
  dst=d/(name+'.webm');subprocess.run(['ffmpeg','-v','error','-y','-framerate','24','-i',str(frames/'%03d.png'),'-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-pix_fmt','yuv420p',str(dst)],check=True)
  return dst
 def pattern(color='#a4a4a4'):
  im=Image.new('RGB',(320,180),color);draw=ImageDraw.Draw(im);draw.rectangle((20,20,110,80),fill='#696969');draw.rectangle((180,95,300,155),fill='#d6d6d6');return im
 def fade(i): return Image.blend(Image.new('RGB',(320,180),'black'),pattern(),min(1,i/12))
 def flash(i): return Image.new('RGB',(320,180),'white') if 3<=i<=5 else pattern()
 def zoom(i):
  im=Image.new('RGB',(320,180),'#909090');draw=ImageDraw.Draw(im);r=16+i*.75;draw.rectangle((160-r,90-r*.7,160+r,90+r*.7),outline='#f0f0f0',width=5);draw.line((160-r,90,160+r,90),fill='#202020',width=4);return im
 def wipe(i):
  # two high-contrast patterns, left half changes then right half
  before=Image.new('RGB',(320,180),'#e6e6e6');after=Image.new('RGB',(320,180),'#141414')
  draw=ImageDraw.Draw(before);draw.rectangle((16,60,50,100),fill='#141414')
  draw=ImageDraw.Draw(after);draw.rectangle((265,60,300,100),fill='#e6e6e6')
  if i<24:return before
  if i>=30:return after
  before.paste(after.crop((0,0,160,180)),(0,0));return before
 assets={name:make_video(name,fn) for name,fn in [('fade',fade),('flash',flash),('zoom',zoom),('wipe',wipe)]}
 hashes={k:hashlib.sha256(v.read_bytes()).hexdigest() for k,v in assets.items()}
 wasm=ROOT/'public/reference-template-blood-v0.0.30.wasm';transition=ROOT/'public/transition-blood-v0.0.30.wasm'
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page();outside=[];calls=[]
 base='http://localhost:41239'
 def route(r):
  calls.append((r.request.method,r.request.url))
  if r.request.url==base+'/':r.fulfill(body='<!doctype html><html><body>Blood fixture</body></html>',content_type='text/html')
  elif r.request.url==base+'/'+wasm.name:r.fulfill(path=str(wasm),content_type='application/wasm')
  elif r.request.url==base+'/'+transition.name:r.fulfill(path=str(transition),content_type='application/wasm')
  else:outside.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto(base);page.add_script_tag(path=str(bundle))
 result=page.evaluate('''async clips=>{
  const out={};
  for(const [name,encoded] of Object.entries(clips)){
   const file=new File([Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))],name+'.webm',{type:'video/webm'});
   const template=await Reference.extractReferenceTemplate(file);
   out[name]=template.shots;
  }
  return out;
 }''',{name:base64.b64encode(v.read_bytes()).decode() for name,v in assets.items()})
 print(json.dumps(result,indent=2))
 assert not outside and all(m=='GET' for m,_ in calls)
 assert {k:hashlib.sha256(v.read_bytes()).hexdigest() for k,v in assets.items()}==hashes
 # Assumptions about apparent effects are tested against unambiguous fixtures.
 assert any(s.get('style',{}).get('transitionIn')=='fade-black' for s in result['fade']),result['fade']
 assert any(s.get('style',{}).get('transitionIn')=='flash-white' for s in result['flash']),result['flash']
 assert any(s.get('style',{}).get('motion')=='zoom-in' for s in result['zoom']),result['zoom']
 assert any(s.get('style',{}).get('transitionIn')=='wipe-right' for s in result['wipe']),result['wipe']
 browser.close()
