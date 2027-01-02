"""Actual Chromium local media edit and encoded download proof; no real model, worker, media fetch or keys."""
import os,json,subprocess,tempfile,pathlib,hashlib,math,array
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4198')
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
MODEL={'id':'google/veo-3.1-lite','name':'Fixture model','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
def run(*args):return subprocess.check_output(args,stderr=subprocess.DEVNULL)
def make_clip(path,color,freq):
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d=1.25','-f','lavfi','-i',f'sine=frequency={freq}:sample_rate=48000:duration=1.25','-c:v','libvpx','-pix_fmt','yuv420p','-c:a','libopus','-shortest',str(path)],check=True)
def frame(path,time):
 return run('ffmpeg','-v','error','-ss',str(time),'-i',str(path),'-frames:v','1','-vf','crop=2:2:(iw-2)/2:(ih-2)/2','-f','rawvideo','-pix_fmt','rgb24','-')
def rms(path,start,dur):
 raw=run('ffmpeg','-v','error','-ss',str(start),'-t',str(dur),'-i',str(path),'-ac','1','-ar','24000','-f','s16le','-')
 samples=array.array('h',raw);return math.sqrt(sum(x*x for x in samples)/max(1,len(samples)))
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 paths=[pathlib.Path(tmp)/'red.webm',pathlib.Path(tmp)/'blue.webm']
 make_clip(paths[0],'red',440);make_clip(paths[1],'blue',660)
 hashes=[hashlib.sha256(x.read_bytes()).hexdigest() for x in paths]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 for width in [int(x) for x in os.getenv('MEGAN_MANUAL_WIDTHS','1440,390,320').split(',')]:
  ctx=browser.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce')
  page=ctx.new_page();account={'user':None};unexpected=[];errors=[];provider=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('dialog',lambda d:d.accept())
  def routes(r):
   req=r.request;u=urlparse(req.url)
   if not req.url.startswith(BASE):unexpected.append(req.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':account['user'],'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path.startswith('/api/video/') or u.path.startswith('/api/chat'):
    provider.append(req.url);return r.fulfill(status=403,json={'error':'Fixture blocks provider and worker calls'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  page.route('**/*',routes)
  def manual():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click()
   page.get_by_role('button',name='New project',exact=True).click(timeout=60000)
   editor=page.get_by_role('region',name='Manual video editor');expect(editor).to_be_visible(timeout=60000)
   return editor
  editor=manual()
  page.get_by_label('Project',exact=True).fill('Guest workshop');page.get_by_label('Project',exact=True).press('Enter')
  editor.get_by_label('Select local videos').set_input_files([str(x) for x in paths])
  timeline=editor.get_by_role('region',name='Sequence timeline')
  expect(timeline.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible(timeout=30000)
  expect(timeline.get_by_role('button',name='Select clip 2 blue.webm')).to_be_visible()
  monitor=editor.get_by_role('region',name='Preview monitor');inspector=editor.get_by_role('region',name='Clip inspector')
  # Actual decoded canvas red source, seek and play.
  timeline.get_by_role('button',name='Select clip 1 red.webm').click()
  page.wait_for_function("()=>{let c=document.querySelector('canvas[aria-label=\"Composited timeline frame\"]');let p=c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data;return p[0]>180&&p[2]<60}")
  monitor.get_by_role('button',name='Play timeline').click()
  page.wait_for_function("()=>Number(document.querySelector('input[aria-label=\"Timeline playhead\"]').value)>100")
  monitor.get_by_role('button',name='Pause timeline').click()
  timeline.get_by_role('button',name='Select clip 2 blue.webm').click()
  inspector.get_by_label('Trim start seconds').fill('0.1');inspector.get_by_label('Trim end seconds').fill('1.1');inspector.get_by_role('button',name='Apply trim').click()
  inspector.get_by_label('Clip speed').select_option('2');inspector.get_by_role('button',name='Mute source').click()
  inspector.get_by_role('button',name='Move clip earlier').click()
  expect(timeline.get_by_role('button',name='Select clip 1 blue.webm')).to_be_visible()
  editor.get_by_role('button',name='Undo').click();expect(timeline.get_by_role('button',name='Select clip 2 blue.webm')).to_be_visible()
  editor.get_by_role('button',name='Redo').click();expect(timeline.get_by_role('button',name='Select clip 1 blue.webm')).to_be_visible()
  # Use the real accessible range control to position playhead precisely.
  slider=monitor.get_by_label('Timeline playhead')
  slider.focus();slider.press('Home')
  slider.evaluate("(el)=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,'1000');el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}")
  expect(timeline.get_by_role('button',name='Split at playhead')).to_be_enabled()
  timeline.get_by_role('button',name='Split at playhead').click()
  expect(timeline.get_by_role('button',name='Select clip 3 red.webm')).to_be_visible()
  captions=editor.get_by_role('region',name='Caption editor');captions.get_by_label('Caption text').fill('LOCAL CUT')
  captions.get_by_label('Caption start seconds').fill('0.1');captions.get_by_label('Caption end seconds').fill('0.4')
  captions.get_by_role('button',name='Add caption',exact=True).click();expect(timeline.get_by_role('button',name='LOCAL CUT')).to_be_visible()
  # Save device explicitly; switching tabs preserves the exact active timeline.
  editor.get_by_role('button',name='Save project',exact=True).click();expect(editor.get_by_label('Device recovery status')).to_contain_text('Project saved in device library',timeout=15000)
  page.get_by_role('button',name='Generate video',exact=True).click()
  expect(page.get_by_role('heading',name='Video Studio.')).to_be_visible()
  page.get_by_role('button',name='Manual edit',exact=True).click();expect(timeline.get_by_role('button',name='Select clip 3 red.webm')).to_be_visible()
  # Physical browser export, honest cancel, no API or worker.
  export=editor.get_by_role('region',name='Local export');export.get_by_label('Export quality').select_option('360')
  supported=export.get_by_role('button',name='Export local video')
  expect(supported).to_be_enabled();supported.click();cancel=export.get_by_role('button',name='Cancel export');assert cancel.evaluate("el=>{const released=document.querySelector('video[aria-label=\"Manual timeline preview\"]').getAttribute('src')===null;el.click();return released}",timeout=10000)
  expect(editor.get_by_role('status')).to_contain_text('Export cancelled',timeout=15000)
  expect(slider).to_have_value('1000')
  supported.click();download=export.get_by_role('link',name='Download WebM').or_(export.get_by_role('link',name='Download MP4'))
  expect(download).to_be_visible(timeout=45000)
  expect(slider).to_have_value('1000')
  page.wait_for_function("document.querySelector('video[aria-label=\"Manual timeline preview\"]').getAttribute('src')?.startsWith('blob:')")
  out=pathlib.Path(tmp)/f'edited-{width}'
  with page.expect_download() as got:download.click()
  got.value.save_as(str(out))
  probe=json.loads(run('ffprobe','-v','error','-show_streams','-show_format','-of','json',str(out)))
  streams={s['codec_type']:s for s in probe['streams']};assert 'audio' in streams and 'video' in streams
  assert (streams['video']['width'],streams['video']['height'])==(360,640),streams
  early=frame(out,.2);late=frame(out,.9)
  assert len(early)==12 and early[2]>early[0]+100 and len(late)==12 and late[0]>late[2]+100,(early,late)
  # Lower caption band has white pixels at .2s. Source is blue and black only.
  cap=run('ffmpeg','-v','error','-ss','0.2','-i',str(out),'-frames:v','1','-vf','crop=360:200:0:440','-f','rawvideo','-pix_fmt','rgb24','-')
  assert sum(1 for i in range(0,len(cap),3) if min(cap[i:i+3])>180)>30
  assert rms(out,.15,.15)<300 and rms(out,.8,.2)>500
  assert [hashlib.sha256(x.read_bytes()).hexdigest() for x in paths]==hashes
  # Reload same guest scope through the project gallery, then verify sign-in isolation.
  def gallery():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click()
   g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=60000)
   return g
  g=gallery();g.get_by_role('button',name='Open Guest workshop',exact=True).click(timeout=15000);editor=page.get_by_role('region',name='Manual video editor')
  expect(editor.get_by_role('region',name='Sequence timeline').get_by_role('button',name='Select clip 3 red.webm')).to_be_visible()
  page.wait_for_function("()=>{let c=document.querySelector('canvas[aria-label=\"Composited timeline frame\"]');let p=c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data;return p[2]>180&&p[0]<60}")
  if width==1440:
   account['user']={'id':ACCOUNT,'email':'fixture@example.invalid'}
   g=gallery();expect(g.get_by_text('No saved projects yet.',exact=False)).to_be_visible(timeout=15000)
   expect(g.get_by_role('button',name='Open Guest workshop',exact=True)).to_have_count(0)
   account['user']=None;g=gallery();g.get_by_role('button',name='Open Guest workshop',exact=True).click(timeout=15000)
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),width
  assert not provider and not unexpected and not errors,(provider,unexpected,errors)
  print(f'{width}px: decoded preview, play/scrub, trim/mute/speed, reorder/undo/redo, split, caption, local save/reload, actual {streams["video"]["codec_name"]} export and audio/pixels verified, source bytes unchanged',flush=True)
  ctx.close()
 browser.close()
