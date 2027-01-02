"""Real desktop/mobile manual editor muted reverse, native preview/export, persistence and cancellation."""
import os,tempfile,json,hashlib,subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
import numpy as np
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4198');DEST=Path(os.getenv('MEGAN_REVERSE_UI_PROOF_DIR','reverse-ui-proof'));DEST.mkdir(parents=True,exist_ok=True)
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
with tempfile.TemporaryDirectory(prefix='megan-reverse-ui-') as tmp,sync_playwright() as w:
 t=Path(tmp);source=t/'source.webm';cmd=['ffmpeg','-v','error','-y']
 for color in ['red','green','blue']:cmd+=['-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d=2']
 cmd+=['-f','lavfi','-i','sine=frequency=420:sample_rate=48000:duration=6','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]','-map','[v]','-map','3:a','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-c:a','libopus','-shortest',str(source)];subprocess.run(cmd,check=True)
 digest=hashlib.sha256(source.read_bytes()).hexdigest()
 browser=w.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);proof={};outside=[];errors=[]
 for width in [int(n) for n in os.getenv('MEGAN_QA_WIDTHS','1440,390').split(',')]:
  ctx=browser.new_context(viewport={'width':width,'height':940},accept_downloads=True,reduced_motion='reduce',is_mobile=width<500,has_touch=width<500,device_scale_factor=1);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def route(r):
   p=urlparse(r.request.url).path
   if not r.request.url.startswith(BASE+'/'):outside.append(r.request.url);return r.abort()
   if p=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False}})
   if p=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if p.startswith('/api/video/') or p.startswith('/api/chat'):outside.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if p.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',route)
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000);page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000);page.get_by_role('button',name='Manual edit',exact=True).click();g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  enter().get_by_role('button',name='New project',exact=True).click()
  editor=page.get_by_role('region',name='Manual video editor');name=editor.get_by_label('Project',exact=True);name.fill('Reverse proof '+str(width));name.press('Enter');ins=editor.get_by_role('region',name='Clip inspector');tl=editor.get_by_role('region',name='Sequence timeline');ex=editor.get_by_role('region',name='Local export');library=editor.get_by_label('Device project library',exact=True)
  editor.get_by_label('Select local videos').set_input_files(str(source));expect(tl.get_by_role('button',name='Select clip 1 source.webm')).to_be_visible(timeout=30000)
  def seek(ms):
   el=editor.get_by_label('Timeline playhead');el.evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",ms);expect(el).to_have_value(str(ms))
  def open_controls():
   d=ins.get_by_text('Advanced timing',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
  def project_json():
   d=editor.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as dl:editor.get_by_role('button',name='Download project JSON').click()
   f=t/'project.json';dl.value.save_as(f);return json.loads(f.read_text())
  def preview(ms,ch):
   seek(ms);page.wait_for_function("ch=>{const c=document.querySelector('canvas[aria-label=\\\"Composited timeline frame\\\"]');if(!c)return false;const p=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;return p[ch]>100&&[0,1,2].filter(i=>i!==ch).every(i=>p[i]<50)}",arg=ch,timeout=12000)
   return editor.get_by_label('Composited timeline frame').evaluate("c=>Array.from(c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data).slice(0,3)")
  ins.get_by_label('Trim start seconds').fill('1');ins.get_by_label('Trim end seconds').fill('5');ins.get_by_role('button',name='Apply trim').click();open_controls()
  reverse=ins.get_by_role('button',name='Reverse muted clip');expect(reverse).to_be_disabled();expect(ins.get_by_text('Mute source first to reverse without audio.')).to_be_visible();ins.get_by_role('button',name='Mute source',exact=True).click();expect(reverse).to_be_enabled();before=project_json()
  reverse.click();ins.get_by_role('button',name='Cancel reverse clip').click();expect(editor.get_by_text('Reverse cancelled. Your timeline is unchanged.')).to_be_visible(timeout=15000);assert project_json()==before
  reverse.click();expect(editor.get_by_text('Muted clip reversed.',exact=False)).to_be_visible(timeout=130000);after=project_json();assert after['localExportMode']=='offline-timing' and len(after['clips'])==1 and after['clips'][0]['assetId']!=before['clips'][0]['assetId'] and after['clips'][0]['inMs']==0 and after['clips'][0]['outMs']==4000 and after['clips'][0]['volume']==0
  px=[preview(400,2),preview(1800,1),preview(3600,0)]
  expect(ex.get_by_text('Deterministic local timing export',exact=True)).to_be_visible();ex.get_by_role('button',name='Export local video').click();link=ex.get_by_role('link',name='Download WEBM',exact=False);expect(link).to_be_visible(timeout=200000)
  with page.expect_download() as dl:link.click()
  out=DEST/('reverse-'+str(width)+'.webm');dl.value.save_as(out)
  info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-show_streams','-show_packets','-of','json',str(out)]));assert abs(float(info['format']['duration'])-4)<.002
  video=info['streams'][0];W,H=video['width'],video['height'];raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:v:0','-pix_fmt','rgb24','-f','rawvideo','-threads','1','-']);frames=np.frombuffer(raw,dtype=np.uint8).reshape((-1,H,W,3));assert len(frames)==96
  for i,f in enumerate(frames):
   ch=2 if i<24 else 1 if i<72 else 0;rgb=f[H//2,W//2];assert rgb[ch]>100 and max(rgb[j] for j in range(3) if j!=ch)<50,(width,i,rgb.tolist(),ch)
  pcm=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-']),dtype='<i2');assert len(pcm)==192000 and np.max(np.abs(pcm))==0
  expect(library.get_by_text('Draft autosaved on this device.')).to_be_visible(timeout=20000);library.get_by_role('button',name='Save project',exact=True).click();expect(library.get_by_text('Project saved in device library.')).to_be_visible(timeout=15000)
  editor.get_by_role('button',name='Undo',exact=True).click();assert project_json()==before;preview(400,0)
  enter().get_by_role('button',name='Open Reverse proof '+str(width),exact=True).click();expect(ex.get_by_text('Deterministic local timing export',exact=True)).to_be_visible(timeout=30000);assert project_json()==after;preview(400,2)
  proof[str(width)]={'muteGate':True,'cancelPreserved':True,'undoAndReload':True,'previewRGB':px,'allDecodedFramesReversed':True,'decodedFrames':len(frames),'PCMCount':len(pcm),'PCMSilent':True,'sha256':hashlib.sha256(out.read_bytes()).hexdigest()};print(width,json.dumps(proof[str(width)]),flush=True);ctx.close()
 browser.close();assert not outside,outside;assert not errors,errors;assert hashlib.sha256(source.read_bytes()).hexdigest()==digest
 proof.update(sourceUnchanged=True,externalRequests=[]);(DEST/'proof.json').write_text(json.dumps(proof,indent=2)+'\n')
