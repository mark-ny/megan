"""Actual V1 direct ripple trim, pointer/touch, snapping, keyboard, cancellation,
undo and native export. Synthetic local red/green source + blue footage only.
"""
import os,pathlib,tempfile,json,subprocess,hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4271')
WIDTHS=[int(x) for x in os.getenv('MEGAN_PRIMARY_TRIM_WIDTHS','1440,390').split(',')]
EXPORT=os.getenv('MEGAN_PRIMARY_TRIM_EXPORT','1')=='1'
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
  # Keep first clip selected, inspect actual cue and start a direct source trim.
  tl.get_by_role('button',name='Select clip 1 red-green.webm').click();baseline=project_json(e);assert len(baseline['clips'])==2
  sample(e,250,'red');seek(e,1000)
  start=tl.get_by_role('button',name='Trim video start handle',exact=True);drag(e,start,970)
  trimmed=project_json(e);assert trimmed['clips'][0]['inMs']==1000 and trimmed['clips'][0]['outMs']==4000 and trimmed['clips'][1]==baseline['clips'][1],trimmed
  expect(e.get_by_label('Trim start seconds')).to_have_value('1')
  drag(e,start,250,cancel=True);assert project_json(e)==trimmed
  # Actual source start is 1s; original red frames have been removed.
  sample(e,200,'green')
  end=tl.get_by_role('button',name='Trim video end handle',exact=True)
  end.focus();end.press('ArrowLeft');nudged=project_json(e);assert nudged['clips'][0]['outMs']==3950
  drag(e,end,-450);final=project_json(e);assert abs(final['clips'][0]['outMs']-3500)<=25 and final['clips'][0]['inMs']==1000,final
  assert final['clips'][1]==baseline['clips'][1]
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==nudged
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)==final
  # Existing clip order buttons unaffected; desktop native reorder body remains.
  if not mobile:
   c1=tl.get_by_role('button',name='Select clip 1 red-green.webm');c2=tl.get_by_role('button',name='Select clip 2 blue.webm');b=c2.bounding_box()
   c1.drag_to(c2,target_position={'x':b['width']*.75,'y':b['height']/2});reordered=project_json(e);assert reordered['clips']==list(reversed(final['clips'])),reordered
   e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==final
  checks=[(250,'green'),(2000,'green'),(2800,'blue'),(5000,'blue')]
  preview=[sample(e,t,k) for t,k in checks]
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click();g=enter();g.get_by_role('button',name='Open Primary trim proof',exact=True).click();e=editor();assert project_json(e)==final
  rendered=None
  if EXPORT:
   ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
   dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=90000)
   out=root/f'primary-trim-export-{width}.webm'
   with page.expect_download() as d:dl.click()
   d.value.save_as(str(out));rendered=[rgb(out,t) for t,_ in checks]
   assert all(color(px,k) for px,(_,k) in zip(rendered,checks)),rendered
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth') and not outside and not errors,(outside,errors)
  assert hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in (first,second)]
  print(json.dumps({'width':width,'touch':mobile,'snap':True,'cancel':True,'keyboard_trim':True,'undo_redo':True,'source_trim_and_ripple':final['clips'],'preview':preview,'encoded':rendered,'persisted':True,'no_remote_or_source_mutation':True}),flush=True);ctx.close()
 browser.close()
