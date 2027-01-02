"""Actual /video guided template flow: saved original recipe, ordered user media,
render-before-apply, crop change invalidation, export, device/account isolation.
Synthetic visuals only. No provider keys, no original template footage or music.
"""
import os, tempfile, pathlib, json, subprocess, hashlib, base64,re
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4261')
WIDTHS=[int(x) for x in os.getenv('MEGAN_GUIDED_WIDTHS','1440,390').split(',')]
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
def run(*args):subprocess.run(['ffmpeg','-v','error','-y',*map(str,args)],check=True)
def color(path,c,d):run('-f','lavfi','-i',f'color=c={c}:s=320x180:r=24:d={d}','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',path)
def samples(path,times,edge=False):
 frames=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',str(path)]))['frames']
 stamps=[float(x['best_effort_timestamp_time']) for x in frames if 'best_effort_timestamp_time' in x]
 vf='crop=2:2:10:(ih-2)/2' if edge else 'crop=2:2:(iw-2)/2:(ih-2)/2'
 data=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-map','0:v:0','-vf',vf,'-pix_fmt','rgb24','-fps_mode','passthrough','-threads','1','-f','rawvideo','-'])
 assert len(stamps)==len(data)//12 and stamps,(len(stamps),len(data))
 out=[]
 for t in times:
  i=max((j for j,s in enumerate(stamps) if s<=t),default=0);raw=data[i*12:i*12+12];out.append([round(sum(raw[k::3])/4) for k in range(3)])
 assert stamps[-1]>=3.2,(stamps[-1],len(stamps))
 return out,stamps[-1]
def assert_colors(colors):
 assert colors[0][1]>170 and colors[0][0]<80 and min(colors[1])>140 and colors[2][2]>170 and colors[2][0]<80 and min(colors[3][:2])>170 and colors[3][2]<80,colors

