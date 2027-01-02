"""Mocked connector/MCP workflows and provider NDJSON. No real account, token, model or network requests."""
import os,json
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MCP_QA_URL','http://127.0.0.1:4192')
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
MODEL='fixture/model:free'
TOKEN='fixture-not-a-real-scoped-token'
PACKAGE={'id':'fixture-docs','name':'Fixture Docs','description':'Synthetic test service','version':'1','skills':[],'servers':[{'id':'lookup','url':'https://docs.fixture.org/mcp','protocol':'auto','auth':'bearer'}],'warnings':[]}
TOOL={'name':'lookup','description':'Read fixture entries','inputSchema':{'type':'object','properties':{'query':{'type':'string'}},'required':['query'],'additionalProperties':False},'readOnlyHint':True,'fingerprint':'fixture-fingerprint'}
INITIAL='Review my Gmail for the fixture project status'
MCP_TASK='Use the connected lookup service for the fixture task'
DRAFT='Unsent unrelated private fixture draft'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 for width in (1440,390):
  page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce')
  provider=[];reads=[];remote=[];web=[];unexpected=[];errors=[];saved={'revision':0,'connected':False};auth_writes=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   req=r.request;u=urlparse(req.url)
   def reply(d,status=200):return r.fulfill(json=d,status=status)
   if not req.url.startswith(BASE):unexpected.append(req.url);return r.abort()
   if u.path=='/api/account':return reply({'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False,'tavily':True}})
   if u.path=='/api/health':return reply({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path.startswith('/api/account/conversations'):
    if req.method=='GET':return reply({'conversations':[]})
    return reply({'conversation':{'id':u.path.split('/')[-1],'title':'Fixture','modelId':'openrouter/free','messageCount':2,'revision':1,'updatedAt':'2027-01-01T00:00:00Z'}},201)
   if u.path=='/api/chat':
    d=req.post_data_json;provider.append(d);n=len(provider);text=d['messages'][-1]['content']
    assert d['accountId']==ACCOUNT and TOKEN not in json.dumps(d)
    ev=[{'type':'route','modelId':MODEL,'provider':'openrouter','fallback':False,'reasoning':False}]
    if n==1:
     assert d.get('autoTools') is True and text==INITIAL
     ev.append({'type':'tool','name':'request_connector_read','status':'approval-required','summary':'Approve the selected read. No remote read performed.','proposal':{'kind':'connector','connector':'gmail','query':'fixture project status'}})
    elif n==2:
     assert not d.get('autoTools') and INITIAL in text and DRAFT not in json.dumps(d)
     assert d['conversationId']==provider[0]['conversationId']
     assert len(d['context'])==1 and 'Gmail results' in d['context'][0]['title'] and 'Fixture mailbox evidence' in d['context'][0]['text']
     assert 'Calculator' not in d['context'][0]['title']
    elif n==3:
     assert not d.get('autoTools') and text=='Manual task only'
    elif n==4:
     assert d.get('autoTools') is True and text==MCP_TASK
     ev.append({'type':'tool','name':'request_mcp_read','status':'approval-required','summary':'Review this installed MCP request. No external action performed.','proposal':{'kind':'mcp','pluginId':'fixture-docs','serverId':'lookup','intent':'Find the fixture guide'}})
    elif n==5:
     assert not d.get('autoTools') and MCP_TASK in text and DRAFT not in json.dumps(d)
     assert d['conversationId']==provider[3]['conversationId'] and len(d['context'])==1
     assert 'Synthetic remote evidence' in d['context'][0]['text']
     assert 'https://docs.fixture.org/mcp' not in d['context'][0]['text']
    else:raise AssertionError('Unexpected provider turn')
    ev.extend([{'type':'delta','content':f'Fixture answer {n}.'},{'type':'done','modelId':MODEL,'provider':'openrouter','latency':1,'truncated':False}])
    return r.fulfill(content_type='application/x-ndjson',body=''.join(json.dumps(e)+'\n' for e in ev))
   if u.path=='/api/web/search':web.append(req.post_data_json);return reply({'error':'Unrelated public search blocked'},403)
   if u.path=='/api/connectors':
    if req.method=='GET':return reply({'signedIn':True,'accountId':ACCOUNT,'connected':['gmail']})
    d=req.post_data_json;reads.append(d);assert d=={'action':'tool-read','connector':'gmail','query':'fixture project status','approved':True,'expectedAccountId':ACCOUNT}
    return reply({'items':[{'id':'fixture-message','title':'Fixture mailbox evidence','text':'Synthetic project update'}]})
   if u.path=='/api/account/plugins':return reply({'installed':['calculator']})
   if u.path=='/api/account/third-party-plugins' and parse_qs(u.query).get('operation')==['auth']:
    if req.method=='GET':return reply({'oauthAvailable':True,'connections':[{'pluginId':'fixture-docs','serverId':'lookup','endpoint':'https://docs.fixture.org/mcp','kind':'bearer','revision':saved['revision'],'connected':saved['connected'],'expiresAt':None}]})
    d=req.post_data_json;auth_writes.append(d);assert d['approved'] and d['action']=='save-bearer' and d['token']==TOKEN and d['expectedRevision']==0
    saved.update({'revision':1,'connected':True});return reply(saved)
   if u.path=='/api/account/third-party-plugins':
    if req.method=='GET':return reply({'revision':1,'plugins':[PACKAGE]})
    d=req.post_data_json;remote.append(d);assert d['approved'] is True and d['pluginId']=='fixture-docs' and d['serverId']=='lookup' and d['token']==''
    if d['action']=='discover-suggest':
     assert d['shareMetadata'] is True and d['intent']=='Find the fixture guide' and 'args' not in d
     return reply({'tools':[TOOL],'suggestion':{'tool':'lookup','fingerprint':TOOL['fingerprint'],'args':{'query':'suggested fixture'},'why':'A relevant read-only-hinted tool.'}})
    if d['action']=='call':
     assert d['tool']=='lookup' and d['fingerprint']==TOOL['fingerprint'] and d['args']=={'query':'suggested fixture'}
     return reply({'result':{'text':'Synthetic remote evidence','truncated':False,'isError':False}})
    raise AssertionError('Unexpected external action')
   if u.path.startswith('/api/'):return reply({'models':[],'conversations':[],'skills':[]})
   return r.continue_()
  page.route('**/*',route)
  page.goto(BASE+'/workspace',wait_until='domcontentloaded',timeout=120000)
  page.get_by_text('Synced to your account',exact=True).wait_for(state='attached',timeout=60000)
  box=page.get_by_role('textbox',name='Message Megan')
  box.fill(INITIAL);page.get_by_role('button',name='Send message').click()
  connector=page.get_by_role('button',name='Review connector read');expect(connector).to_be_enabled(timeout=30000)
  assert not reads and not remote and not web
  # Stage an unrelated draft attachment without sending it.
  page.get_by_role('button',name='Chat tools',exact=True).click();dialog=page.get_by_role('dialog',name='Chat tools')
  dialog.get_by_role('button',name='Plugins',exact=True).click()
  dialog.get_by_role('button',name='Calculator',exact=True).click()
  dialog.get_by_role('textbox',name='Expression').fill('2+2');dialog.get_by_role('button',name='Calculate',exact=True).click()
  dialog.get_by_role('button',name='Attach result to chat').click()
  expect(page.locator('.staged-context')).to_contain_text('Plugin: Calculator')
  box.fill(DRAFT)
  page.get_by_role('button',name='Chat tools',exact=True).click()
  dialog.get_by_role('group',name='Web search mode').get_by_role('button',name='On',exact=True).click()
  page.keyboard.press('Escape')
  connector.click()
  expect(dialog.get_by_role('combobox',name='Read-only tool')).to_have_value('gmail')
  expect(dialog.get_by_role('textbox',name='Query')).to_have_value('fixture project status')
  run=dialog.get_by_role('button',name='Run approved read');expect(run).to_be_disabled();assert not reads
  dialog.get_by_role('checkbox',name='I approve this specific read',exact=False).check();run.click()
  preview=dialog.locator('pre');expect(preview).to_contain_text('Fixture mailbox evidence')
  exact=preview.inner_text();assert len(reads)==1 and len(provider)==1
  dialog.get_by_role('button',name='Use reviewed result & continue').click()
  page.get_by_text('Fixture answer 2.',exact=True).wait_for(timeout=20000)
  assert provider[1]['context'][0]['text']==exact
  expect(box).to_have_value(DRAFT);expect(page.locator('.staged-context')).to_contain_text('Plugin: Calculator')
  assert not web and len(reads)==1
  # Manual setting disables automatic model tool selection while manual UI remains.
  page.get_by_role('button',name='Chat tools',exact=True).click()
  dialog.locator('summary').filter(has_text='Automatic tools').click()
  dialog.get_by_role('group',name='Automatic tool mode').get_by_role('button',name='Manual').click()
  dialog.get_by_role('group',name='Web search mode').get_by_role('button',name='Off',exact=True).click()
  page.keyboard.press('Escape')
  page.get_by_role('button',name='Remove Plugin: Calculator').click()
  box.fill('Manual task only');page.get_by_role('button',name='Send message').click();page.get_by_text('Fixture answer 3.',exact=True).wait_for()
  assert len(provider)==3
  page.get_by_role('button',name='Chat tools',exact=True).click()
  dialog.locator('summary').filter(has_text='Automatic tools').click()
  dialog.get_by_role('group',name='Automatic tool mode').get_by_role('button',name='Auto').click()
  page.keyboard.press('Escape')
  box.fill(MCP_TASK);page.get_by_role('button',name='Send message').click()
  mcpButton=page.get_by_role('button',name='Review MCP request');expect(mcpButton).to_be_enabled(timeout=20000);mcpButton.click()
  tool=dialog.get_by_role('region',name='External MCP tool')
  expect(tool.get_by_role('textbox',name='MCP tool intent')).to_have_value('Find the fixture guide')
  direct=tool.get_by_role('button',name='Approve discovery & select tool')
  expect(direct).to_be_disabled();assert not remote and not auth_writes
  token=tool.get_by_role('textbox',name='Scoped bearer token');token.fill(TOKEN)
  tool.get_by_role('button',name='Save scoped token to account').click()
  expect(tool.get_by_text('Connected to this exact endpoint.',exact=False)).to_be_visible()
  expect(token).to_have_value('');assert len(auth_writes)==1 and not remote
  direct.click()
  expect(tool.get_by_text('Model suggestion · not executed')).to_be_visible(timeout=15000)
  expect(tool.get_by_role('combobox',name='External MCP tool')).to_have_value('lookup')
  args=tool.get_by_role('textbox',name='Tool arguments');assert json.loads(args.input_value())=={'query':'suggested fixture'}
  assert len(remote)==1
  oneclick=tool.get_by_role('button',name='Approve & run this exact tool');expect(oneclick).to_be_visible()
  args.fill('{"query":"modified"}');expect(oneclick).to_have_count(0)
  args.fill('{"query":"suggested fixture"}')
  # Exact formatted suggestion is the reviewed approval identity.
  args.fill(json.dumps({'query':'suggested fixture'},indent=2))
  expect(oneclick).to_be_visible();oneclick.click()
  preview=tool.locator('.plugin-result').last;expect(preview).to_contain_text('Synthetic remote evidence')
  exact=preview.inner_text()
  assert len(remote)==2 and len(provider)==4
  tool.get_by_role('button',name='Use reviewed result & continue').click();page.get_by_text('Fixture answer 5.',exact=True).wait_for()
  assert provider[4]['context'][0]['text']==exact and not web
  # Older proposal may still be manually reviewed, but cannot continue a later task.
  connector.click();run=dialog.get_by_role('button',name='Run approved read');expect(run).to_be_disabled()
  dialog.get_by_role('checkbox',name='I approve this specific read',exact=False).check();run.click()
  expect(dialog.get_by_role('button',name='Attach reviewed result to this message')).to_be_visible()
  assert not dialog.get_by_role('button',name='Use reviewed result & continue').count()
  page.keyboard.press('Escape')
  assert len(reads)==2 and len(remote)==2 and len(provider)==5 and not web and not unexpected
  assert TOKEN not in page.evaluate('JSON.stringify(localStorage)+JSON.stringify(sessionStorage)')
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not errors,errors
  print(f'{width}px: native connector proposal, exact review/continue + draft isolation, manual mode, saved bearer credential, explicit one-click discovery and exact suggestion call, old attach only, no public search',flush=True)
  page.close()
 browser.close()
