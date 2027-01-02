"""Native Video Studio CC lane timing, pointer/touch, snapping, duplicate,
undo/save/reopen and encoded caption pixels. Synthetic local gray footage.
"""
import os,pathlib,tempfile,json,subprocess,hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4271')
WIDTHS=[int(x) for x in os.getenv('MEGAN_CAPTION_WIDTHS','1440,390').split(',')]
EXPORT=os.getenv('MEGAN_CAPTION_EXPORT','1')=='1'
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
def green_pixels(data,channels):return sum(1 for i in range(0,len(data),channels) if data[i+1]-data[i]>40 and data[i+1]-data[i+2]>40)
def decoded(path,t):
 data=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t/1000),'-i',str(path),'-frames:v','1','-vf','scale=320:180','-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'])
 assert len(data)==320*180*3,(t,len(data))
 return green_pixels(data,3)
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);base=root/'caption-neutral.webm'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=gray:s=320x180:r=24:d=6','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(base)],check=True)
 before=hashlib.sha256(base.read_bytes()).hexdigest()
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
   expect(e.get_by_label('Timeline playhead')).to_have_value(str(t));page.wait_for_timeout(200)
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'caption-timeline-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def drag(loc,ms,cancel=False):
   loc.evaluate("el=>el.scrollIntoView({inline:'center',block:'center'})");b=loc.bounding_box();row=page.locator('[data-caption-timeline-row]').bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2;delta=row['width']*ms/6000
   assert 0<x<width and 0<x+delta<width,(x,delta,width,b,row)
   if mobile:
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    for j in range(1,6):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+delta*j/5,'y':y}]})
    cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel' if cancel else 'touchEnd','touchPoints':[]})
   else:
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+delta,y,steps=5)
    if cancel:page.keyboard.press('Escape')
    page.mouse.up()
   page.wait_for_timeout(180)
  def add(cc,text,start,end):
   cc.get_by_role('button',name='New caption',exact=True).click();cc.get_by_label('Caption text').fill(text);cc.get_by_label('Caption start seconds').fill(str(start));cc.get_by_label('Caption end seconds').fill(str(end));cc.get_by_role('button',name='Add caption',exact=True).click()
  def stats(e,t):
   seek(e,t);raw=page.evaluate("""()=>{const canvas=document.querySelector('canvas[aria-label="Composited timeline frame"]'),c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d');x.drawImage(canvas,0,0,320,180);return [...x.getImageData(0,0,320,180).data]}""")
   return green_pixels(raw,4)
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor();e.get_by_label('Project',exact=True).fill('Caption timing proof');e.get_by_label('Project',exact=True).press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(base));expect(e.get_by_role('button',name='Select clip 1 caption-neutral.webm')).to_be_visible(timeout=30000);e.get_by_label('Canvas aspect').select_option('16:9')
  cc=e.get_by_role('region',name='Caption editor');add(cc,'Styled cue',.5,1.3);add(cc,'Other cue',3,4)
  track=e.get_by_role('group',name='Caption timeline track')
  first=track.get_by_role('button',name='Select caption 1 Styled cue',exact=True);first.click()
  cc.get_by_text('Caption style & animation',exact=True).click();cc.get_by_label('Caption background',exact=True).fill('#00ff00')
  cc.get_by_label('Caption background opacity').fill('1');cc.get_by_label('Caption placement').select_option('center')
  before_move=project_json(e)
  seek(e,1500);drag(first,970)
  moved=project_json(e);assert moved['captions'][0]['startMs']==1500 and moved['captions'][0]['endMs']==2300,moved['captions']
  assert moved['captions'][0]['style']==before_move['captions'][0]['style']
  expect(cc.get_by_label('Caption start seconds')).to_have_value('1.5')
  drag(first,300,cancel=True);assert project_json(e)==moved
  # Keyboard is exact; pointer snapping and trimming preserve one history entry.
  first.focus();first.press('ArrowRight');nudged=project_json(e);assert nudged['captions'][0]['startMs']==1550
  end=track.get_by_role('button',name='Trim caption end handle',exact=True);drag(end,300);trimmed=project_json(e)
  assert abs(trimmed['captions'][0]['endMs']-2650)<=25 and trimmed['captions'][0]['startMs']==1550,trimmed['captions']
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==nudged
  expect(cc.get_by_label('Caption end seconds')).to_have_value('2.35')
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)==trimmed
  cc.get_by_role('button',name='Duplicate caption',exact=True).click();duplicated=project_json(e)
  dup=duplicated['captions'][2];assert dup['text']=='Styled cue' and dup['startMs']==4000 and dup['endMs']==4000+trimmed['captions'][0]['endMs']-1550
  assert dup['style']==trimmed['captions'][0]['style'] and dup['id']!=trimmed['captions'][0]['id']
  # Delete on the caption lane must never delete the selected V1 clip.
  duplicate_button=track.get_by_role('button',name='Select caption 3 Styled cue',exact=True);duplicate_button.focus();duplicate_button.press('Delete')
  assert project_json(e)==trimmed
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==duplicated
  sample_times=[250,1800,2800,3500,4300,5500];preview=[stats(e,t) for t in sample_times]
  assert preview[0]==0 and preview[1]>100 and preview[2]==0 and preview[3]==0 and preview[4]>100 and preview[5]==0,preview
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click();g=enter();g.get_by_role('button',name='Open Caption timing proof',exact=True).click();e=editor()
  assert project_json(e)==duplicated
  rendered=None
  if EXPORT:
   ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
   dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=90000)
   out=root/f'caption-timing-export-{width}.webm'
   with page.expect_download() as d:dl.click()
   d.value.save_as(str(out));rendered=[decoded(out,t) for t in sample_times]
   assert rendered[0]<20 and rendered[1]>100 and rendered[2]<20 and rendered[3]<20 and rendered[4]>100 and rendered[5]<20,rendered
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth') and not outside and not errors,(outside,errors)
  assert hashlib.sha256(base.read_bytes()).hexdigest()==before
  print(json.dumps({'width':width,'touch':mobile,'snapping':True,'cancel':True,'trim':True,'undo_redo':True,'duplicated_style':dup['style'],'delete_caption_only':True,'persisted':True,'preview_green':preview,'encoded_green':rendered,'no_remote_or_source_mutation':True}),flush=True);ctx.close()
 browser.close()
