"""Actual browser regression: one visible view across every workspace destination, no real API calls."""
import os,sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=(os.getenv('MEGAN_VIEWPORT_URL') or 'http://127.0.0.1:4307').rstrip('/')
BASELINE=os.getenv('MEGAN_VIEWPORT_BASELINE')=='1'
VIEWS=[('Projects','projects','button'),('Skills','skills','button'),('Chat','workspace','button'),('Compare models','compare','button'),('Model library','models','button'),('Knowledge','knowledge','button'),('Artifacts','execution','button'),('Agents','agents','button'),('Projects','projects','button'),('Skills','skills','button'),('Chat','workspace','button'),('Deep reasoning','reasoning','link'),('Intelligence Tools','intelligence','link'),('Deep research','deep-research','link'),('Connected apps','connectors','link'),('Plugins','plugins','link'),('Image Studio','image','link'),('Video Studio','video','link'),('Privacy & API keys','privacy','link'),('Chat','workspace','button')]
STUDIO={'Deep reasoning','Intelligence Tools','Deep research','Connected apps','Plugins','Image Studio','Video Studio'}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,height in ([(1870,943)] if BASELINE else [(1870,943),(1440,900),(390,844),(320,700)]):
  ctx=browser.new_context(viewport={'width':width,'height':height},is_mobile=width<500,has_touch=width<500,reduced_motion='reduce');page=ctx.new_page();writes=[];errors=[];page.on('pageerror',lambda e:(errors.append(str(e)),print('PAGE ERROR',str(e),flush=True)))
  def route(r):
   path=urlparse(r.request.url).path
   if not r.request.url.startswith(BASE):return r.abort()
   if not path.startswith('/api/'):return r.continue_()
   if r.request.method!='GET':writes.append(path);return r.fulfill(status=400,json={'error':'Unexpected operation'})
   if path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':'fixture-a','email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False,'tavily':False,'cloudflare':False}})
   if path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if path=='/api/account/projects':return r.fulfill(json={'revision':0,'data':{'projects':[],'memory':{'enabled':False,'text':''}}})
   if path=='/api/connectors':return r.fulfill(json={'signedIn':True,'accountId':'fixture-a','googleConfigured':False,'connected':[]})
   if path=='/api/reasoning/models':return r.fulfill(json={'openrouter':[],'google':[],'openrouterVerified':False})
   if path=='/api/account/plugins':return r.fulfill(json={'installed':[]})
   if path=='/api/account/agent-runs':return r.fulfill(json={'runs':[],'schedulerEnabled':False,'limits':{'maxDailyModelSteps':8,'maxRuns':10}})
   if path=='/api/account/workflows':return r.fulfill(json={'workflows':[],'schedulerReady':False,'maxWorkflows':5,'maxOccurrences':7})
   return r.fulfill(json={'items':[],'models':[],'skills':[],'conversations':[],'connected':[],'installed':[]})
  page.route('**/*',route);page.goto(BASE+'/workspace');page.get_by_text('fixture@example.invalid').wait_for(state='attached');page.evaluate('window.__viewportSentinel=123')
  draft='A private unsent local draft';box=page.get_by_role('textbox',name='Message Megan');box.fill(draft)
  def check(view):
   target='/workspace' if view=='workspace' else '/workspace?view='+view
   expect(page).to_have_url(BASE+target)
   if not BASELINE:
    viewport=page.locator('.workspace-viewport');expect(viewport).to_have_attribute('data-active-view',view)
    active=viewport.locator(':scope > [data-workspace-page]:not([hidden])');expect(active).to_have_count(1);expect(active).to_have_attribute('data-workspace-page',view);expect(active).to_be_visible()
    visible=page.evaluate("[...document.querySelectorAll('.workspace-viewport > [data-workspace-page]')].filter(x=>x.getClientRects().length).map(x=>x.dataset.workspacePage)")
    assert visible==[view],(width,view,visible)
    assert page.evaluate("[...document.querySelectorAll('.workspace-page[hidden]')].every(x=>x.inert&&x.style.display==='none'&&x.getAttribute('aria-hidden')==='true')")
    rect=active.bounding_box();outer=viewport.bounding_box();assert rect['y']>=outer['y']-1 and rect['y']+rect['height']<=outer['y']+outer['height']+1,(view,rect,outer)
   else:
    visible=page.evaluate("[...document.querySelectorAll('.megan-main > .section-view,.megan-main > .workspace-chat-layout,.megan-main > .workspace-tool-host')].filter(x=>x.getClientRects().length).map(x=>x.className)")
    
    if len(visible)!=1:
     print('BASELINE LEAK',page.evaluate("({shells:document.querySelectorAll('.megan-shell').length,mains:[...document.querySelectorAll('.megan-main')].map(m=>[...m.children].map(x=>({tag:x.tagName,cls:x.className,hidden:x.hidden,display:getComputedStyle(x).display})))})"),flush=True);page.screenshot(path=f'/tmp/megan-viewport-{width}-baseline-leak.png')
    assert len(visible)==1,(width,view,visible)
   assert page.locator('.projects-page:visible').count()==(1 if view=='projects' else 0),(width,view,'projects leak')
   assert page.locator('.skills-page:not(.projects-page):visible').count()==(1 if view=='skills' else 0),(width,view,'skills leak')
   assert page.locator('.composer:visible').count()==(1 if view=='workspace' else 0)
   if view=='workspace':
    expect(box).to_have_value(draft);rect=page.locator('.composer').bounding_box();assert rect['y']>height*0.55 and rect['y']+rect['height']<=height+1,(width,rect)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,view)
  def nav(label,view,kind,keyboard=False):
   print(f'{width}: navigate {view}',flush=True)
   if width<500:page.get_by_role('button',name='Open navigation').click()
   if label in STUDIO:
    toggle=page.get_by_role('button',name='Intelligence & Create',exact=True)
    if toggle.get_attribute('aria-expanded')=='false':toggle.click()
   el=page.get_by_role(kind,name=label,exact=True)
   if keyboard:el.focus();el.press('Enter')
   else:el.click()
   if view=='projects':page.locator('.projects-page').wait_for()
   elif view=='skills':page.locator('.skills-page:not(.projects-page)').wait_for()
   check(view)
  for i,(label,view,kind) in enumerate(VIEWS):nav(label,view,kind,keyboard=i==1)
  page.screenshot(path=f'/tmp/megan-viewport-{width}'+('-baseline' if BASELINE else '')+'.png')
  # Native history preserves the draft and selection and never remounts the whole document.
  page.go_back();check('privacy');page.go_forward();check('workspace');assert page.evaluate('window.__viewportSentinel')==123 and len(ctx.pages)==1
  if not BASELINE:
   # No unnecessary retained informational views or connector token fields.
   assert page.locator('[data-workspace-page="privacy"], [data-workspace-page="connectors"], [data-workspace-page="projects"], [data-workspace-page="skills"]').count()==0
  assert writes==[],writes;assert not errors,errors
  print(f'PASS {width}x{height}: all {len(VIEWS)} transitions, single visible pane, no leaked Projects/Skills, bottom composer, draft retained, native history, zero API writes',flush=True);ctx.close()
 browser.close()
