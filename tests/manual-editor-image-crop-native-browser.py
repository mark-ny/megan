"""Actual Next editor non-destructive overlay crop and native preview/export.
No remote work, synthetic original color frames only.
"""
import os, tempfile, pathlib, hashlib, subprocess, json, math, array
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4223')
WIDTHS=[int(x) for x in os.getenv('MEGAN_IMAGE_WIDTHS','1440,390').split(',')]
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'

def ff(*args):return subprocess.check_output(['ffmpeg','-v','error',*map(str,args)],stderr=subprocess.PIPE)
def frame_rgb(path,t,x):
 raw=ff('-ss',t,'-i',path,'-frames:v',1,'-vf',f'crop=2:2:iw*{x}:(ih-2)/2','-pix_fmt','rgb24','-f','rawvideo','-')
 assert len(raw)==12, len(raw)
 return tuple(round(sum(raw[i::3])/4) for i in range(3))
def rms(path,t,d):
 raw=ff('-ss',t,'-i',path,'-t',d,'-vn','-ac','1','-ar','24000','-f','s16le','-')
 samples=array.array('h',raw)
 return math.sqrt(sum(x*x for x in samples)/max(1,len(samples)))

with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);video=root/'red.webm';image=root/'two-tone.png';audio=root/'fixture-noise.wav'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=4','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(video)],check=True)
 im=Image.new('RGB',(128,64),(0,255,0));im.paste((0,0,255),(64,0,128,64));im.save(image)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,image]]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  ctx=browser.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce')
  errors=[];unexpected=[];account={'user':{'id':ACCOUNT,'email':'fixture@example.invalid'}}
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':account['user'],'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):
    unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',routes)
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click(timeout=60000)
   g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=60000)
   return g
  def editor():
   e=page.get_by_role('region',name='Manual video editor');expect(e).to_be_visible(timeout=60000);return e
  def seek(e,t):
   slider=e.get_by_label('Timeline playhead')
   slider.evaluate("(el,value)=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,String(value));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",t)
   expect(slider).to_have_value(str(t))
  def pixel(color):
   page.wait_for_function("""(which)=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data;return which==='green'?v[1]>190&&v[0]<80:v[0]>180&&v[1]<80}""",arg=color,timeout=20000)
  def expect_output(e):
   dl=e.get_by_role('region',name='Local export').get_by_role('link',name='Download WebM').or_(e.get_by_role('region',name='Local export').get_by_role('link',name='Download MP4'))
   expect(dl).to_be_visible(timeout=60000);return dl
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor()
  name=e.get_by_label('Project',exact=True);name.fill('Crop proof');name.press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(video))
  tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Canvas aspect').select_option('16:9')
  e.get_by_label('Select local audio or images').set_input_files(str(image))
  expect(e.get_by_role('button',name='Place at playhead two-tone.png')).to_be_enabled(timeout=30000)
  seek(e,500);e.get_by_role('button',name='Place at playhead two-tone.png').click()
  over=tl.get_by_role('button',name='Select overlay 1 two-tone.png');expect(over).to_be_visible()
  ins=e.get_by_role('region',name='Clip inspector')
  ins.get_by_role('button',name='Fill video duration').click()
  ins.get_by_label('Overlay scale').fill('1')
  seek(e,1000)
  def sample(x,channel):
   page.wait_for_function("""([x,channel])=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const p=c.getContext('2d').getImageData(Math.floor(c.width*x),Math.floor(c.height/2),1,1).data;return p[channel]>180&&[0,1,2].filter(k=>k!==channel).every(k=>p[k]<80)}""",arg=[x,channel],timeout=20000)
  def open_crop():
   if not ins.get_by_label('Crop image right percent').is_visible():ins.get_by_text('Crop source image',exact=True).click()
  open_crop();sample(.65,2)
  ins.get_by_label('Crop image right percent').fill('50');ins.get_by_role('button',name='Apply image crop').click();sample(.65,1);sample(.9,0)
  # Image adjustment is rendered, not just an inspector setting.
  opacity=ins.get_by_label('Overlay opacity')
  opacity.fill('0.5')
  page.wait_for_function("""()=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=c.getContext('2d').getImageData(Math.floor(c.width*.65),Math.floor(c.height/2),1,1).data;return v[0]>80&&v[0]<180&&v[1]>80&&v[1]<180&&v[2]<60}""",timeout=10000)
  opacity.fill('1');sample(.65,1)
  # An invalid crop fails safely and does not damage current preview.
  ins.get_by_label('Crop image left percent').fill('60');ins.get_by_role('button',name='Apply image crop').click()
  expect(e.get_by_text('Image crop must retain at least 5% of each source axis.',exact=False)).to_be_visible();sample(.65,1)
  ins.get_by_role('button',name='Reset image crop').click();sample(.65,2)
  e.get_by_role('button',name='Undo',exact=True).click();over.click();seek(e,1000);sample(.65,1)
  open_crop();expect(ins.get_by_label('Crop image right percent')).to_have_value('50')
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click(timeout=30000)
  g=enter();g.get_by_role('button',name='Open Crop proof').click(timeout=30000);e=editor()
  seek(e,1000);sample(.65,1);sample(.9,0)
  e.get_by_role('region',name='Local export').get_by_role('button',name='Export local video').click(timeout=30000)
  dl=expect_output(e);out=root/f'crop-{width}.webm'
  with page.expect_download() as d:dl.click()
  d.value.save_as(str(out))
  colors=[frame_rgb(out,1,x) for x in [.65,.9]]
  assert colors[0][1]>180 and colors[0][2]<80 and colors[1][0]>180 and colors[1][1]<80,colors
  assert not errors and not unexpected,(errors,unexpected)
  assert hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,image]]
  print(json.dumps({'width':width,'crop_preview_export_pixels':colors,'opacity_rendered':True,'invalid_crop_rejected':True,'reset_undo':True,'persisted':True,'source_unchanged':True,'no_remote':True}),flush=True)
  ctx.close()
 browser.close()
