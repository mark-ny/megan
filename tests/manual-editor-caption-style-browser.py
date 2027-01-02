"""Actual /video title authoring, Blood WASM, canvas pixels, undo, save/reopen,
and verified encoded frames. Synthetic gray source only. No remote provider.
"""
import os,pathlib,tempfile,json,subprocess,hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4271')
WIDTHS=[int(x) for x in os.getenv('MEGAN_TITLE_WIDTHS','1440,390').split(',')]
EXPORT=os.getenv('MEGAN_TITLE_EXPORT','1')=='1'
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
# High chroma green panel separates it from neutral footage; track position/
# extent and channel gain from actual rendered/decoded frames.
def statistics(data,w,h,channels=3):
 count=sx=sy=green=0
 for i in range(0,len(data),channels):
  r,g,b=data[i:i+3]
  if g-r>30 and g-b>30:
   j=i//channels;count+=1;sx+=j%w;sy+=j//w;green+=g
 return {'count':count,'x':sx/max(count,1)/w,'y':sy/max(count,1)/h,'green':green/max(count,1)}
def decoded(path,t):
 data=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t/1000),'-i',str(path),'-frames:v','1','-vf','scale=320:180','-pix_fmt','rgb24','-threads','1','-f','rawvideo','-'])
 assert len(data)==320*180*3
 return statistics(data,320,180)
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);base=root/'title-neutral.webm'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=gray:s=320x180:r=24:d=4','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(base)],check=True)
 before=hashlib.sha256(base.read_bytes()).hexdigest()
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  ctx=browser.new_context(viewport={'width':width,'height':900},has_touch=width<500,accept_downloads=True,reduced_motion='reduce');outside=[];errors=[];wasm=[]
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
  ctx.route('**/*',routes);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000);page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click();g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  def editor():return page.get_by_role('region',name='Manual video editor')
  def seek(e,t):
   e.get_by_label('Timeline playhead').evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",t)
   expect(e.get_by_label('Timeline playhead')).to_have_value(str(t));page.wait_for_timeout(230)
  def set_range(e,label,v):
   e.get_by_label(label,exact=True).evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",v)
   expect(e.get_by_label(label,exact=True)).to_have_value(str(v))
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'title-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def stats():
   raw=page.evaluate("""()=>{const canvas=document.querySelector('canvas[aria-label="Composited timeline frame"]'),c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d');x.drawImage(canvas,0,0,320,180);return [...x.getImageData(0,0,320,180).data]}""")
   return statistics(raw,320,180,4)
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor();e.get_by_label('Project',exact=True).fill('Caption proof');e.get_by_label('Project',exact=True).press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(base));expect(e.get_by_role('button',name='Select clip 1 title-neutral.webm')).to_be_visible(timeout=30000);e.get_by_label('Canvas aspect').select_option('16:9')
  cc=e.get_by_role('region',name='Caption editor');cc.get_by_label('Caption text').fill('MOTION TITLE');cc.get_by_label('Caption start seconds').fill('0.5');cc.get_by_label('Caption end seconds').fill('3.5');cc.get_by_role('button',name='Add caption',exact=True).click()
  cc.get_by_role('button',name='MOTION TITLE',exact=False).first.click();cc.get_by_text('Caption style & animation',exact=True).click()
  expect(cc.get_by_text('Curve engine:',exact=False)).to_contain_text('Blood WASM verified',timeout=30000)
  legacy=project_json(e)
  cc.get_by_label('Caption style preset').select_option('title');cc.get_by_role('button',name='Apply caption preset').click()
  styled=project_json(e);assert styled['captions'][0]['style']['enter']=='pop' and styled['captions'][0]['style']['fontWeight']==900
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==legacy
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)==styled
  cc.get_by_label('Caption font family').select_option('mono');cc.get_by_label('Caption font weight').select_option('700');cc.get_by_label('Caption alignment').select_option('left')
  cc.get_by_label('Caption placement').select_option('center');set_range(cc,'Caption horizontal offset',-1);set_range(cc,'Caption vertical offset',0)
  cc.get_by_label('Caption background',exact=True).fill('#00ff00');set_range(cc,'Caption background opacity',1);set_range(cc,'Caption text opacity',.8)
  cc.get_by_label('Caption outline color').fill('#0000ff');set_range(cc,'Caption outline width',.08)
  cc.get_by_label('Caption entry animation').select_option('slide-right');cc.get_by_label('Caption exit animation').select_option('pop')
  cc.get_by_label('Caption animation easing').select_option('linear');set_range(cc,'Caption animation duration',1000)
  prepared=project_json(e);s=prepared['captions'][0]['style']
  assert s['fontFamily']=='mono' and s['align']=='left' and s['background']=='#00ff00' and s['outlineWidth']==.08 and s['offsetX']==-1 and s['exit']=='pop',s
  # Preview at midpoint is a real seek into the existing edited cue.
  cc.get_by_role('button',name='Preview caption at midpoint').click();expect(e.get_by_label('Timeline playhead')).to_have_value('2000')
  page.wait_for_timeout(300);mid=stats();assert mid['count']>500 and mid['x']<.45 and mid['green']>180,mid
  preview=[]
  for t in [250,650,1100,2000,2850,3250,3750]:seek(e,t);preview.append(stats())
  assert preview[0]['count']==0 and preview[-1]['count']==0,preview
  assert 50<preview[1]['count'] and preview[1]['green']<preview[3]['green']-30,preview
  assert preview[2]['x']<preview[3]['x'] and preview[2]['green']<preview[3]['green'],preview
  assert preview[5]['count']<preview[3]['count']*.9,preview
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click();g=enter();g.get_by_role('button',name='Open Caption proof',exact=True).click();e=editor();assert project_json(e)==prepared
  seek(e,2000);reopened=stats();assert abs(reopened['count']-mid['count'])<20,(reopened,mid)
  rendered=None
  if EXPORT:
   ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
   dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=90000)
   out=root/f'caption-export-{width}.webm'
   with page.expect_download() as d:dl.click()
   d.value.save_as(str(out));rendered=[decoded(out,t) for t in [250,650,1100,2000,2850,3250,3750]]
   assert rendered[0]['count']<100 and rendered[-1]['count']<100,rendered
   assert rendered[3]['count']>500 and abs(rendered[3]['x']-preview[3]['x'])<.07 and rendered[5]['count']<rendered[3]['count']*.95,rendered
  assert wasm and page.evaluate('document.documentElement.scrollWidth<=innerWidth') and not outside and not errors,(outside,errors)
  assert hashlib.sha256(base.read_bytes()).hexdigest()==before
  print(json.dumps({'width':width,'blood_wasm':wasm,'style':s,'preview':preview,'encoded':rendered,'undo_redo':True,'persisted':True,'no_external_or_source_change':True}),flush=True);ctx.close()
 browser.close()
