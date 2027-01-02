"""Independent, actual VP8 decode + local reference Blood matching across 7 effects.
Sources are original deterministic patterns, no external media, no network transfers."""
import os,pathlib,subprocess,tempfile,json,hashlib,base64
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
KINDS=['crossfade','dip-black','dip-white','wipe-left','wipe-right','push-left','push-right']
W,H=288,162
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 d=pathlib.Path(tmp);entry=d/'entry.ts';entry.write_text(f'export * from {str(ROOT/"src/lib/reference-template/sample.ts")!r};')
 bundle=d/'fixture.js'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(entry),'--bundle','--platform=browser','--format=iife','--global-name=Reference','--outfile='+str(bundle)],check=True,cwd=ROOT)
 a=Image.new('RGB',(W,H),(160,35,36));b=Image.new('RGB',(W,H),(20,150,220))
 da=ImageDraw.Draw(a);db=ImageDraw.Draw(b)
 da.rectangle((24,18,108,72),fill=(230,100,45));da.rectangle((144,96,239,143),fill=(70,20,40));da.rectangle((114,30,132,119),fill=(240,60,36))
 db.rectangle((66,18,168,84),fill=(20,225,100));db.rectangle((192,102,257,142),fill=(35,50,170));db.rectangle((12,60,39,132),fill=(0,75,120))
 black=Image.new('RGB',(W,H),'black');white=Image.new('RGB',(W,H),'white')
 def draw(kind,i):
  p=min(1,max(0,(i-18)/12));s=round(W*p)
  if kind=='hard':return a if i<24 else b
  if kind=='flash':return white if 23<=i<=25 else a
  if kind=='static':return a
  if kind=='pan':
   shift=round(i*1.5);f=Image.new('RGB',(W,H));f.paste(a,(-shift,0));f.paste(a,(W-shift,0));return f
  if kind=='crossfade':return Image.blend(a,b,p)
  if kind in ['dip-black','dip-white']:
   fill=black if kind=='dip-black' else white
   return Image.blend(a,fill,2*p) if p<.5 else Image.blend(fill,b,2*p-1)
  f=a.copy()
  if kind=='wipe-left':
   if s:f.paste(b.crop((0,0,s,H)),(0,0))
  elif kind=='wipe-right':
   if s:f.paste(b.crop((W-s,0,W,H)),(W-s,0))
  elif kind=='push-left':
   f.paste(a,(-s,0));f.paste(b,(W-s,0))
  elif kind=='push-right':
   f.paste(a,(s,0));f.paste(b,(s-W,0))
  return f
 assets={}
 for kind in KINDS+['hard','flash','static','pan']:
  dst=d/(kind+'.webm');raw=b''.join(draw(kind,i).tobytes() for i in range(48))
  subprocess.run(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','24','-i','-','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-pix_fmt','yuv420p',str(dst)],input=raw,check=True);assets[kind]=dst
 hashes={k:hashlib.sha256(v.read_bytes()).hexdigest() for k,v in assets.items()}
 wasm={p.name:p for p in [ROOT/'public/reference-template-blood-v0.0.30.wasm',ROOT/'public/transition-blood-v0.0.30.wasm']}
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page();outside=[];calls=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 base='http://localhost:41239'
 def route(r):
  calls.append((r.request.method,r.request.url))
  if r.request.url==base+'/':r.fulfill(body='<!doctype html><html><body>Blood sampling fixture</body></html>',content_type='text/html')
  elif r.request.url.startswith(base+'/') and r.request.url.rsplit('/',1)[-1] in wasm:r.fulfill(path=str(wasm[r.request.url.rsplit('/',1)[-1]]),content_type='application/wasm')
  else:outside.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto(base);page.add_script_tag(path=str(bundle))
 result=page.evaluate('''async clips=>{
  const out={};
  for(const [name,encoded] of Object.entries(clips)){
   const file=new File([Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))],name+'.webm',{type:'video/webm'});
   const t=await Reference.extractReferenceTemplate(file);
   out[name]=t.shots.flatMap(s=>s.boundarySuggestion?[s.boundarySuggestion]:[]);
  }
  return out;
 }''',{name:base64.b64encode(v.read_bytes()).decode() for name,v in assets.items()})
 print(json.dumps(result,indent=2),flush=True)
 for k in KINDS:
  assert len(result[k])==1 and result[k][0]['kind']==k and result[k][0]['startMs']==750 and result[k][0]['endMs']==1250 and not result[k][0]['selected'],(k,result[k])
 for k in ['hard','flash','static','pan']:assert result[k]==[],(k,result[k])
 assert not outside and not errors and all(m=='GET' for m,_ in calls),(outside,errors,calls)
 assert {k:hashlib.sha256(v.read_bytes()).hexdigest() for k,v in assets.items()}==hashes
 print(json.dumps({'matched':len(KINDS),'abstained':4,'localDecode':True,'noExternalRequests':True,'sourceHashesUnchanged':True,'wasmRequests':len(calls)-1}),flush=True)
 browser.close()
