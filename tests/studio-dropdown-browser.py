"""Sidebar tool dropdown preserves recent conversation space; mocked account and history."""
import os,json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.getenv('MEGAN_DROPDOWN_URL','http://127.0.0.1:4214')
tools=['Deep reasoning','Intelligence Tools','Deep research','Connected apps','Plugins','Image Studio','Video Studio']
rows=[{'id':f'fixture-{i}','title':f'Recent chat {i+1}','modelId':'openrouter/free','messageCount':2,'revision':1,'updatedAt':'2026-12-30T03:30:00.000Z'} for i in range(12)]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 for width,height in ((1440,768),(1280,900),(390,844),(320,700)):
  page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
  writes=[]
  def route(r):
   u=urlparse(r.request.url)
   if not r.request.url.startswith(base):return r.abort()
   if u.path.startswith('/api/') and r.request.method!='GET':writes.append(u.path);return r.fulfill(status=400,json={'error':'Unexpected write'})
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':'fixture-account','email':'fixture@example.invalid'},'keys':{'openrouter':False,'google':False,'tavily':False,'cloudflare':False}})
   if u.path=='/api/account/conversations':return r.fulfill(json={'conversations':rows})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[]})
   if u.path.startswith('/api/'):return r.fulfill(json={'models':[],'conversations':[],'skills':[]})
   return r.continue_()
  page.route('**/*',route);page.goto(base+'/workspace')
  if width<=760:page.get_by_role('button',name='Open navigation').click()
  toggle=page.get_by_role('button',name='Intelligence & Create',exact=True)
  history=page.locator('.history')
  expect(toggle).to_have_attribute('aria-expanded','false')
  expect(page.locator('.history-row')).to_have_count(12)
  expect(page.locator('#studio-tool-list')).to_be_hidden()
  def h():return history.evaluate('n=>n.getBoundingClientRect().height')
  account_toggle=page.get_by_role('button',name='Account & sync',exact=True)
  expect(account_toggle).to_have_attribute('aria-expanded','false')
  account_toggle.click();expect(page.get_by_role('button',name='Sign out',exact=True)).to_be_visible()
  account_toggle.click();expect(account_toggle).to_have_attribute('aria-expanded','false')
  compact=h()
  assert compact>=(170 if width>760 else 100),(width,height,compact)
  toggle.focus();toggle.press('Enter');expect(toggle).to_have_attribute('aria-expanded','true')
  for name in tools:expect(page.get_by_role('link',name=name,exact=True)).to_be_visible()
  expanded=h()
  if width>760:assert compact>=expanded+50,(width,compact,expanded)
  page.get_by_role('link',name='Video Studio',exact=True).click()
  expect(page.locator('.breadcrumb strong')).to_have_text('Video Studio')
  if width<=760:page.get_by_role('button',name='Open navigation').click()
  expect(toggle).to_have_attribute('aria-expanded','false')
  expect(page.locator('#studio-tool-list')).to_be_hidden()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not writes,writes
  if width>760:
   page.get_by_role('button',name='Minimize sidebar').click()
   assert page.locator('.megan-sidebar').bounding_box()['width']==68
   toggle.click();expect(page.get_by_role('link',name='Deep reasoning',exact=True)).to_be_visible()
   toggle.click();page.get_by_role('button',name='Expand sidebar').click()
  page.close();print(f'PASS {width}x{height}: collapsed history {compact:.0f}px vs expanded {expanded:.0f}px; seven accessible tools, same-shell auto-collapse, zero writes',flush=True)
 browser.close()
