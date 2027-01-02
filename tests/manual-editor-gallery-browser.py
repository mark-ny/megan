"""Real /video manual project gallery, IndexedDB persistence and two-tab CAS.
Run against local Megan server via MEGAN_MANUAL_QA_URL. Synthetic local media only."""
import os, json, tempfile, pathlib, subprocess, hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4187')
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);red=root/'red.webm';blue=root/'blue.webm'
 for f,c in [(red,'red'),(blue,'blue')]:
  subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i',f'color=c={c}:s=320x180:r=24:d=2','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(f)],check=True)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in [red,blue]]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2'])
 for width in [int(x) for x in os.getenv("MEGAN_GALLERY_WIDTHS","1440,390").split(",")]:
  ctx=browser.new_context(viewport={'width':width,'height':900},reduced_motion='reduce')
  account={'user':None};unexpected=[];errors=[]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':account['user'],'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path.startswith('/api/video/') or u.path.startswith('/api/chat'):unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden by fixture'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',routes)
  def setup(page):
   page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
   return page
  page=setup(ctx.new_page())
  def enter(page):
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click()
   return gallery(page)
  def gallery(page):
   g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=60000);expect(g.get_by_role('button',name='New project',exact=True)).to_be_enabled(timeout=15000)
   expect(page.get_by_role('region',name='Sequence timeline')).to_have_count(0)
   return g
  def editor(page):
   e=page.get_by_role('region',name='Manual video editor');expect(e).to_be_visible();l=e.get_by_label('Device project library',exact=True);return e,l
  def new(page,g):
   g.get_by_role('button',name='New project',exact=True).click();return editor(page)
  def name(e,n):
   i=e.get_by_label('Project',exact=True);i.fill(n);i.press('Enter');expect(i).to_have_value(n)
  def add(e,path):
   e.get_by_label('Select local videos').set_input_files(str(path));expect(e.get_by_role('region',name='Sequence timeline').get_by_role('button',name='Select clip 1 '+path.name)).to_be_visible(timeout=30000)
  def isclip(e,path):expect(e.get_by_role('region',name='Sequence timeline').get_by_role('button',name='Select clip 1 '+path.name)).to_be_visible()
  def open_project(page,g,n):
   g.get_by_role('button',name='Open '+n,exact=True).click();return editor(page)
  def back(page,l):
   l.get_by_role('button',name='Projects',exact=True).click();return gallery(page)
  def saved_return(page,l):
   l.get_by_role('button',name='Save & return',exact=True).click(timeout=20000);return gallery(page)
  g=enter(page);expect(g.get_by_text('No saved projects yet.',exact=False)).to_be_visible()
  # An empty unsaved project can return without creating a slot or draft.
  e,l=new(page,g);g=back(page,l);expect(g.get_by_text('No saved projects yet.',exact=False)).to_be_visible()
  e,l=new(page,g);name(e,'First project');add(e,red);g=saved_return(page,l)
  card=g.get_by_role('button',name='Open First project',exact=True);expect(card).to_be_visible();assert '00:02' in card.inner_text();assert '1 media file' in card.inner_text()
  e,l=new(page,g);name(e,'Second draft');add(e,blue)
  g=back(page,l);expect(g.get_by_role('button',name='Resume draft Second draft')).to_be_visible()
  e,l=open_project(page,g,'First project');isclip(e,red);name(e,'First updated')
  expect(l.get_by_text('Earlier recovery is protected',exact=False)).to_be_visible()
  l.get_by_role('button',name='Projects',exact=True).click();expect(l.get_by_role('alert')).to_contain_text('prevents a safe draft save')
  isclip(e,red);g=saved_return(page,l)
  expect(g.get_by_role('button',name='Open First updated',exact=True)).to_be_visible()
  expect(g.get_by_role('button',name='Resume draft Second draft')).to_be_visible()
  g.get_by_role('button',name='Resume draft Second draft').click();e,l=editor(page);isclip(e,blue);g=saved_return(page,l)
  expect(g.get_by_role('button',name='Open Second draft',exact=True)).to_be_visible();expect(g.get_by_role('button',name='Resume draft Second draft')).to_have_count(0)
  # Real reopen and decoded frame, not just a summary record.
  print(f'{width}px: first-screen create, safe return, named save, protected draft resume verified',flush=True)
  g=enter(page);e,l=open_project(page,g,'Second draft');isclip(e,blue)
  page.wait_for_function("""()=>{let c=document.querySelector('canvas[aria-label="Composited timeline frame"]');let v=c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data;return v[2]>180&&v[0]<60}""")
  # Prior legacy save remains accessible as a separate card.
  summary=e.get_by_text('Project files & storage',exact=True);summary.click();details=summary.locator('..')
  details.get_by_role('button',name='Save legacy device copy').click();expect(e.get_by_role('status')).to_contain_text('Project and source media saved',timeout=15000)
  g=back(page,l);expect(g.get_by_text('Legacy copy',exact=True)).to_be_visible()
  if width==1440:
   # Two tabs open same slot at observed rev; the stale editor cannot overwrite.
   e,l=open_project(page,g,'First updated');page2=setup(ctx.new_page());g2=enter(page2);e2,l2=open_project(page2,g2,'First updated')
   name(e2,'Winner update');l2.get_by_role('button',name='Save project',exact=True).click();expect(l2.get_by_label('Device recovery status')).to_contain_text('Project saved in device library',timeout=15000)
   page.bring_to_front();name(e,'Stale edit');l.get_by_role('button',name='Save project',exact=True).click();expect(l.get_by_role('alert')).to_contain_text('changed in another editor or tab')
   expect(e.get_by_label('Project',exact=True)).to_have_value('Stale edit')
   l.get_by_role('button',name='Save as new project',exact=True).click();expect(l.get_by_label('Device recovery status')).to_contain_text('Project saved in device library',timeout=15000)
   g=back(page,l);expect(g.get_by_role('button',name='Open Winner update',exact=True)).to_be_visible();expect(g.get_by_role('button',name='Open Stale edit',exact=True)).to_be_visible();page2.close()
   # Account switch is isolated; restore guest scope.
   account['user']={'id':ACCOUNT,'email':'fixture@example.invalid'};ga=enter(page);expect(ga.get_by_text('No saved projects yet.',exact=False)).to_be_visible()
   expect(ga.get_by_role('button',name='Open Winner update',exact=True)).to_have_count(0)
   account['user']=None;g=enter(page);expect(g.get_by_role('button',name='Open Winner update',exact=True)).to_be_visible()
   g.get_by_role('button',name='Delete project Stale edit',exact=True).click();expect(g.get_by_role('button',name='Open Stale edit',exact=True)).to_have_count(0)
  # Discard unsaved edits never changes named project slot.
  e,l=open_project(page,g,'First updated' if width!=1440 else 'Winner update');name(e,'Discarded edit')
  l.get_by_role('button',name='Discard edit & return',exact=True).click();g=gallery(page)
  expect(g.get_by_role('button',name='Open '+('First updated' if width!=1440 else 'Winner update'),exact=True)).to_be_visible()
  expect(g.get_by_role('button',name='Open Discarded edit',exact=True)).to_have_count(0)
  if os.getenv('MEGAN_GALLERY_SCREENSHOTS'):page.screenshot(path=str(pathlib.Path(os.environ['MEGAN_GALLERY_SCREENSHOTS'])/f'gallery-{width}.png'),full_page=True)
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  assert [hashlib.sha256(f.read_bytes()).hexdigest() for f in [red,blue]]==hashes
  assert not unexpected and not errors,(unexpected,errors)
  print(json.dumps({'width':width,'gallery_first':True,'blank_back':True,'named_save_reopen':True,'draft_resume':True,'protected_earlier_draft':True,'legacy_visible':True,'stale_revision_rejected':width==1440,'scope_isolation':width==1440,'discard_preserves_slot':True,'native_preview':True,'source_unchanged':True,'no_external_requests':True}),flush=True)
  ctx.close()
 browser.close()
