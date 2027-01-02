"""Actual Megan workspace UI using bounded mock account and publisher-preview routes; no live account/network actions."""
import os
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MARKETPLACE_URL','http://127.0.0.1:4232')
SHA='a'*40
BLOB='https://github.com/publisher/repo/blob/'+SHA+'/plugin.json'
RAW='https://raw.githubusercontent.com/publisher/repo/'+SHA+'/plugin.json'
FIXTURE={'id':'url-fixture','name':'URL fixture','description':'Synthetic approved fixture','version':'1','skills':[],'servers':[{'id':'docs','url':'https://docs.example.com/mcp','auth':'none','protocol':'auto'}],'warnings':[]}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 for width,height in [(1440,900),(390,844),(320,700)]:
  state={'revision':0,'plugins':[]};fetches=[];writes=[];unexpected=[]
  page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
  def route(r):
   req=r.request;u=urlparse(req.url)
   if not req.url.startswith(BASE):unexpected.append(req.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':'a','email':'fixture@example.invalid'},'keys':{'openrouter':False,'google':False,'tavily':False,'cloudflare':False}})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/account/plugins':return r.fulfill(json={'installed':[]})
   if u.path=='/api/account/third-party-plugins' and not parse_qs(u.query).get('operation'):
    assert parse_qs(u.query)['accountId']==['a']
    if req.method=='GET':return r.fulfill(json=state)
    assert req.method=='PUT'
    b=req.post_data_json;assert b['approved'] is True and b['action']=='install' and b['revision']==state['revision']
    writes.append(b['plugin']['id']);state['revision']+=1;state['plugins'].append(b['plugin'])
    return r.fulfill(json=state)
   if u.path=='/api/account/third-party-plugins' and parse_qs(u.query).get('operation')==['import-preview']:
    assert req.method=='POST' and parse_qs(u.query)['accountId']==['a']
    assert req.post_data_json=={'url':RAW,'approved':True}
    fetches.append(req.post_data_json);return r.fulfill(json={'plugin':FIXTURE,'source':RAW})
   if u.path.startswith('/api/'):
    if req.method!='GET':unexpected.append(u.path);return r.fulfill(status=400,json={'error':'Unexpected operation'})
    return r.fulfill(json={'conversations':[],'models':[],'skills':[]})
   return r.continue_()
  page.route('**/*',route);page.goto(BASE+'/workspace?view=plugins')
  page.get_by_role('button',name='Third-party & MCP',exact=True).click()
  panel=page.get_by_role('region',name='Third-party plugins',exact=True);market=panel.get_by_role('region',name='Plugin marketplace',exact=True)
  expect(market.get_by_role('button',name='Browse marketplace')).to_be_enabled(timeout=10000);market.get_by_role('button',name='Browse marketplace').click()
  expect(market.get_by_role('heading',name='Microsoft Learn MCP',exact=True)).to_be_visible()
  if os.getenv('MEGAN_MARKETPLACE_SCREENSHOT_DIR'):
   market.get_by_role('heading',name='Microsoft Learn MCP',exact=True).scroll_into_view_if_needed()
   page.screenshot(path=os.path.join(os.getenv('MEGAN_MARKETPLACE_SCREENSHOT_DIR'),f'catalog-{width}.png'))
  market.get_by_role('textbox',name='Search plugin marketplace').fill('DeepWiki')
  expect(market.get_by_role('heading',name='DeepWiki MCP')).to_be_visible()
  expect(market.get_by_role('heading',name='Microsoft Learn MCP')).to_have_count(0)
  market.get_by_role('button',name='Review plugin',exact=True).click()
  review=panel.get_by_role('region',name='Review imported plugin',exact=True)
  expect(review).to_contain_text('https://mcp.deepwiki.com/mcp')
  expect(review.get_by_role('button',name='Install reviewed package')).to_be_disabled()
  assert not writes and not fetches
  review.get_by_role('checkbox').check();review.get_by_role('button',name='Install reviewed package').click()
  expect(market.get_by_role('button',name='Name in library',exact=True)).to_be_disabled()
  assert writes==['deepwiki-mcp'] and not fetches
  market.get_by_role('button',name='Install from URL',exact=True).click()
  inp=market.get_by_role('textbox',name='GitHub plugin file URL')
  inp.fill(BLOB.replace(SHA,'main'));market.get_by_role('button',name='Check file URL').click()
  expect(market.get_by_role('alert')).to_contain_text('full commit SHA')
  assert not fetches
  inp.fill(BLOB);market.get_by_role('button',name='Check file URL').click()
  expect(market.get_by_text(RAW,exact=True)).to_be_visible();button=market.get_by_role('button',name='Fetch package preview',exact=True)
  expect(button).to_be_disabled();market.get_by_role('checkbox').check();button.click()
  expect(review).to_contain_text('Review: URL fixture')
  assert len(fetches)==1 and writes==['deepwiki-mcp']
  expect(review.get_by_role('button',name='Install reviewed package')).to_be_disabled()
  review.get_by_role('checkbox').check();review.get_by_role('button',name='Install reviewed package').click()
  expect(panel.get_by_role('heading',name='URL fixture')).to_be_visible()
  assert writes==['deepwiki-mcp','url-fixture'] and len(fetches)==1 and not unexpected
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.close();print(f'PASS {width}x{height}: catalog search and installation, pinned file preview and separate approval, no tool execution',flush=True)
 browser.close()
