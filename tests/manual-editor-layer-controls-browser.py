"""Actual Next editor independent layer visibility, lock, reorder and mute proof.
No remote work, synthetic original color frames only.
"""
import os, tempfile, pathlib, hashlib, subprocess, json, math, array, re
from PIL import Image
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4223')
WIDTHS=[int(x) for x in os.getenv('MEGAN_LAYER_WIDTHS','1440,390').split(',')]
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'

def ff(*args):return subprocess.check_output(['ffmpeg','-v','error',*map(str,args)],stderr=subprocess.PIPE)
def frame_rgb(path,t):
 raw=ff('-ss',t,'-i',path,'-frames:v',1,'-vf','crop=2:2:(iw-2)/2:(ih-2)/2','-pix_fmt','rgb24','-f','rawvideo','-')
 assert len(raw)==12, len(raw)
 return tuple(round(sum(raw[i::3])/4) for i in range(3))
def rms(path,t,d):
 raw=ff('-ss',t,'-i',path,'-t',d,'-vn','-ac','1','-ar','24000','-f','s16le','-')
 samples=array.array('h',raw)
 return math.sqrt(sum(x*x for x in samples)/max(1,len(samples)))

with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);video=root/'red.webm';source=root/'moving.webm';yellow=root/'yellow.png';magenta=root/'magenta.png';noise=root/'noise.wav'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=4','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(video)],check=True)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=lime:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=1','-f','lavfi','-i','anoisesrc=color=white:duration=2:sample_rate=44100:amplitude=0.2:seed=317','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-map','2:a','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-c:a','libopus','-pix_fmt','yuv420p',str(source)],check=True)
 Image.new('RGB',(64,64),(255,255,0)).save(yellow);Image.new('RGB',(64,64),(255,0,255)).save(magenta)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','anoisesrc=color=white:duration=2:sample_rate=44100:amplitude=0.2:seed=89','-c:a','pcm_s16le',str(noise)],check=True)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,source,yellow,magenta,noise]]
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
   page.wait_for_function("""(which)=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data;return which==='green'?v[1]>190&&v[0]<80:which==='yellow'?v[0]>180&&v[1]>180&&v[2]<80:which==='magenta'?v[0]>180&&v[1]<80&&v[2]>180:v[0]>180&&v[1]<80}""",arg=color,timeout=20000)
  def expect_output(e):
   dl=e.get_by_role('region',name='Local export').get_by_role('link',name='Download WebM').or_(e.get_by_role('region',name='Local export').get_by_role('link',name='Download MP4'))
   expect(dl).to_be_visible(timeout=60000);return dl
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor()
  assert not page.get_by_role('region',name='Manual editor projects').count()
  name=e.get_by_label('Project',exact=True);name.fill('Layer controls proof');name.press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(video))
  tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Canvas aspect').select_option('16:9')
  e.get_by_label('Select video overlay source').set_input_files(str(source))
  place=e.get_by_role('button',name='Place video overlay moving.webm');expect(place).to_be_enabled(timeout=30000)
  expect(tl.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible()
  assert not tl.get_by_role('button',name='Select clip 2 moving.webm').count()

  seek(e,0);place.click()
  over=tl.get_by_role('button',name='Select video overlay moving.webm');expect(over).to_be_visible()
  ins=e.get_by_role('region',name='Clip inspector')
  controls=ins.get_by_role('group',name='Independent layer controls')
  expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000)
  seek(e,500);pixel('green')
  controls.get_by_role('button',name='Hide layer').click();seek(e,500);pixel('red')
  controls.get_by_role('button',name='Show layer').click();expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000);seek(e,500);pixel('green')
  controls.get_by_role('button',name='Lock layer').click();expect(ins.get_by_label('Video overlay start seconds')).to_be_disabled()
  over.press('Shift+ArrowRight');expect(ins.get_by_label('Video overlay start seconds')).to_have_value('0')
  controls.get_by_role('button',name='Hide layer').click();seek(e,500);pixel('red')
  # A locked hidden V2 remains selected and its original bytes stay attached.
  expect(controls.get_by_role('button',name='Unlock layer')).to_be_enabled()
  e.get_by_label('Select local audio or images').set_input_files([str(yellow),str(magenta),str(noise)])
  yellow_place=e.get_by_role('button',name='Place at playhead yellow.png');expect(yellow_place).to_be_enabled(timeout=30000)
  seek(e,1000);yellow_place.click()
  seek(e,1000);e.get_by_role('button',name='Place at playhead magenta.png').click()
  yellow_row=tl.get_by_role('button',name=re.compile('Select overlay .* yellow.png'))
  magenta_row=tl.get_by_role('button',name=re.compile('Select overlay .* magenta.png'))
  seek(e,1700);pixel('magenta')
  yellow_row.click();controls.get_by_role('button',name='Bring forward').click();seek(e,1700);pixel('yellow')
  e.get_by_role('button',name='Undo',exact=True).click();seek(e,1700);pixel('magenta')
  e.get_by_role('button',name='Redo',exact=True).click();seek(e,1700);pixel('yellow')
  yellow_row.click();controls.get_by_role('button',name='Lock layer').click()
  expect(ins.get_by_label('Overlay start seconds')).to_be_disabled()
  yellow_row.press('Shift+ArrowRight');expect(ins.get_by_label('Overlay start seconds')).to_have_value('1')
  expect(tl.get_by_role('button',name='Resize image end handle')).to_have_count(0)
  magenta_row.click();expect(controls.get_by_role('button',name='Bring forward')).to_be_disabled()
  yellow_row.click();controls.get_by_role('button',name='Hide layer').click();seek(e,1700);pixel('magenta')
  seek(e,1000);e.get_by_role('button',name='Place at playhead noise.wav').click()
  slider=ins.get_by_label('Audio layer volume');slider.fill('1.5')
  controls.get_by_role('button',name='Mute audio layer',exact=True).click();expect(slider).to_have_value('1.5')
  controls.get_by_role('button',name='Lock layer').click();expect(slider).to_be_disabled()
  audio_row=tl.get_by_role('button',name='Select audio 1 noise.wav')
  audio_row.press('Shift+ArrowRight');expect(ins.get_by_label('Audio timeline start seconds')).to_have_value('1')
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click(timeout=30000)
  g=enter();g.get_by_role('button',name='Open Layer controls proof').click(timeout=30000);e=editor();tl=e.get_by_role('region',name='Sequence timeline');ins=e.get_by_role('region',name='Clip inspector');controls=ins.get_by_role('group',name='Independent layer controls')
  over=tl.get_by_role('button',name='Select video overlay moving.webm');over.click()
  expect(controls.get_by_role('button',name='Show layer')).to_be_visible();expect(controls.get_by_role('button',name='Unlock layer')).to_be_visible()
  yellow_row=tl.get_by_role('button',name=re.compile('Select overlay .* yellow.png'));yellow_row.click()
  expect(controls.get_by_role('button',name='Show layer')).to_be_visible();expect(controls.get_by_role('button',name='Unlock layer')).to_be_visible()
  audio_row=tl.get_by_role('button',name='Select audio 1 noise.wav');audio_row.click()
  expect(ins.get_by_label('Audio layer volume')).to_have_value('1.5');expect(controls.get_by_role('button',name='Unmute audio layer')).to_be_visible()
  expect(ins.get_by_label('Audio layer volume')).to_be_disabled()
  seek(e,500);pixel('red');seek(e,1700);pixel('magenta');seek(e,3500);pixel('red')
  e.get_by_role('region',name='Local export').get_by_role('button',name='Export local video').click(timeout=30000)
  dl=expect_output(e);out=root/f'out-{width}.webm'
  with page.expect_download() as d:dl.click()
  d.value.save_as(str(out))
  colors=[frame_rgb(out,t) for t in [.5,1.7,3.5]]
  assert colors[0][0]>180 and colors[0][1]<80 and colors[0][2]<80 and colors[1][0]>180 and colors[1][1]<80 and colors[1][2]>180 and colors[2][0]>180 and colors[2][2]<80,colors
  actual_rms=rms(out,1.5,.8);assert actual_rms<100,actual_rms
  assert not errors and not unexpected,(errors,unexpected)
  assert hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,source,yellow,magenta,noise]]
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  print(json.dumps({'width':width,'native_export_pixels':colors,'muted_audio_rms':actual_rms,'persisted_lock_visibility_order_and_gain':True,'no_remote_or_mutation':True}),flush=True)
  ctx.close()
 browser.close()
