"""Real /video canvas gesture editing. The pointer/touch phase is independent
of native export; set MEGAN_OVERLAY_CANVAS_EXPORT=0 to avoid competing encoders.
Synthetic local media only; no provider keys or uploads."""
import os,tempfile,pathlib,json,subprocess,hashlib,math
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4262')
WIDTHS=[int(x) for x in os.getenv('MEGAN_CANVAS_WIDTHS','1440,390').split(',')]
EXPORT=os.getenv('MEGAN_OVERLAY_CANVAS_EXPORT','1')=='1'
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
def rgb(path,t,x,y):
 vf=f'crop=2:2:floor(iw*{x}/2)*2:floor(ih*{y}/2)*2'
 data=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t),'-i',str(path),'-frames:v','1','-vf',vf,'-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'])
 assert len(data)==12,len(data);return [round(sum(data[i::3])/4) for i in range(3)]
def near(a,b,tol=.04):assert abs(a-b)<=tol,(a,b)
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);base=root/'red-base.webm';picture=root/'color-board.png'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=6','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(base)],check=True)
 img=Image.new('RGB',(160,80),(0,0,255));img.paste((0,255,0),(80,0,160,80));img.save(picture)
 hashes=[hashlib.sha256(x.read_bytes()).hexdigest() for x in (base,picture)]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  mobile=width<500;ctx=browser.new_context(viewport={'width':width,'height':900},has_touch=mobile,accept_downloads=True,reduced_motion='reduce');unexpected=[];errors=[]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',routes);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());cdp=ctx.new_cdp_session(page)
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000);page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click();g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  def editor():return page.get_by_role('region',name='Manual video editor')
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'canvas-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def seek(e,t):
   e.get_by_label('Timeline playhead').evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",t)
   expect(e.get_by_label('Timeline playhead')).to_have_value(str(t))
  def pixel(x,y,which):
   page.wait_for_function("""({x,y,which})=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=c.getContext('2d').getImageData(c.width*x|0,c.height*y|0,1,1).data;return which==='green'?v[1]>180&&v[0]<80&&v[2]<80:v[0]>180&&v[1]<80}""",arg={'x':x,'y':y,'which':which},timeout=20000)
  def begin_drag(loc,delta=None,target=None):
   loc.evaluate("el=>el.scrollIntoView({block:'center',inline:'center'})")
   rect=page.locator('[data-overlay-stage]').bounding_box();b=loc.bounding_box()
   x=b['x']+b['width']/2;y=b['y']+b['height']/2
   end=target(rect,x,y) if target else (x+delta[0]*rect['width'],y+delta[1]*rect['height'])
   assert 0<x<width and 0<end[0]<width and 0<y<900 and 0<end[1]<900,(rect,b,end,width)
   if mobile:
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    for i in range(1,7):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+(end[0]-x)*i/6,'y':y+(end[1]-y)*i/6}]})
   else:
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(*end,steps=6)
   return rect
  def end_drag(cancel=False):
   if mobile:cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel' if cancel else 'touchEnd','touchPoints':[]})
   else:
    if cancel:page.keyboard.press('Escape')
    page.mouse.up()
   page.wait_for_timeout(120)
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor()
  e.get_by_label('Project',exact=True).fill('Canvas overlay proof');e.get_by_label('Project',exact=True).press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(base));tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 red-base.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Canvas aspect').select_option('16:9')
  e.get_by_label('Select local audio or images').set_input_files(str(picture));expect(e.get_by_role('button',name='Place at playhead color-board.png')).to_be_enabled(timeout=30000)
  seek(e,1000);e.get_by_role('button',name='Place at playhead color-board.png').click();expect(tl.get_by_role('button',name='Select overlay 1 color-board.png')).to_be_visible()
  ins=e.get_by_role('region',name='Clip inspector')
  ins.get_by_text('Crop source image',exact=True).click()
  ins.get_by_label('Crop image left percent').fill('50');ins.get_by_role('button',name='Apply image crop').click()
  before=project_json(e);original=before['overlays'][0]
  assert original['crop']['left']==.5 and original['startMs']==1000 and original['endMs']==3000
  # Crop leaves a square image; its contained bounding width equals output height * scale.
  body=e.get_by_role('button',name='Move image overlay color-board.png',exact=True);expect(body).to_be_visible(timeout=30000)
  b=body.bounding_box();stage=page.locator('[data-overlay-stage]').bounding_box();near(b['width']/stage['height'],.5,.035)
  seek(e,1500);pixel(.5,.5,'green')
  handle=e.get_by_role('button',name='Move selected image overlay handle')
  begin_drag(handle,(.30,.08));pixel(.80,.58,'green');pixel(.50,.50,'red')
  # Project buttons are locked during the transient gesture; cancellation can
  # never save an intermediate draft or append multiple history entries.
  expect(e.get_by_role('button',name='Undo',exact=True)).to_be_disabled()
  end_drag();after_move=project_json(e);m=after_move['overlays'][0]
  near(m['visual']['x'],.30);near(m['visual']['y'],.08);assert m['startMs']==original['startMs'] and m['endMs']==original['endMs'] and m['crop']==original['crop']
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==before
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)==after_move
  # Undo/redo deselects, so select the same layer and scrub inside again.
  tl.get_by_role('button',name='Select overlay 1 color-board.png').click();seek(e,1500)
  top=e.get_by_role('button',name='Resize image overlay top left handle')
  begin_drag(top,(-.045,-.06));end_drag()
  resized=project_json(e);assert resized['overlays'][0]['visual']['scale']>m['visual']['scale']+.04,resized
  rot=e.get_by_role('button',name='Rotate image overlay handle')
  def rotate_target(r,x,y):
   v=resized['overlays'][0]['visual'];cx=r['x']+r['width']*(.5+v['x']);cy=r['y']+r['height']*(.5+v['y'])
   dx=x-cx;dy=y-cy;angle=math.pi/5
   end=(cx+dx*math.cos(angle)-dy*math.sin(angle),cy+dx*math.sin(angle)+dy*math.cos(angle))
   if end[0]>=width-2:angle=-angle;end=(cx+dx*math.cos(angle)-dy*math.sin(angle),cy+dx*math.sin(angle)+dy*math.cos(angle))
   return end
  begin_drag(rot,target=rotate_target);end_drag();rotated=project_json(e);v=rotated['overlays'][0]['visual'];assert abs(v['rotation'])>=20,v
  # Cancellation uses pointercancel on touch, Escape with pointer held on desktop.
  handle=e.get_by_role('button',name='Move selected image overlay handle');begin_drag(handle,(-.16,0));end_drag(cancel=True);assert project_json(e)==rotated
  handle.focus();handle.press('ArrowLeft');nudged=project_json(e);near(nudged['overlays'][0]['visual']['x'],v['x']-.01,.002)
  e.get_by_role('button',name='Resize image overlay top left handle').focus();e.get_by_role('button',name='Resize image overlay top left handle').press('ArrowUp')
  kscaled=project_json(e);near(kscaled['overlays'][0]['visual']['scale'],v['scale']+.05,.002)
  e.get_by_role('button',name='Rotate image overlay handle').focus();e.get_by_role('button',name='Rotate image overlay handle').press('ArrowLeft')
  final=project_json(e);fv=final['overlays'][0]['visual'];near(fv['rotation'],v['rotation']-5,.2);assert final['overlays'][0]['crop']==original['crop'] and final['overlays'][0]['startMs']==1000 and final['overlays'][0]['endMs']==3000 and final['clips']==before['clips']
  seek(e,1500);pixel(.5+fv['x'],.5+fv['y'],'green');pixel(.10,.50,'red')
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click();g=enter()
  g.get_by_role('button',name='Open Canvas overlay proof',exact=True).click();e=editor()
  assert project_json(e)==final;seek(e,1500);pixel(.5+fv['x'],.5+fv['y'],'green')
  # Selecting a visible image on the composited monitor does not change time.
  unselected=e.get_by_role('button',name='Select image overlay on canvas color-board.png')
  unselected.click();expect(e.get_by_role('button',name='Rotate image overlay handle')).to_be_visible();expect(e.get_by_label('Timeline playhead')).to_have_value('1500')
  colors=None
  if EXPORT:
   ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
   dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=90000)
   out=root/f'overlay-canvas-{width}.webm'
   with page.expect_download() as d:dl.click()
   d.value.save_as(str(out));colors=[rgb(out,1.8,.5+fv['x'],.5+fv['y']),rgb(out,1.8,.1,.5)]
   assert colors[0][1]>170 and colors[0][0]<80 and colors[1][0]>170 and colors[1][1]<80,colors
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not unexpected and not errors,(unexpected,errors)
  assert hashes==[hashlib.sha256(x.read_bytes()).hexdigest() for x in (base,picture)]
  print(json.dumps({'width':width,'touch':mobile,'crop_geometry':True,'live_native_pixels':True,'single_undo_move':True,'direct_resize_rotate_cancel_keyboard':True,'persisted':final['overlays'][0],'native_export_rgb':colors,'no_network_overflow_or_source_changes':True}),flush=True);ctx.close()
 browser.close()
