"""Real desktop pointer/mobile touch edits; actual encoded SFX timing/gain. No remote calls."""
import os, tempfile, pathlib, json, subprocess, math, array, hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4234')
WIDTHS=[int(x) for x in os.getenv('MEGAN_AUDIO_WIDTHS','1440,390').split(',')]
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
def rms(path,t,d):
 raw=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t),'-i',str(path),'-t',str(d),'-vn','-ac','1','-ar','24000','-f','s16le','-'])
 x=array.array('h',raw);return math.sqrt(sum(i*i for i in x)/max(1,len(x)))
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);video=root/'base.webm';audio=root/'short.wav';audio2=root/'other.wav'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=6','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(video)],check=True)
 for file,d,seed in [(audio,.6,714),(audio2,.4,715)]:
  subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i',f'anoisesrc=color=white:duration={d}:sample_rate=44100:amplitude=0.10:seed={seed}','-c:a','pcm_s16le',str(file)],check=True)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,audio,audio2]]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  mobile=width<500;ctx=browser.new_context(viewport={'width':width,'height':900},has_touch=mobile,accept_downloads=True,reduced_motion='reduce')
  errors=[];unexpected=[]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):
    unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',routes);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));cdp=ctx.new_cdp_session(page)
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click()
   g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  def editor():return page.get_by_role('region',name='Manual video editor')
  def timeline(e):return e.get_by_role('region',name='Sequence timeline')
  def seek(e,t):
   e.get_by_label('Timeline playhead').evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",t)
   expect(e.get_by_label('Timeline playhead')).to_have_value(str(t))
  def drag(loc,ms,cancel=False):
   loc.evaluate("el=>el.scrollIntoView({inline:'center',block:'center'})");b=loc.bounding_box();row=loc.locator('..').bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2;delta=row['width']*ms/6000
   assert 0<x<width and 0<x+delta<width,(x,delta,width,b,row)
   if mobile:
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    for q in range(1,7):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+delta*q/6,'y':y}]})
    cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel' if cancel else 'touchEnd','touchPoints':[]})
   else:
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+delta,y,steps=6)
    if cancel:page.keyboard.press('Escape')
    page.mouse.up()
   page.wait_for_timeout(100)
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'edit-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def num(e,label):return float(e.get_by_label(label).input_value())
  def near(val,target,tol=.075):assert abs(val-target)<=tol,(val,target)
  def export(e,filename):
   ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
   dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=60000)
   with page.expect_download() as d:dl.click()
   d.value.save_as(str(filename));return filename
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor();name=e.get_by_label('Project',exact=True);name.fill('Audio pointer proof');name.press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(video));tl=timeline(e);expect(tl.get_by_role('button',name='Select clip 1 base.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Select local audio or images').set_input_files([str(audio),str(audio2)])
  expect(e.get_by_role('button',name='Place at playhead short.wav')).to_be_enabled(timeout=30000)
  seek(e,1000);e.get_by_role('button',name='Place at playhead short.wav').click()
  seek(e,4000);e.get_by_role('button',name='Place at playhead other.wav').click()
  first=tl.get_by_role('button',name='Select audio 1 short.wav');second=tl.get_by_role('button',name='Select audio 2 other.wav')
  ins=e.get_by_role('region',name='Clip inspector')
  tl.get_by_label('Timeline zoom').select_option('200')
  # Zoomed row has horizontal-scroll offset. Move without changing playhead, then trim.
  first.scroll_into_view_if_needed()
  drag(first,500)
  near(num(ins,'Audio timeline start seconds'),1.5)
  expect(e.get_by_label('Timeline playhead')).to_have_value('4000')
  before=project_json(e);assert len(before['audioTracks'])==2
  drag(first,200,cancel=True);near(num(ins,'Audio timeline start seconds'),1.5)
  end=tl.get_by_role('button',name='Trim audio end handle');drag(end,-200)
  near(num(ins,'Audio source out seconds'),.4);near(num(ins,'Audio output length seconds'),.4)
  ins.get_by_role('button',name='Stretch edges').click()
  end=tl.get_by_role('button',name='Stretch audio end handle');drag(end,400)
  near(num(ins,'Audio output length seconds'),.8);near(num(ins,'Audio source out seconds'),.4)
  # Undo the whole pointer stretch, not a stream of moves, and redo.
  e.get_by_role('button',name='Undo',exact=True).click();first.click();near(num(ins,'Audio output length seconds'),.4)
  e.get_by_role('button',name='Redo',exact=True).click();first.click();near(num(ins,'Audio output length seconds'),.8)
  first.focus();first.press('ArrowRight');near(num(ins,'Audio timeline start seconds'),1.55)
  slider=ins.get_by_label('Audio layer volume');slider.fill('1.5');expect(slider).to_have_value('1.5');expect(first).to_contain_text('150%')
  ins.get_by_role('button',name='Mute audio layer',exact=True).click();expect(slider).to_have_value('1.5');expect(first).to_contain_text('Muted')
  ins.get_by_role('button',name='Unmute audio layer',exact=True).click();expect(slider).to_have_value('1.5')
  after=project_json(e);a=after['audioTracks'][0];assert a['volume']==1.5 and abs(a['startMs']-1550)<80 and abs(a['outputDurationMs']-800)<80 and abs(a['outMs']-400)<80,a
  assert after['audioTracks'][1]==before['audioTracks'][1] and after['clips']==before['clips']
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click()
  g=enter();g.get_by_role('button',name='Open Audio pointer proof',exact=True).click();e=editor()
  expect(timeline(e).get_by_role('button',name='Select audio 1 short.wav')).to_be_visible()
  got=project_json(e);assert got==after
  out=export(e,root/f'out-{width}.webm')
  silence,loud,extended,normal=rms(out,.3,.25),rms(out,1.65,.25),rms(out,2.1,.15),rms(out,4.06,.25)
  assert silence<100 and 500<normal<loud and loud>normal*1.55 and extended>500,(silence,loud,extended,normal)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not errors and not unexpected,(errors,unexpected)
  assert hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,audio,audio2]]
  print(json.dumps({'width':width,'touch':mobile,'drag_cancel_trim_stretch_undo_redo':True,'persisted':a,'actual_audio_rms':[silence,loud,extended,normal],'no_overflow_or_network':True}),flush=True)
  ctx.close()
 browser.close()
