"""Actual Next editor V2 chroma key with native alpha-frame cache and local export.
No remote work, synthetic original color frames only.
"""
import os, tempfile, pathlib, hashlib, subprocess, json, math, array, shutil
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4223')
WIDTHS=[int(x) for x in os.getenv('MEGAN_CHROMA_WIDTHS','1440,390').split(',')]
PROOF=os.getenv('MEGAN_CHROMA_PROOF_DIR')
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'

def ff(*args):return subprocess.check_output(['ffmpeg','-v','error',*map(str,args)],stderr=subprocess.PIPE)
def frame_rgb(path,t,x,y):
 raw=ff('-ss',t,'-i',path,'-frames:v',1,'-vf',f'crop=2:2:(iw-2)*{x}:(ih-2)*{y}','-pix_fmt','rgb24','-f','rawvideo','-')
 assert len(raw)==12, len(raw)
 return tuple(round(sum(raw[i::3])/4) for i in range(3))
def rms(path,t,d):
 raw=ff('-ss',t,'-i',path,'-t',d,'-vn','-ac','1','-ar','24000','-f','s16le','-')
 samples=array.array('h',raw)
 return math.sqrt(sum(x*x for x in samples)/max(1,len(samples)))

with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);video=root/'red.webm';source=root/'moving.webm'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=4','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(video)],check=True)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=lime:s=320x180:r=24:d=1,drawbox=x=32:y=42:w=96:h=96:color=blue:t=fill,drawbox=x=144:y=16:w=32:h=40:color=0x46ff00:t=fill','-f','lavfi','-i','color=c=lime:s=320x180:r=24:d=1,drawbox=x=192:y=42:w=96:h=96:color=blue:t=fill,drawbox=x=144:y=16:w=32:h=40:color=0x46ff00:t=fill','-f','lavfi','-i','anoisesrc=color=white:duration=2:sample_rate=44100:amplitude=0.2:seed=317','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-map','2:a','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-c:a','libopus','-pix_fmt','yuv420p',str(source)],check=True)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,source]]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  ctx=browser.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce',is_mobile=width<500,has_touch=width<500,device_scale_factor=1)
  errors=[];unexpected=[];blood_requests=[];account={'user':{'id':ACCOUNT,'email':'fixture@example.invalid'}}
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/creative-blood-v0.0.30.wasm':blood_requests.append(r.request.url);return r.continue_()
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
  def pixel(color,x,y=.5):
   try:page.wait_for_function("""([which,x,y])=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=c.getContext('2d').getImageData(Math.floor(c.width*x),Math.floor(c.height*y),1,1).data;return which==='green'?v[1]>190&&v[0]<80&&v[2]<80:which==='blue'?v[2]>180&&v[0]<80&&v[1]<80:v[0]>180&&v[1]<80&&v[2]<80}""",arg=[color,x,y],timeout=25000)
   except Exception:
    print('PIXEL_FAILURE',json.dumps({'width':width,'want':color,'at':[x,y],'actual':sample(x,y),'body':page.locator('body').inner_text()[-2500:]}),flush=True)
    if PROOF:
     dest=pathlib.Path(PROOF);dest.mkdir(parents=True,exist_ok=True);page.screenshot(path=str(dest/f'pixel-failure-{width}.png'))
    raise
  def sample(x,y):
   return page.locator('canvas[aria-label="Composited timeline frame"]').evaluate("(c,[x,y])=>Array.from(c.getContext('2d').getImageData(Math.floor(c.width*x),Math.floor(c.height*y),1,1).data)",[x,y])
  def ready():
   expect(ins.get_by_text('Chroma key active · Blood matte easing.',exact=False)).to_be_visible(timeout=45000)
   expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000)
  def select_chroma():
   over.click()
   details=ins.get_by_text('Chroma key (green screen)',exact=True)
   if not details.locator('..').evaluate('(el)=>el.open'):details.click()
  def apply_chroma():
   ins.get_by_role('button',name='Apply chroma key').click()
   ready()
  def expect_output(e):
   dl=e.get_by_role('region',name='Local export').get_by_role('link',name='Download WebM').or_(e.get_by_role('region',name='Local export').get_by_role('link',name='Download MP4'))
   expect(dl).to_be_visible(timeout=60000);return dl
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor()
  assert not page.get_by_role('region',name='Manual editor projects').count()
  name=e.get_by_label('Project',exact=True);name.fill('Green screen proof');name.press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(video))
  tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Canvas aspect').select_option('16:9')
  e.get_by_label('Select video overlay source').set_input_files(str(source))
  place=e.get_by_role('button',name='Place video overlay moving.webm');expect(place).to_be_enabled(timeout=30000)
  expect(tl.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible()
  assert not tl.get_by_role('button',name='Select clip 2 moving.webm').count()
  seek(e,1000);place.click()
  over=tl.get_by_role('button',name='Select video overlay moving.webm');expect(over).to_be_visible()
  ins=e.get_by_role('region',name='Clip inspector');expect(ins.get_by_text('Source audio is always muted.',exact=False)).to_be_visible()
  ins.get_by_label('Video overlay source in seconds').fill('0')
  ins.get_by_label('Video overlay source out seconds').fill('2')
  ins.get_by_label('Video overlay scale').fill('1')
  ins.get_by_role('button',name='Apply video overlay settings').click()
  expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000)
  seek(e,1400);pixel('green',.75);pixel('blue',.25)
  ins.get_by_text('Chroma key (green screen)',exact=True).click()
  expect(ins.get_by_role('button',name='Apply chroma key')).to_be_enabled()
  expect(ins.get_by_role('button',name='Remove chroma key')).to_be_disabled()
  ins.get_by_role('button',name='Apply chroma key').click()
  expect(ins.get_by_text('Chroma key active · Blood matte easing.',exact=False)).to_be_visible(timeout=45000)
  expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000)
  seek(e,1400);pixel('red',.75);pixel('blue',.25)
  seek(e,2400);pixel('red',.25);pixel('blue',.75)
  # Softness really creates partially transparent RGB; tolerance and edge
  # hardness change the native image, not only JSON or displayed labels.
  seek(e,1400);pixel('blue',.25)
  original_edge=sample(.5,.2)
  assert 60<original_edge[0]<240 and 20<original_edge[1]<220 and original_edge[2]<45,original_edge
  tolerance=ins.get_by_label('Chroma key tolerance')
  softness=ins.get_by_label('Chroma key edge softness')
  spill=ins.get_by_label('Chroma key spill reduction')
  tolerance.fill('35');apply_chroma()
  seek(e,1400);pixel('red',.5,.2);pixel('blue',.25)
  tolerance.fill('20');softness.fill('0');apply_chroma()
  seek(e,1400);pixel('blue',.25)
  hard_edge=sample(.5,.2)
  assert hard_edge[0]<120 and hard_edge[1]>190 and hard_edge[2]<45,hard_edge
  softness.fill('15');spill.fill('0');apply_chroma()
  seek(e,1400);pixel('blue',.25);edge_no_spill=sample(.5,.2)
  spill.fill('100');apply_chroma()
  seek(e,1400);pixel('blue',.25);edge_despill=sample(.5,.2)
  assert edge_no_spill[1]-edge_despill[1]>=20 and abs(edge_no_spill[0]-edge_despill[0])<=8,(edge_no_spill,edge_despill)
  spill.fill('40');apply_chroma()
  seek(e,1400);pixel('red',.75);pixel('blue',.25)
  # Locked keyed layers cannot be edited; hidden layers correctly omit
  # chroma prep and both keyed/foreground pixels reveal the base.
  ins.get_by_role('button',name='Lock layer',exact=True).click()
  expect(ins.get_by_role('button',name='Apply chroma key')).to_be_disabled()
  expect(ins.get_by_role('button',name='Remove chroma key')).to_be_disabled()
  ins.get_by_role('button',name='Hide layer',exact=True).click()
  expect(ins.get_by_text('hidden layer; cache prepares when shown.',exact=False)).to_be_visible()
  seek(e,1400);pixel('red',.25);pixel('red',.75)
  ins.get_by_role('button',name='Show layer',exact=True).click()
  ready();seek(e,1400);pixel('red',.75);pixel('blue',.25)
  ins.get_by_role('button',name='Unlock layer',exact=True).click()
  expect(ins.get_by_role('button',name='Apply chroma key')).to_be_enabled()
  # Change color: blue subject is now removed, green screen stays. One Undo
  # restores the green key and native alpha cache, then explicit removal.
  ins.get_by_label('Chroma key screen color').fill('#0000ff')
  ins.get_by_role('button',name='Apply chroma key').click()
  expect(ins.get_by_text('Chroma key active · Blood matte easing.',exact=False)).to_be_visible(timeout=45000)
  seek(e,1400);pixel('red',.25);pixel('green',.75)
  e.get_by_role('button',name='Undo',exact=True).click();select_chroma()
  expect(ins.get_by_label('Chroma key screen color')).to_have_value('#00ff00')
  expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000)
  seek(e,1400);pixel('red',.75);pixel('blue',.25)
  ins.get_by_role('button',name='Remove chroma key').click()
  expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000)
  seek(e,1400);pixel('green',.75);pixel('blue',.25)
  e.get_by_role('button',name='Undo',exact=True).click();select_chroma()
  ready()
  seek(e,1400);pixel('red',.75);pixel('blue',.25)
  e.get_by_role('button',name='Redo',exact=True).click();select_chroma()
  expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000)
  seek(e,1400);pixel('green',.75);pixel('blue',.25)
  e.get_by_role('button',name='Undo',exact=True).click();select_chroma()
  ready()
  seek(e,1400);pixel('red',.75);pixel('blue',.25)
  # Save all settings and real decoded pixels across re-opening the project.
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click(timeout=30000)
  gallery=page.get_by_role('region',name='Manual editor projects')
  expect(gallery.get_by_role('button',name='Open Green screen proof')).to_be_visible(timeout=30000)
  g=enter();g.get_by_role('button',name='Open Green screen proof').click(timeout=30000);e=editor()
  expect(e.get_by_role('button',name='Play timeline')).to_be_enabled(timeout=45000)
  seek(e,500);pixel('red',.25);pixel('red',.75)
  seek(e,1400);pixel('red',.75);pixel('blue',.25)
  seek(e,2400);pixel('red',.25);pixel('blue',.75)
  seek(e,3500);pixel('red',.25);pixel('red',.75)
  e.get_by_role('region',name='Local export').get_by_role('button',name='Export local video').click(timeout=30000)
  dl=expect_output(e);out=root/f'out-{width}.webm'
  with page.expect_download() as d:dl.click()
  d.value.save_as(str(out))
  if PROOF:
   dest=pathlib.Path(PROOF);dest.mkdir(parents=True,exist_ok=True);shutil.copyfile(out,dest/f'chroma-{width}.webm')
  samples=[(.5,.25,'red'),(.5,.75,'red'),(1.4,.25,'blue'),(1.4,.75,'red'),(2.4,.25,'red'),(2.4,.75,'blue'),(3.5,.25,'red'),(3.5,.75,'red')]
  colors=[frame_rgb(out,t,x,.5) for t,x,_ in samples]
  for rgb,(_,_,want) in zip(colors,samples):
   channel=0 if want=='red' else 2
   assert rgb[channel]>180 and max(rgb[(channel+1)%3],rgb[(channel+2)%3])<80,(colors,samples)
  edge_export=frame_rgb(out,1.4,.5,.2)
  assert 60<edge_export[0]<240 and 20<edge_export[1]<220 and edge_export[2]<45,edge_export
  actual_rms=rms(out,1.5,1.0)
  assert actual_rms<100,actual_rms
  assert blood_requests and not errors and not unexpected,(blood_requests,errors,unexpected)
  assert hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,source]]
  packets=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','packet=pts_time,duration_time','-of','json',str(out)]))['packets']
  packet_end=max(float(x['pts_time'])+float(x.get('duration_time',0)) for x in packets)
  # Keep the strict ordinary quality gate; collect the deterministic output
  # even on an ordinary frame-count failure so both failures are diagnosable.
  ordinary_gate=abs(packet_end-4)<.22 and len(packets)>=90
  pts_ordinary=[float(x['pts_time']) for x in packets]
  print('ORDINARY_GATE',json.dumps({'width':width,'passed':ordinary_gate,'packet_end':packet_end,'packets':len(packets),'gaps':[(round(a,3),round(b-a,3)) for a,b in zip(pts_ordinary,pts_ordinary[1:]) if b-a>.084]}),flush=True)
  proof={'width':width,'native_preview_export_pixels':colors,'sample_positions':samples,'edge_rgba_before':original_edge,'hard_edge_rgba':hard_edge,'edge_no_spill_rgba':edge_no_spill,'edge_despill_rgba':edge_despill,'encoded_edge_rgb':edge_export,'v2_audio_rms':actual_rms,'video_packets':len(packets),'video_packet_end_seconds':packet_end,'persisted':True,'blood':True,'no_remote_or_mutation':True,'sha256':hashlib.sha256(out.read_bytes()).hexdigest()}
  # V2 chroma must also survive the actual deterministic timing exporter.
  # Freeze late in V1 leaves the independent V2 positions unchanged.
  tl=e.get_by_role('region',name='Sequence timeline')
  tl.get_by_role('button',name='Select clip 1 red.webm').click()
  seek(e,3200)
  ins=e.get_by_role('region',name='Clip inspector')
  timing=ins.get_by_text('Advanced timing',exact=True)
  if not timing.locator('..').evaluate('(el)=>el.open'):timing.click()
  ins.get_by_role('button',name='Insert freeze at playhead').click()
  expect(e.get_by_text('Freeze inserted as a silent editable clip.',exact=False)).to_be_visible(timeout=45000)
  ex=e.get_by_role('region',name='Local export')
  expect(ex.get_by_text('Deterministic local timing export',exact=True)).to_be_visible()
  expect(ex.get_by_role('button',name='Export local video')).to_be_enabled(timeout=45000)
  seek(e,1400);pixel('blue',.25);pixel('red',.75)
  ex.get_by_role('button',name='Export local video').click()
  link=ex.get_by_role('link',name='Download WEBM',exact=False)
  expect(link).to_be_visible(timeout=200000)
  offline=root/f'offline-{width}.webm'
  with page.expect_download() as d:link.click()
  d.value.save_as(str(offline))
  if PROOF:shutil.copyfile(offline,pathlib.Path(PROOF)/f'chroma-offline-{width}.webm')
  info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-show_streams','-show_packets','-of','json',str(offline)]))
  duration=float(info['format']['duration'])
  assert abs(duration-5)<.002,duration
  pts=[float(x['pts_time']) for x in info['packets'] if x['stream_index']==0]
  assert len(pts)==120 and max(abs(v-i/24) for i,v in enumerate(pts))<.0011,(len(pts),pts[-1])
  pcm=ff('-i',offline,'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-')
  assert len(pcm)//2==240000 and max(abs(v) for v in array.array('h',pcm))<50,len(pcm)
  offline_colors=[frame_rgb(offline,t,x,.5) for t,x,_ in samples]
  for rgb,(_,_,want) in zip(offline_colors,samples):
   channel=0 if want=='red' else 2
   assert rgb[channel]>180 and max(rgb[(channel+1)%3],rgb[(channel+2)%3])<80,(offline_colors,samples)
  offline_edge=frame_rgb(offline,1.4,.5,.2)
  assert 60<offline_edge[0]<240 and 20<offline_edge[1]<220 and offline_edge[2]<45,offline_edge
  assert not errors and not unexpected and hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,source]],(errors,unexpected)
  proof['offline']={'duration':duration,'frames':len(pts),'pcmSamples':len(pcm)//2,'rgb':offline_colors,'edgeRgb':offline_edge,'sha256':hashlib.sha256(offline.read_bytes()).hexdigest()}
  if PROOF:
   dest=pathlib.Path(PROOF);dest.mkdir(parents=True,exist_ok=True)
   shutil.copyfile(out,dest/f'chroma-{width}.webm')
   shutil.copyfile(offline,dest/f'chroma-offline-{width}.webm')
   (dest/f'chroma-{width}.json').write_text(json.dumps(proof,indent=2)+'\n')
  print(json.dumps(proof),flush=True)
  assert ordinary_gate,(packet_end,len(packets))
  ctx.close()
 browser.close()
