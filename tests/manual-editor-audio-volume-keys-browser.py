"""Audio volume keyframes UI/save and actual encoded gain proof.
No remote work, synthetic original color frames only.
"""
import os, tempfile, pathlib, hashlib, subprocess, json, math, array
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4223')
WIDTHS=[int(x) for x in os.getenv('MEGAN_AUDIO_KEY_WIDTHS','1440,390').split(',')]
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
 root=pathlib.Path(td);video=root/'red.webm';source=root/'noise.wav'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=4','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(video)],check=True)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','anoisesrc=color=white:duration=2:sample_rate=44100:amplitude=0.08:seed=52','-c:a','pcm_s16le',str(source)],check=True)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,source]]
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
   page.wait_for_function("""(which)=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data;return which==='green'?v[1]>190&&v[0]<80:which==='blue'?v[2]>180&&v[0]<80:which==='blend'?v[0]>90&&v[1]>90&&v[2]<80:v[0]>180&&v[1]<80}""",arg=color,timeout=20000)
  def expect_output(e):
   dl=e.get_by_role('region',name='Local export').get_by_role('link',name='Download WebM').or_(e.get_by_role('region',name='Local export').get_by_role('link',name='Download MP4'))
   expect(dl).to_be_visible(timeout=60000);return dl
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor()
  assert not page.get_by_role('region',name='Manual editor projects').count()
  name=e.get_by_label('Project',exact=True);name.fill('Audio keys proof');name.press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(video))
  tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Canvas aspect').select_option('16:9')

  e.get_by_label('Select local audio or images').set_input_files(str(source));place=e.get_by_role('button',name='Place at playhead noise.wav');expect(place).to_be_enabled(timeout=30000)
  seek(e,1000);place.click();ins=e.get_by_role('region',name='Clip inspector');track=tl.get_by_role('button',name='Select audio 1 noise.wav');expect(track).to_be_visible()
  ins.get_by_label('Audio fade in seconds').fill('.5');ins.get_by_label('Audio fade out seconds').fill('.25');ins.get_by_role('button',name='Apply audio settings').click()
  keys=ins.get_by_role('group',name='Audio volume keyframes');slider=ins.get_by_label('Audio layer volume')
  seek(e,1000);keys.get_by_role('button',name='Add volume key at playhead').click();slider.fill('0')
  seek(e,1500);keys.get_by_role('button',name='Add volume key at playhead').click();slider.fill('2')
  seek(e,3000);keys.get_by_role('button',name='Add volume key at playhead').click();slider.fill('0.5')
  expect(keys.get_by_role('button',name='Volume key at 2 seconds')).to_be_visible();expect(track).to_contain_text('Keyed')
  e.get_by_role('button',name='Undo',exact=True).click();track.click();seek(e,3000);expect(slider).to_have_value('2')
  e.get_by_role('button',name='Redo',exact=True).click();track.click();seek(e,3000);expect(slider).to_have_value('0.5')
  controls=ins.get_by_role('group',name='Independent layer controls')
  controls.get_by_role('button',name='Mute audio layer',exact=True).click();expect(slider).to_have_value('0.5')
  controls.get_by_role('button',name='Unmute audio layer',exact=True).click();expect(slider).to_have_value('0.5')
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click(timeout=30000)
  g=enter();g.get_by_role('button',name='Open Audio keys proof').click(timeout=30000);e=editor();tl=e.get_by_role('region',name='Sequence timeline');ins=e.get_by_role('region',name='Clip inspector');track=tl.get_by_role('button',name='Select audio 1 noise.wav');track.click()
  keys=ins.get_by_role('group',name='Audio volume keyframes');expect(keys.get_by_role('button',name='Volume key at 0.5 seconds')).to_be_visible();expect(keys.get_by_role('button',name='Volume key at 2 seconds')).to_be_visible()
  seek(e,1500);expect(ins.get_by_label('Audio layer volume')).to_have_value('2')
  e.get_by_role('region',name='Local export').get_by_role('button',name='Export local video').click(timeout=30000);dl=expect_output(e);out=root/f'out-{width}.webm'
  with page.expect_download() as d:dl.click()
  d.value.save_as(str(out))
  silent,low,rise,high,fall,tail=[rms(out,t,d) for t,d in [(.4,.2),(1.06,.12),(1.27,.12),(1.55,.18),(2.50,.15),(3.2,.2)]]
  assert silent<100 and tail<100 and high>rise>low and high>fall>100,(silent,low,rise,high,fall,tail)
  assert high>low*5 and high>fall*1.4,(low,high,fall)
  assert not errors and not unexpected,(errors,unexpected);assert hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,source]]
  print(json.dumps({'width':width,'encoded_gain_rms':[silent,low,rise,high,fall,tail],'persisted':True,'no_remote_or_mutation':True}),flush=True)
  ctx.close()
 browser.close()
