"""Production-build UI against mocked account/remote APIs. The ZIP is real deflated data."""
import io,json,os,zipfile
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_EXTERNAL_URL','http://127.0.0.1:4216')
body=io.BytesIO()
with zipfile.ZipFile(body,'w',compression=zipfile.ZIP_DEFLATED) as z:
 z.writestr('demo/.codex-plugin/plugin.json',json.dumps({'name':'Demo Docs','version':'1.0.0','description':'Public docs fixture','skills':'./skills/','mcpServers':'./.mcp.json'}))
 z.writestr('demo/.mcp.json',json.dumps({'mcpServers':{'docs':{'url':'https://docs.example.com/mcp'}}}))
 z.writestr('demo/skills/review/SKILL.md','---\nname: Review\n---\nOnly use reliable sources.')
 z.writestr('demo/hooks/tool.sh','echo NEVER EXECUTED')
ZIP=body.getvalue()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 for width,height in [(1440,900),(390,844),(320,700)]:
  scope={'id':'a'};libs={'a':{'revision':0,'plugins':[]},'b':{'revision':0,'plugins':[]}};writes=[];remote=[];unexpected=[]
  page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
  def route(r):
   req=r.request;u=urlparse(req.url)
   if not req.url.startswith(BASE):unexpected.append(u.hostname);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':scope['id'],'email':'fixture@example.invalid'} if scope['id'] else None,'keys':{'openrouter':False,'google':False,'tavily':False,'cloudflare':False}})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/account/plugins':return r.fulfill(json={'installed':[]})
   if u.path=='/api/account/third-party-plugins':
    assert parse_qs(u.query)['accountId']==[scope['id']]
    lib=libs[scope['id']]
    if req.method=='GET':return r.fulfill(json=lib)
    b=req.post_data_json;assert b['approved']
    if req.method=='PUT':
     writes.append(b);assert b['revision']==lib['revision'];lib['revision']+=1
     if b['action']=='install':lib['plugins'].append(b['plugin'])
     else:lib['plugins']=[p for p in lib['plugins'] if p['id']!=b['id']]
     return r.fulfill(json=lib)
    remote.append(b)
    assert b['endpoint']=='https://docs.example.com/mcp' and b['pluginId']=='demo-docs' and b['serverId']=='docs'
    if b['action']=='discover':return r.fulfill(json={'tools':[{'name':'lookup','description':'Lookup public docs','inputSchema':{'type':'object','properties':{'query':{'type':'string'}}},'readOnlyHint':True,'fingerprint':'a'*64}]})
    assert b['action']=='call' and b['tool']=='lookup' and b['args']=={'query':'hello'} and b['fingerprint']=='a'*64
    return r.fulfill(json={'result':{'text':'Public tool result fixture','truncated':False,'isError':False}})
   if u.path.startswith('/api/'):
    if req.method!='GET':unexpected.append(u.path);return r.fulfill(status=400,json={'error':'Unexpected operation'})
    return r.fulfill(json={'conversations':[],'models':[],'skills':[]})
   return r.continue_()
  page.route('**/*',route);page.goto(BASE+'/workspace?view=plugins')
  def open_external():page.get_by_role('button',name='Third-party & MCP',exact=True).click()
  open_external()
  panel=page.get_by_role('region',name='Third-party plugins',exact=True)
  expect(panel.get_by_role('button',name='Import plugin package')).to_be_enabled(timeout=10000)
  panel.locator('input[type=file]').set_input_files({'name':'demo.zip','mimeType':'application/zip','buffer':ZIP})
  review=panel.get_by_role('region',name='Review imported plugin');expect(review).to_be_visible()
  expect(review).to_contain_text('https://docs.example.com/mcp')
  expect(review).to_contain_text('Hooks, scripts')
  button=review.get_by_role('button',name='Install reviewed package')
  expect(button).to_be_disabled();assert not writes and not remote
  review.get_by_role('checkbox').check();button.click()
  expect(panel.get_by_role('heading',name='Demo Docs')).to_be_visible()
  assert len(writes)==1 and not remote
  page.reload();open_external();expect(panel.get_by_role('heading',name='Demo Docs')).to_be_visible()
  panel.get_by_role('button',name='Open',exact=True).click()
  panel.get_by_role('button',name='docs · Connect MCP').click()
  tool=panel.get_by_role('region',name='External MCP tool')
  expect(tool.get_by_role('button',name='Discover tools')).to_be_disabled()
  tool.get_by_role('checkbox').check();tool.get_by_role('button',name='Discover tools').click()
  expect(tool.get_by_role('combobox',name='External MCP tool',exact=True)).to_be_visible()
  tool.get_by_role('combobox',name='External MCP tool',exact=True).select_option('lookup')
  expect(tool.get_by_role('button',name='Run approved tool')).to_be_disabled()
  tool.get_by_role('textbox',name='Tool arguments').fill('{"query":"hello"}')
  tool.get_by_role('checkbox').check();tool.get_by_role('button',name='Run approved tool').click()
  expect(tool.locator('.plugin-result').last).to_contain_text('Public tool result fixture')
  assert len(remote)==2 and not unexpected
  tool.get_by_role('button',name='Attach reviewed result to chat').click()
  expect(page.locator('.staged-context')).to_contain_text('MCP: demo-docs/lookup')
  page.get_by_role('button',name='Chat tools',exact=True).click();page.get_by_role('button',name='Plugins',exact=True).click();page.get_by_role('button',name='Third-party',exact=True).click()
  chat=page.locator('.plugin-composer-popover').get_by_role('region',name='Third-party plugins')
  expect(chat.get_by_role('heading',name='Demo Docs')).to_be_visible()
  chat.get_by_role('button',name='Open',exact=True).click();chat.get_by_role('button',name='Review · Review skill').click()
  expect(chat.get_by_role('button',name='Attach instructions to chat')).to_be_disabled()
  chat.get_by_role('checkbox').check();chat.get_by_role('button',name='Attach instructions to chat').click()
  expect(page.locator('.staged-context')).to_contain_text('Plugin demo-docs /review')
  assert len(remote)==2
  # account boundary and removal
  scope['id']='b';page.goto(BASE+'/workspace?view=plugins');open_external();expect(panel.get_by_text('No third-party packages installed.',exact=True)).to_be_visible()
  scope['id']='a';page.goto(BASE+'/workspace?view=plugins');open_external()
  expect(panel.get_by_role('heading',name='Demo Docs')).to_be_visible();panel.get_by_role('button',name='Remove',exact=True).click();panel.get_by_role('button',name='Confirm remove').click()
  expect(panel.get_by_text('No third-party packages installed.',exact=True)).to_be_visible()
  assert not unexpected and len(writes)==2
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.close();print(f'PASS {width}x{height}: ZIP review, explicit import, discover and call approval, preview and stage, account isolation, remove; mocked remote only',flush=True)
 browser.close()
