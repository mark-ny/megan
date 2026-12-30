"""Real Megan workspace UI with mocked account and model routes.
Tests desktop sidebar minimization without triggering provider traffic."""
import json,os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

base=os.getenv('MEGAN_SIDEBAR_URL','http://127.0.0.1:4181')
def fixture(page,calls):
 def route(r):
  u=urlparse(r.request.url)
  if not r.request.url.startswith(base):return r.abort()
  def respond(d,status=200):return r.fulfill(status=status,content_type='application/json',body=json.dumps(d))
  if u.path=='/api/account':return respond({'configured':True,'user':None,'keys':{'openrouter':False,'google':False,'tavily':False}})
  if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{'openrouter':True,'google':False}})
  if u.path=='/api/models':return respond({'models':[],'source':'curated-unverified'})
  if u.path=='/api/chat':
   calls.append(r.request.post_data_json)
   events=[{'type':'route','modelId':'fixture/model:free','provider':'openrouter','fallback':False,'reasoning':False},{'type':'delta','content':'Fixture response in the same chat.'},{'type':'done','provider':'openrouter','modelId':'fixture/model:free','latency':1,'truncated':False}]
   return r.fulfill(content_type='application/x-ndjson',body='\n'.join(json.dumps(e) for e in events)+'\n')
  if u.path.startswith('/api/'):return respond({})
  return r.continue_()
 page.route('**/*',route)
def width(page,selector):return page.locator(selector).bounding_box()['width']
def assert_no_overflow(page):
 assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
 assert page.evaluate('document.querySelector(".megan-shell").scrollWidth <= innerWidth')
def collapse(page):
 button=page.get_by_role('button',name='Minimize sidebar',exact=True)
 assert button.get_attribute('aria-expanded')=='true'
 button.focus();button.press('Enter')
 page.get_by_role('button',name='Expand sidebar',exact=True).wait_for()
 assert page.get_by_role('button',name='Expand sidebar',exact=True).get_attribute('aria-expanded')=='false'
 assert width(page,'.megan-sidebar')==68
 assert page.evaluate('document.activeElement.getAttribute("aria-label")')=='Expand sidebar'
 assert_no_overflow(page)
def restore(page):
 page.get_by_role('button',name='Expand sidebar',exact=True).click()
 page.get_by_role('button',name='Minimize sidebar',exact=True).wait_for()
 assert width(page,'.megan-sidebar')>=238
 assert_no_overflow(page)

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 calls=[]
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 fixture(page,calls);page.goto(base+'/workspace')
 page.get_by_role('button',name='Minimize sidebar',exact=True).wait_for()
 assert page.evaluate('localStorage.getItem("megan:workspace-sidebar:v1")') is None
 assert width(page,'.megan-sidebar')==264
 initial=width(page,'.megan-main')
 composer=page.get_by_role('textbox',name='Message Megan')
 composer.fill('Keep this unfinished draft')
 collapse(page)
 assert width(page,'.megan-main')-initial>=190
 assert composer.input_value()=='Keep this unfinished draft'
 if os.getenv('MEGAN_SIDEBAR_SCREENSHOT'):page.screenshot(path=os.environ['MEGAN_SIDEBAR_SCREENSHOT'])
 assert not calls
 nav=page.get_by_role('navigation',name='Main navigation')
 for name in ['Chat','Compare models','Model library','Knowledge','Projects','Artifacts','Skills','Agents']:
  item=nav.get_by_role('button',name=name,exact=True)
  assert item.is_visible() and item.get_attribute('title')==name
 tools=page.get_by_role('navigation',name='Creative and reasoning tools')
 tool_toggle=tools.get_by_role('button',name='Intelligence & Create',exact=True)
 assert tool_toggle.get_attribute('aria-expanded')=='false'
 tool_toggle.click()
 for name in ['Deep reasoning','Intelligence Tools','Deep research','Connected apps','Image Studio','Video Studio']:
  assert tools.get_by_role('link',name=name,exact=True).count()+tools.get_by_role('button',name=name,exact=True).count()==1
 tool_toggle.click()
 nav.get_by_role('button',name='Model library',exact=True).click()
 assert page.get_by_role('button',name='Expand sidebar',exact=True).is_visible()
 assert nav.get_by_role('button',name='Model library',exact=True).get_attribute('aria-current')=='page'
 nav.get_by_role('button',name='Chat',exact=True).click()
 assert composer.input_value()=='Keep this unfinished draft'
 page.get_by_role('button',name='Send message',exact=True).click()
 page.get_by_text('Fixture response in the same chat.',exact=True).wait_for()
 assert len(calls)==1
 page.get_by_role('button',name='Show conversation history').click()
 page.get_by_role('button',name='Keep this unfinished draft',exact=True).wait_for()
 assert width(page,'.megan-sidebar')==264
 page.wait_for_function('document.activeElement.classList.contains("history")')
 collapse(page)
 page.get_by_role('button',name='Expand account and sync status').click()
 assert page.get_by_role('button',name='Sign in',exact=True).first.is_visible()
 page.wait_for_function('document.activeElement.classList.contains("sidebar-footer")')
 collapse(page)
 page.reload()
 page.get_by_role('button',name='Expand sidebar',exact=True).wait_for()
 assert page.evaluate('localStorage.getItem("megan:workspace-sidebar:v1")')=='collapsed'
 assert width(page,'.megan-sidebar')==68
 # The existing mobile drawer remains full-sized and accessible.
 for mobile_width in [390,320]:
  page.set_viewport_size({'width':mobile_width,'height':844})
  open_button=page.get_by_role('button',name='Open navigation',exact=True)
  open_button.wait_for()
  assert page.get_by_role('button',name='Expand sidebar',exact=True).count()==0
  open_button.click()
  drawer=page.get_by_role('dialog',name='Workspace navigation')
  drawer.wait_for()
  assert width(page,'.megan-sidebar')>230
  assert drawer.get_by_role('button',name='New conversation',exact=True).is_visible()
  assert drawer.get_by_role('button',name='Show conversation history',exact=True).count()==0
  assert drawer.get_by_role('navigation',name='Main navigation').get_by_text('Chat',exact=True).is_visible()
  assert_no_overflow(page)
  page.keyboard.press('Escape')
  assert open_button.get_attribute('aria-expanded')=='false'
  page.wait_for_function('document.activeElement.getAttribute("aria-label")==="Open navigation"')
  assert page.evaluate('localStorage.getItem("megan:workspace-sidebar:v1")')=='collapsed'
 page.set_viewport_size({'width':768,'height':900})
 page.get_by_role('button',name='Expand sidebar',exact=True).wait_for()
 assert width(page,'.megan-sidebar')==68
 assert_no_overflow(page)
 restore(page)
 assert width(page,'.megan-sidebar')==238
 assert page.evaluate('localStorage.getItem("megan:workspace-sidebar:v1")')=='expanded'
 page.reload()
 page.get_by_role('button',name='Minimize sidebar',exact=True).wait_for()
 assert width(page,'.megan-sidebar')==238
 assert len(calls)==1
 browser.close()
 print('PASS: desktop keyboard minimize/restore, main viewport grows, draft and generated answer preserved, rail navigation and history/account restore, refresh persistence, 390px and 320px mobile drawer/focus, 768px desktop breakpoint, no overflow or unintended model calls')