with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);prior=root/'private-prior.webm';blue=root/'private-blue.webm';green=root/'private-green.png';yellow=root/'private-yellow.png'
 color(prior,'purple',2);color(blue,'blue',2);Image.new('RGB',(160,90),(0,255,0)).save(green);Image.new('RGB',(90,160),(255,255,0)).save(yellow)
 files=[prior,blue,green,yellow];hashes=[hashlib.sha256(x.read_bytes()).hexdigest() for x in files]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  ctx=browser.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce');errors=[];outside=[];account=[ACCOUNT]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):outside.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':account[0],'email':'fixture@example.invalid'},'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):outside.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',routes);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000);page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000);page.get_by_role('button',name='Manual edit',exact=True).click()
   g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  def editor():return page.get_by_role('region',name='Manual video editor')
  def open_templates(e):
   box=e.locator('details[aria-label="Reference template extractor"]')
   if not box.evaluate('(el)=>el.open'):box.locator('summary').first.click()
   return box
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'guided-project-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def render_preview(box,filename):
   start=box.get_by_role('button',name='Preview actual edit',exact=True);start.click()
   v=box.get_by_label('Actual rendered template preview')
   transient=box.get_by_text(re.compile(r'^(Local playback (could not stay synchronized with the selected trim|fell behind the edit timeline|stalled)|Recorded video did not (produce valid decoded playback frames|complete valid decoded playback)|Recorded duration \()'))
   expect(v.or_(transient).first).to_be_visible(timeout=120000)
   if transient.is_visible():
    # An explicit user retry is logged, separate from the app's one bounded
    # internal retry; do not report a success unless native preview verifies.
    print(json.dumps({'width':width,'explicit_preview_retry':transient.inner_text(),'after_app_bounded_retry':True}),flush=True)
    start.click()
   expect(v).to_be_visible(timeout=120000)
   page.wait_for_function("""()=>{const v=document.querySelector('video[aria-label="Actual rendered template preview"]');return v&&v.readyState>=2&&v.videoWidth>0}""",timeout=15000)
   data=v.evaluate("""async v=>{const b=await (await fetch(v.src)).arrayBuffer();const a=new Uint8Array(b);let s='';for(let i=0;i<a.length;i+=0x8000)s+=String.fromCharCode(...a.subarray(i,i+0x8000));return btoa(s)}""")
   filename.write_bytes(base64.b64decode(data));return filename
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor()
  e.get_by_label('Project',exact=True).fill('Prior work');e.get_by_label('Project',exact=True).press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(prior));tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 private-prior.webm')).to_be_visible(timeout=30000)
  before=project_json(e);box=open_templates(e)
  expect(box.get_by_role('button',name='Use template Pulse reveal')).to_be_visible()
  # Original synthetic illustration is visibly rendered/animated via the native style functions.
  demo=box.get_by_label('Pulse reveal synthetic style demo')
  box.get_by_role('button',name='Play demo Pulse reveal').click()
  first_demo=demo.evaluate('c=>c.toDataURL()')
  page.wait_for_function("before=>document.querySelector('canvas[aria-label=\"Pulse reveal synthetic style demo\"]').toDataURL()!==before",arg=first_demo,timeout=5000)
  box.get_by_role('button',name='Stop demo Pulse reveal').click()
  box.get_by_role('button',name='Use template Pulse reveal').click()
  expect(box.get_by_text('ORIGINAL MEGAN RECIPE',exact=True)).to_be_visible()
  expect(box.get_by_text('0/3 slots filled',exact=True).first).to_be_visible()
  box.get_by_label('Template name').fill('My Pulse recipe')
  box.get_by_label('Template aspect').select_option('16:9')
  box.locator('details').nth(1).locator('summary').click()
  box.get_by_label('shot-02 transition in').select_option('fade-white')
  box.get_by_label('shot-02 transition length').fill('400');box.get_by_label('shot-02 effect intensity').fill('1')
  box.get_by_role('button',name='Save recipe',exact=True).click()
  expect(box.get_by_role('button',name='Update saved recipe')).to_be_visible()
  box.get_by_label('Import replacement photos or videos').set_input_files([str(green),str(blue),str(yellow)])
  expect(box.get_by_text('3/3 slots filled',exact=True).first).to_be_visible(timeout=30000)
  vals=[box.get_by_label(f'shot-{i:02d} replacement footage').locator('option:checked').inner_text() for i in (1,2,3)]
  assert [v.split(' (')[0] for v in vals]==[green.name,blue.name,yellow.name],vals
  assert project_json(e)==before
  preview1=render_preview(box,root/f'preview1-{width}.webm');pix1,last1=samples(preview1,[.65,1.10,1.7,3.0]);assert_colors(pix1)
  assert project_json(e)==before
  expect(e.get_by_role('button',name=re.compile(r'^Append Still from '))).to_have_count(0)
  # Framing changes invalidate the actual old preview; a new preview reflects the crop.
  box.locator('details').nth(2).locator('summary').click()
  box.get_by_label('shot-03 crop fit').select_option('contain')
  expect(box.get_by_label('Actual rendered template preview')).to_have_count(0)
  preview2=render_preview(box,root/f'preview2-{width}.webm');pix2,last2=samples(preview2,[.65,1.10,1.7,3.0]);assert_colors(pix2)
  edge,_=samples(preview2,[3.0],True);assert max(edge[0])<70,edge
  assert project_json(e)==before
  box.get_by_role('button',name='Apply template to timeline').click()
  expect(tl.get_by_role('button',name='Select clip 2 private-blue.webm')).to_be_visible(timeout=30000)
  after=project_json(e);assert len(after['clips'])==3 and after['clips'][2]['visual']['fit']=='contain'
  expect(e.get_by_role('button',name=re.compile(r'^Append Still from '))).to_have_count(2)
  expect(box.get_by_label('Actual rendered template preview')).to_have_count(0)
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==before
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)==after
  ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
  dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=90000)
  out=root/f'guided-export-{width}.webm'
  with page.expect_download() as d:dl.click()
  d.value.save_as(out);pix3,last3=samples(out,[.65,1.10,1.7,3.0]);assert_colors(pix3);edge3,_=samples(out,[3.0],True);assert max(edge3[0])<70
  # Recipe data is independent from project media, survives a page refresh
  # and can be used in a new project with new empty slots.
  key='megan.manual.templates.v1.account:'+ACCOUNT
  raw=page.evaluate('(key)=>localStorage.getItem(key)',key);assert raw and all(f.name not in raw for f in files) and 'assetId' not in raw and 'blob:' not in raw
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click();g=enter()
  expect(g.get_by_role('button',name='Open My Pulse recipe')).to_be_visible(timeout=30000)
  g.get_by_role('button',name='New project',exact=True).click();e=editor();box=open_templates(e)
  expect(box.get_by_role('button',name='Use saved template My Pulse recipe')).to_be_visible()
  box.get_by_role('button',name='Use saved template My Pulse recipe').click()
  expect(box.get_by_label('Template name')).to_have_value('My Pulse recipe')
  expect(box.get_by_text('0/3 slots filled',exact=True).first).to_be_visible()
  expect(box.get_by_role('button',name='Preview actual edit')).to_be_disabled()
  expect(box.get_by_label('Actual rendered template preview')).to_have_count(0)
  assert project_json(e)['clips']==[]
  account[0]='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor();box=open_templates(e)
  expect(box.get_by_role('button',name='Use saved template My Pulse recipe')).to_have_count(0)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not errors and not outside,(errors,outside)
  assert hashes==[hashlib.sha256(x.read_bytes()).hexdigest() for x in files]
  print(json.dumps({'width':width,'preview_rgb':pix1,'new_preview_rgb':pix2,'actual_export_rgb':pix3,'last_frame_pts':[last1,last2,last3],'crop_edges':[edge,edge3],'prior_timeline_unchanged_before_apply':True,'undo_redo':True,'recipe_reused_new_project_refresh':True,'account_isolation':True,'no_external_requests':True}),flush=True);ctx.close()
 browser.close()
