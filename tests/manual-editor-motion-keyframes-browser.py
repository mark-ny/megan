"""Actual /video native motion authoring for video and overlay, Blood WASM,
touch/mouse key at playhead, save/reopen and actual encoded frame samples.
Synthetic local visuals only. Disable native recording when resource-sharing.
"""
import os,tempfile,pathlib,json,subprocess,hashlib,re
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4271')
WIDTHS=[int(x) for x in os.getenv('MEGAN_MOTION_WIDTHS','1440,390').split(',')]
EXPORT=os.getenv('MEGAN_MOTION_EXPORT','1')=='1'
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
def rgb(path,t,x,y):
 vf=f'crop=2:2:floor(iw*{x}/2)*2:floor(ih*{y}/2)*2'
 data=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t),'-i',str(path),'-frames:v','1','-vf',vf,'-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'])
 assert len(data)==12,len(data);return [round(sum(data[i::3])/4) for i in range(3)]
def near(a,b,tol=.04):assert abs(a-b)<=tol,(a,b)
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);base=root/'motion-red.webm';picture=root/'motion-green.png'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=6','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(base)],check=True)
 Image.new('RGB',(80,80),(0,255,0)).save(picture)
 hashes=[hashlib.sha256(x.read_bytes()).hexdigest() for x in (base,picture)]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  mobile=width<500;ctx=browser.new_context(viewport={'width':width,'height':900},has_touch=mobile,accept_downloads=True,reduced_motion='reduce');outside=[];errors=[];wasm=[]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):outside.append(r.request.url);return r.abort()
   if u.path=='/creative-blood-v0.0.30.wasm':wasm.append(u.path)
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):outside.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',routes);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());cdp=ctx.new_cdp_session(page)
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000);page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click();g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  def editor():return page.get_by_role('region',name='Manual video editor')
  def seek(e,t):
   e.get_by_label('Timeline playhead').evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",t)
   expect(e.get_by_label('Timeline playhead')).to_have_value(str(t))
  def keys(e):return e.get_by_role('region',name='Motion keyframes')
  def add_key(e,t,values,easing=None,change_time=None):
   seek(e,t);panel=keys(e);panel.get_by_role('button',name='Add keyframe at playhead').click()
   expect(panel.get_by_label('Motion keyframe time seconds')).to_have_value(str(t/1000).rstrip('0').rstrip('.') if t%1000 else str(t//1000),timeout=30000)
   for field,value in values.items():panel.get_by_label('Motion keyframe '+field).fill(str(value))
   if easing:panel.get_by_label('Motion keyframe easing').select_option(easing)
   if change_time is not None:panel.get_by_label('Motion keyframe time seconds').fill(str(change_time))
   panel.get_by_role('button',name='Apply keyframe settings').click()
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'motion-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def sample(x,y,kind):
   page.get_by_role('region',name='Preview monitor').scroll_into_view_if_needed()
   page.wait_for_function("""({x,y,kind})=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=c.getContext('2d').getImageData(c.width*x|0,c.height*y|0,1,1).data;return kind==='green'?v[1]>120&&v[2]<70&&v[1]>v[0]:kind==='black'?Math.max(v[0],v[1],v[2])<65:v[0]>135&&v[1]<70}""",arg={'x':x,'y':y,'kind':kind},timeout=20000)
   return page.evaluate("""({x,y})=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');return [...c.getContext('2d').getImageData(c.width*x|0,c.height*y|0,1,1).data].slice(0,3)}""",{'x':x,'y':y})
  def drag(loc,dx,dy):
   loc.evaluate("el=>el.scrollIntoView({block:'center',inline:'center'})");r=page.locator('[data-overlay-stage]').bounding_box();b=loc.bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2
   ex=x+dx*r['width'];ey=y+dy*r['height'];assert 0<ex<width and 0<ey<900,(r,b,ex,ey)
   if mobile:
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    for j in range(1,7):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+(ex-x)*j/6,'y':y+(ey-y)*j/6}]})
    cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
   else:page.mouse.move(x,y);page.mouse.down();page.mouse.move(ex,ey,steps=6);page.mouse.up()
   page.wait_for_timeout(150)
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor()
  e.get_by_label('Project',exact=True).fill('Motion proof');e.get_by_label('Project',exact=True).press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(base));tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 motion-red.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Canvas aspect').select_option('16:9')
  expect(keys(e).get_by_text('Curve engine: Blood WASM · verified',exact=True)).to_be_visible(timeout=30000)
  add_key(e,0,{'horizontal position':0,'scale':1,'rotation':0,'opacity':1},'ease-in-out')
  add_key(e,4000,{'horizontal position':.28,'scale':.65,'rotation':20,'opacity':.8},'linear',4.5)
  clip_project=project_json(e);clipkeys=clip_project['clips'][0]['motionKeys']
  assert [k['at'] for k in clipkeys]==[0,750000] and clipkeys[0]['easing']=='ease-in-out' and clipkeys[1]['rotation']==20 and clipkeys[1]['opacity']==.8
  seek(e,300);sample(.05,.1,'red');seek(e,2250);sample(.05,.1,'black');seek(e,4500);sample(.78,.5,'red')
  # Independent image keys use the same output-time curve, not the clip clock.
  seek(e,0);e.get_by_label('Select local audio or images').set_input_files(str(picture));expect(e.get_by_role('button',name='Place at playhead motion-green.png')).to_be_enabled(timeout=30000);e.get_by_role('button',name='Place at playhead motion-green.png').click()
  e.get_by_role('button',name='Fill video duration').click()
  add_key(e,0,{'horizontal position':-.25,'vertical position':.25,'scale':.35,'rotation':0,'opacity':1},'linear')
  add_key(e,4500,{'horizontal position':.20,'vertical position':-.20,'scale':.7,'rotation':45,'opacity':.7},'linear')
  p0=project_json(e);assert len(p0['overlays'][0]['motionKeys'])==2
  seek(e,2250);sample(.475,.525,'green')
  # Moving the actual animated image authors a key at this playhead, without
  # modifying the two existing endpoints or its independent time span.
  drag(e.get_by_role('button',name='Move selected image overlay handle'),.06,0)
  p1=project_json(e);okeys=p1['overlays'][0]['motionKeys'];assert len(okeys)==3 and okeys[1]['at']==375000
  near(okeys[1]['x'],.035);near(okeys[1]['y'],.025);near(okeys[1]['rotation'],22.5,.1);near(okeys[1]['opacity'],.85,.02)
  assert okeys[0]==p0['overlays'][0]['motionKeys'][0] and okeys[2]==p0['overlays'][0]['motionKeys'][1]
  assert p1['overlays'][0]['startMs']==0 and p1['overlays'][0]['endMs']==6000 and p1['clips']==p0['clips']
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==p0
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)==p1
  check=[(300,.05,.1,'red'),(2250,.05,.1,'black'),(500,.25,.75,'green'),(2250,.5+okeys[1]['x'],.5+okeys[1]['y'],'green'),(4700,.7,.3,'green')]
  pixels=[]
  for t,x,y,k in check:seek(e,t);pixels.append(sample(x,y,k))
  assert pixels[3][1]<245 and pixels[4][1]<225,(pixels[3],pixels[4])
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click();g=enter()
  g.get_by_role('button',name='Open Motion proof',exact=True).click();e=editor();assert project_json(e)==p1
  # Real persisted animated frame after refresh, actual local WASM loaded.
  seek(e,2250);sample(.5+okeys[1]['x'],.5+okeys[1]['y'],'green')
  rendered=None
  if EXPORT:
   ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
   dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=90000)
   out=root/f'motion-render-{width}.webm'
   with page.expect_download() as d:dl.click()
   d.value.save_as(str(out));rendered=[rgb(out,t/1000,x,y) for t,x,y,_ in check]
   for color,expected in zip(rendered,pixels):
    assert max(abs(a-b) for a,b in zip(color,expected))<75,(color,expected,rendered,pixels)
  assert wasm and page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not outside and not errors,(outside,errors)
  assert hashes==[hashlib.sha256(x.read_bytes()).hexdigest() for x in (base,picture)]
  print(json.dumps({'width':width,'touch':mobile,'blood_wasm':wasm,'video_keys':clipkeys,'overlay_keys':okeys,'preview_pixels':pixels,'export_pixels':rendered,'single_undo_direct_key':True,'persisted':True,'no_external_or_changed_sources':True}),flush=True);ctx.close()
 browser.close()
