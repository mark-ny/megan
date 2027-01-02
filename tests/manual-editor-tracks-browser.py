"""Real Chromium Manual edit: local layers, saved file placement, persisted project,
native preview, actual encoded pixels/audio and no model/worker/media upload.
Run against local Next production or dev server, fixture audio is non-musical noise.
"""
import os, tempfile, pathlib, hashlib, subprocess, json, math, array
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4223')
WIDTHS=[int(x) for x in os.getenv('MEGAN_TRACK_WIDTHS','1440,390').split(',')]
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
 root=pathlib.Path(td);video=root/'red.webm';image=root/'green.png';audio=root/'fixture-noise.wav'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=4','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(video)],check=True)
 Image.new('RGB',(64,64),(0,255,0)).save(image)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','anoisesrc=color=white:duration=2.5:sample_rate=44100:amplitude=0.25:seed=714','-c:a','pcm_s16le',str(audio)],check=True)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,image,audio]]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  ctx=browser.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce')
  errors=[];unexpected=[];account={'user':{'id':ACCOUNT,'email':'fixture@example.invalid'}}
  # Observe *actual* browser AudioBufferSource operations while retaining native audio functions.
  ctx.add_init_script("""(() => { window.__trackNodes={started:0,stopped:0}; const p=AudioBufferSourceNode.prototype;const start=p.start,stop=p.stop;p.start=function(...args){window.__trackNodes.started++;return start.apply(this,args)};p.stop=function(...args){window.__trackNodes.stopped++;return stop.apply(this,args)};})()""")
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
  assert not page.get_by_role('region',name='Manual editor projects').count()
  name=e.get_by_label('Project',exact=True);name.fill('Tracks proof');name.press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(video))
  tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Canvas aspect').select_option('16:9')
  e.get_by_label('Select local audio or images').set_input_files(str(image))
  expect(e.get_by_role('button',name='Place at playhead green.png')).to_be_enabled(timeout=30000)
  seek(e,750);e.get_by_role('button',name='Place at playhead green.png').click()
  over=tl.get_by_role('button',name='Select overlay 1 green.png')
  expect(over).to_be_visible()
  ins=e.get_by_role('region',name='Clip inspector');ins.get_by_label('Overlay end seconds').fill('2.25');ins.get_by_role('button',name='Apply overlay timing').click();expect(ins.get_by_text('Output 0.75–2.25s',exact=False)).to_be_visible()
  seek(e,1000);pixel('green');seek(e,300);pixel('red');seek(e,3000);pixel('red')
  expect(e.get_by_role('button',name='Remove unused green.png')).to_be_disabled()
  # Saved source import and explicit Use copies actual WAV bytes into active project at chosen playhead.
  seek(e,1000);e.get_by_role('button',name='Assets & AI assistant').click()
  assistant=e.get_by_role('region',name='Editor asset assistant')
  expect(assistant).to_be_visible(timeout=30000)
  assistant.get_by_role('button',name='Saved assets',exact=True).click()
  saved=assistant.get_by_role('region',name='Saved assets')
  expect(saved).to_be_visible()
  saved.locator('input[type=file]').set_input_files(str(audio))
  expect(saved.get_by_role('heading',name='fixture-noise.wav')).to_be_visible(timeout=30000)
  saved.get_by_role('button',name='Use saved file').click()
  a=tl.get_by_role('button',name='Select audio 1 fixture-noise.wav')
  expect(a).to_be_visible(timeout=30000)
  expect(assistant).not_to_be_visible()
  expect(ins.get_by_label('Audio timeline start seconds')).to_have_value('1')
  ins.get_by_label('Audio source in seconds').fill('.3')
  ins.get_by_label('Audio source out seconds').fill('1.7')
  ins.get_by_label('Audio fade in seconds').fill('.2')
  ins.get_by_label('Audio fade out seconds').fill('.3')
  ins.get_by_label('Audio layer volume').fill('0.8')
  ins.get_by_role('button',name='Apply audio settings').click()
  expect(ins.get_by_text('Output 1–2.4s',exact=False)).to_be_visible()
  expect(e.get_by_role('button',name='Remove unused fixture-noise.wav')).to_be_disabled()
  # Removal and undo/redo verify actual independent model mutation.
  ins.get_by_role('button',name='Remove audio layer').click();expect(a).to_have_count(0)
  e.get_by_role('button',name='Undo',exact=True).click();expect(a).to_be_visible()
  e.get_by_role('button',name='Redo',exact=True).click();expect(a).to_have_count(0)
  e.get_by_role('button',name='Undo',exact=True).click();expect(a).to_be_visible()
  # Independent audio starts only when explicitly playing, not when scrubbing.
  seek(e,1300);before=page.evaluate('window.__trackNodes.started')
  page.wait_for_timeout(200);assert page.evaluate('window.__trackNodes.started')==before
  e.get_by_role('button',name='Play timeline').click()
  page.wait_for_function("(n)=>window.__trackNodes.started>n",arg=before,timeout=20000)
  stopped=page.evaluate('window.__trackNodes.stopped')
  e.get_by_role('button',name='Pause timeline').click()
  page.wait_for_function("(n)=>window.__trackNodes.stopped>n",arg=stopped,timeout=5000)
  # Real save/reopen, actual decoded color and all track rows still present.
  l=e.get_by_label('Device project library',exact=True);l.get_by_role('button',name='Save & return',exact=True).click(timeout=30000)
  g=enter();g.get_by_role('button',name='Open Tracks proof',exact=True).click(timeout=30000);e=editor();tl=e.get_by_role('region',name='Sequence timeline')
  expect(tl.get_by_role('button',name='Select overlay 1 green.png')).to_be_visible()
  expect(tl.get_by_role('button',name='Select audio 1 fixture-noise.wav')).to_be_visible()
  seek(e,1400);pixel('green')
  # Actual media export. Inspect decoded RGB and RMS, not only UI.
  ex=e.get_by_role('region',name='Local export');b=ex.get_by_role('button',name='Export local video')
  b.click(timeout=30000);dl=expect_output(e)
  out=root/f'out-{width}.webm'
  with page.expect_download() as d:dl.click()
  d.value.save_as(str(out))
  probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(out)]))
  # Browser-recorded WebM may omit container duration; use actual encoded packet end.
  packets=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_packets','-show_entries','packet=pts_time,duration_time','-of','json',str(out)]))['packets']
  duration=max(float(p.get('pts_time','0'))+float(p.get('duration_time','0')) for p in packets if p.get('pts_time') not in (None,'N/A') and p.get('duration_time','0')!='N/A')
  assert 3.8<duration<4.25,duration
  before_rgb=frame_rgb(out,.3);layer_rgb=frame_rgb(out,1.35);after_rgb=frame_rgb(out,3.1)
  assert before_rgb[0]>170 and before_rgb[1]<80 and layer_rgb[1]>170 and layer_rgb[0]<80 and after_rgb[0]>170 and after_rgb[1]<80,(before_rgb,layer_rgb,after_rgb)
  sil1,aud,sil2=rms(out,.20,.3),rms(out,1.35,.4),rms(out,3.0,.35)
  assert aud>500 and sil1<100 and sil2<100,(sil1,aud,sil2)
  # Cancel subsequent export and preserve last successful bytes.
  ex.get_by_role('button',name='Export local video').click();ex.get_by_role('button',name='Cancel export').click()
  dl=expect_output(e);out2=root/f'out-preserved-{width}.webm'
  with page.expect_download() as d:dl.click()
  d.value.save_as(str(out2));assert out2.read_bytes()==out.read_bytes()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not errors and not unexpected,(errors,unexpected)
  assert [hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,image,audio]]==hashes
  print(json.dumps({'width':width,'saved_use_and_native_bytes':True,'separate_tracks':True,'undo_redo':True,'persisted_reopen':True,'preview_pixels':True,'preview_audio_native_nodes':True,'export_duration':duration,'export_rgb':[before_rgb,layer_rgb,after_rgb],'audio_rms':[sil1,aud,sil2],'prior_export_preserved':True,'network_and_source_intact':True}),flush=True)
  ctx.close()
 browser.close()
