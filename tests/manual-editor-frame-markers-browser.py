"""Native output-frame step and persistent marker proof: source trim/rate, clip boundary, undo/redo and local export. Synthetic footage only.
"""
import os,pathlib,tempfile,json,subprocess,hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4271')
WIDTHS=[int(x) for x in os.getenv('MEGAN_FRAME_MARKER_WIDTHS','1440,390').split(',')]
EXPORT=os.getenv('MEGAN_FRAME_MARKER_EXPORT','1')=='1'
DEST=pathlib.Path(os.getenv('MEGAN_FRAME_MARKER_PROOF_DIR','/tmp/megan-frame-markers-proof'));DEST.mkdir(parents=True,exist_ok=True)
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
def rgb(path,t):
 data=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t/1000),'-i',str(path),'-frames:v','1','-vf','crop=2:2:320:180','-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'])
 assert len(data)==12,(t,len(data))
 return [round(sum(data[i::3])/4) for i in range(3)]
def color(px,kind):
 channel={'red':0,'green':1,'blue':2}[kind]
 return px[channel]>100 and all(px[channel]>px[i]+70 for i in range(3) if i!=channel)
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);first=root/'red-green.webm';second=root/'blue.webm'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=lime:s=320x180:r=24:d=3','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(first)],check=True)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=3','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(second)],check=True)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in (first,second)]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  mobile=width<500;ctx=browser.new_context(viewport={'width':width,'height':900},has_touch=mobile,accept_downloads=True,reduced_motion='reduce');outside=[];errors=[]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):outside.append(r.request.url);return r.abort()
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
   expect(e.get_by_label('Timeline playhead')).to_have_value(str(t));page.wait_for_timeout(230)
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'primary-trim-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def drag(e,loc,ms,cancel=False):
   loc.evaluate("el=>el.scrollIntoView({inline:'center',block:'center'})");b=loc.bounding_box();row=page.locator('[data-primary-clip-row]').bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2
   duration=float(e.get_by_label('Timeline playhead').get_attribute('max'));delta=row['width']*ms/duration
   assert 0<x<width and 0<x+delta<width,(x,delta,width,b,row)
   if mobile:
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    for j in range(1,6):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+delta*j/5,'y':y}]})
    cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel' if cancel else 'touchEnd','touchPoints':[]})
   else:
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+delta,y,steps=5)
    if cancel:page.keyboard.press('Escape')
    page.mouse.up()
   page.wait_for_timeout(150)
  def sample(e,t,name):
   seek(e,t)
   page.wait_for_function("""name=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]'),rgb=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data,i={red:0,green:1,blue:2}[name];return rgb[i]>100&&[0,1,2].filter(j=>j!==i).every(j=>rgb[i]>rgb[j]+70)}""",arg=name,timeout=15000)
   return page.evaluate("""()=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');return [...c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data].slice(0,3)}""")
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor();e.get_by_label('Project',exact=True).fill('Primary trim proof');e.get_by_label('Project',exact=True).press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(first));expect(e.get_by_role('button',name='Select clip 1 red-green.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Select local videos').set_input_files(str(second));expect(e.get_by_role('button',name='Select clip 2 blue.webm')).to_be_visible(timeout=30000)
  e.get_by_label('Canvas aspect').select_option('16:9');tl=e.get_by_role('region',name='Sequence timeline')
  tl.get_by_role('button',name='Select clip 1 red-green.webm').click()
  e.get_by_label('Trim start seconds').fill('0.5');e.get_by_label('Trim end seconds').fill('2.5');e.get_by_role('button',name='Apply trim').click(); e.get_by_label('Clip speed',exact=True).select_option('2')
  baseline=project_json(e);assert baseline['clips'][0]['speed']==2 and 'markers' not in baseline
  def activate(button):
   if mobile:button.tap()
   else:button.click()
  frame=e.locator('[data-output-frame-position]');prev=e.get_by_role('button',name='Previous output frame');nxt=e.get_by_role('button',name='Next output frame')
  def frame_check(index,color_name):
   expect(frame).to_have_attribute('data-output-frame-position',str(index))
   page.wait_for_function("""name=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]'),rgb=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data,i={red:0,green:1,blue:2}[name];return rgb[i]>100&&[0,1,2].filter(j=>j!==i).every(j=>rgb[i]>rgb[j]+70)}""",arg=color_name,timeout=15000)
  seek(e,200);activate(nxt);frame_check(5,'red');activate(nxt);frame_check(6,'green');activate(prev);frame_check(5,'red')
  # Keyboard steps the same authored 24fps grid; exact grid survives reversible marker edit.
  prev.focus();prev.press('ArrowRight');frame_check(6,'green')
  markers=e.get_by_role('region',name='Timeline markers');markers.get_by_label('Marker label').fill('Color cut')
  activate(markers.get_by_role('button',name='Add marker at playhead'))
  marked=project_json(e);assert marked['markers'][0]['atUs']==250000 and marked['markers'][0]['label']=='Color cut'
  seek(e,980);activate(nxt);frame_check(24,'blue');activate(prev);frame_check(23,'green')
  lane=e.get_by_label('Timeline marker lane')
  activate(lane.get_by_role('button',name='Seek marker Color cut at 0.250s'));frame_check(6,'green')
  lane.screenshot(path=str(DEST/f'marker-lane-{width}.png')); markers.screenshot(path=str(DEST/f'marker-list-{width}.png')); (DEST/f'project-{width}.json').write_text(json.dumps(marked,indent=2))
  activate(markers.get_by_role('button',name='Delete marker Color cut at 0.250s'));assert project_json(e)['markers']==[]
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==marked
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)['markers']==[]
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==marked
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click();g=enter();g.get_by_role('button',name='Open Primary trim proof',exact=True).click();e=editor();assert project_json(e)==marked
  markers=e.get_by_role('region',name='Timeline markers');activate(markers.get_by_role('button',name='Jump to Color cut at 0.250s'));frame_check(6,'green')
  checks=[(125,'red'),(500,'green'),(1250,'blue')]
  rendered=None
  if EXPORT:
   ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
   dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=90000)
   out=DEST/f'frame-markers-export-{width}.webm'
   with page.expect_download() as d:dl.click()
   d.value.save_as(str(out));rendered=[rgb(out,t) for t,_ in checks]
   assert all(color(px,k) for px,(_,k) in zip(rendered,checks)),rendered
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth') and not outside and not errors,(outside,errors)
  assert hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in (first,second)]
  print(json.dumps({'width':width,'touch':mobile,'output_frame_steps':True,'trim_rate_and_boundary_pixels':True,'keyboard_step':True,'undo_redo':True,'markers':marked['markers'],'encoded':rendered,'persisted':True,'no_remote_or_source_mutation':True}),flush=True);ctx.close()
 browser.close()
