"""No live provider calls; account/install API mocked, local tool processing real."""
import os
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_PLUGINS_URL','http://127.0.0.1:4215')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 for width,height in [(1440,900),(390,844),(320,700)]:
  page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
  scope={'id':'fixture-a'};installed={'fixture-a':set(),'fixture-b':set()};writes=[];calls=[]
  def route(r):
   req=r.request;u=urlparse(req.url)
   if not req.url.startswith(BASE):return r.abort()
   if u.path=='/api/account':
    return r.fulfill(json={'configured':True,'user':{'id':scope['id'],'email':'fixture@example.invalid'} if scope['id'] else None,'keys':{'openrouter':False,'google':False,'tavily':False,'cloudflare':False}})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/account/third-party-plugins':return r.fulfill(json={'revision':0,'plugins':[]})
   if u.path=='/api/account/plugins':
    assert parse_qs(u.query)['accountId']==[scope['id']]
    if req.method=='PUT':
     b=req.post_data_json;writes.append((scope['id'],b))
     installed[scope['id']].add(b['id']) if b['enabled'] else installed[scope['id']].discard(b['id'])
    return r.fulfill(json={'installed':sorted(installed[scope['id']])})
   if u.path.startswith('/api/'):
    if req.method!='GET':calls.append(u.path);return r.fulfill(status=400,json={'error':'Unexpected operation'})
    return r.fulfill(json={'conversations':[],'models':[],'skills':[]})
   return r.continue_()
  page.route('**/*',route);page.goto(BASE+'/workspace?view=plugins')
  expect(page.get_by_role('heading',name='Plugins.',exact=True)).to_be_visible()
  install=page.get_by_role('button',name='Install Calculator')
  expect(install).to_be_enabled();install.click()
  expect(page.get_by_role('button',name='Remove Calculator')).to_be_visible()
  assert len(writes)==1
  page.reload();expect(page.get_by_role('button',name='Remove Calculator')).to_be_enabled()
  page.get_by_role('button',name='Install JSON Toolkit').click()
  expect(page.get_by_role('button',name='Remove JSON Toolkit')).to_be_visible()
  page.get_by_role('button',name='Installed (2)').click()
  expect(page.locator('.plugin-card')).to_have_count(2)
  # Open local calculator in panel and stage exact result into chat, without sending.
  page.locator('.plugin-card').filter(has=page.get_by_role('heading',name='Calculator',exact=True)).get_by_role('button',name='Open').click()
  page.get_by_role('textbox',name='Expression').fill('(36 + 6) / 2')
  page.get_by_role('button',name='Calculate',exact=True).click()
  expect(page.locator('.plugin-result')).to_have_text('21')
  page.get_by_role('button',name='Attach result to chat').click()
  expect(page.locator('.staged-context')).to_contain_text('Plugin: Calculator')
  assert not calls
  # Chat launcher lists only installed extensions and supports actual local formatting.
  page.get_by_role('button',name='Chat tools',exact=True).click();page.get_by_role('button',name='Plugins',exact=True).click()
  expect(page.get_by_role('button',name='JSON Toolkit',exact=True)).to_be_enabled()
  page.get_by_role('button',name='JSON Toolkit',exact=True).click()
  page.get_by_role('textbox',name='JSON input').fill('{"n":9007199254740999,"a": [1,2]}')
  page.get_by_role('button',name='Format JSON',exact=True).click()
  expect(page.locator('.plugin-result')).to_contain_text('9007199254740999')
  page.get_by_role('button',name='Close plugin tool').click()
  page.get_by_role('button',name='Manage plugins').click()
  expect(page.get_by_role('button',name='Remove Calculator')).to_be_enabled()
  page.get_by_role('button',name='Remove Calculator').click()
  expect(page.get_by_role('button',name='Install Calculator')).to_be_visible()
  assert len(writes)==3 and not calls
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  # A new account receives its own library, never the previous account's selections.
  scope['id']='fixture-b';page.reload()
  expect(page.get_by_role('button',name='Install JSON Toolkit')).to_be_enabled()
  # Guest selection remains in the tab and never calls account API.
  scope['id']=None;page.reload()
  expect(page.get_by_role('button',name='Install Calculator')).to_be_enabled()
  page.get_by_role('button',name='Install Calculator').click()
  expect(page.get_by_role('button',name='Remove Calculator')).to_be_enabled()
  page.reload();expect(page.get_by_role('button',name='Remove Calculator')).to_be_enabled()
  assert len(writes)==3 and not calls
  page.close();print(f'PASS {width}x{height}: install/remove, account isolation, guest session, local tools, staged chat attachment; no provider operations',flush=True)
 browser.close()
