"""Mocked account/NDJSON/connector read fixtures: no external service or credentials."""
import os,json
from datetime import datetime,timezone
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.environ.get('MEGAN_AUTOTOOLS_URL','http://127.0.0.1:4187')
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
MODEL='test/model:free'
PACKAGE={'id':'fixture-docs','name':'Fixture Docs','description':'Fixture read service','version':'1','skills':[],'servers':[{'id':'lookup','url':'https://docs.fixture.org/mcp','protocol':'auto','auth':'none'}],'warnings':[]}
def summary(id,row):
 return {'id':id,'title':row['title'],'modelId':row['modelId'],'messageCount':len(row['messages']),'revision':row['revision'],'updatedAt':row['updatedAt']}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 for width in tuple(map(int,os.environ.get('MEGAN_AUTOTOOLS_WIDTHS','1440,390,320').split(','))):
  page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce')
  rows={};reads=[];provider=[];unexpected=[];errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   req=r.request;u=urlparse(req.url)
   def reply(d,status=200):return r.fulfill(status=status,json=d)
   if not req.url.startswith(BASE):unexpected.append(req.url);return r.abort()
   if u.path=='/api/account':return reply({'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False}})
   if u.path=='/api/health':return reply({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path.startswith('/api/account/conversations'):
    assert parse_qs(u.query)['accountId']==[ACCOUNT]
    id=u.path.split('/')[-1] if u.path.count('/')>3 else None
    if req.method=='GET':
     if id is None:return reply({'conversations':[summary(k,v) for k,v in rows.items()]})
     row=rows[id];return reply({'conversation':summary(id,row),'messages':row['messages'],'systemPrompt':row['systemPrompt']})
    assert req.method=='PUT'
    body=req.post_data_json;revision=rows.get(id,{}).get('revision',0);assert body['expectedRevision']==revision
    rows[id]={**body,'revision':revision+1,'updatedAt':datetime.now(timezone.utc).isoformat()}
    return reply({'conversation':summary(id,rows[id])},201)
   if u.path=='/api/chat':
    d=req.post_data_json;provider.append(d);assert d['accountId']==ACCOUNT
    if d.get('stream'):
     assert d.get('autoTools') is True
     events=[{'type':'route','modelId':MODEL,'provider':'openrouter','fallback':False,'reasoning':False}]
     if len(provider)==1:
      events.extend([{'type':'tool','name':'calculate','status':'running','summary':'Evaluating calculate…'},{'type':'tool','name':'calculate','status':'completed','summary':'Arithmetic calculated locally.'},{'type':'tool','name':'request_docs_read','status':'approval-required','summary':'No external request performed.','proposal':{'kind':'docs','tool':'search_openai_docs','query':'API streaming examples'}},{'type':'tool','name':'request_mcp_read','status':'approval-required','summary':'No external request performed.','proposal':{'kind':'mcp','pluginId':'fixture-docs','serverId':'lookup','intent':'Find the public API guide'}}])
     else:
      assert any('Fixture public documentation evidence' in c.get('text','') for c in d.get('context',[]))
     events.extend([{'type':'delta','content':'The calculated answer is 72. Review the external reads.'},{'type':'done','modelId':MODEL,'provider':'openrouter','latency':1,'truncated':False}])
     return r.fulfill(content_type='application/x-ndjson',body=''.join(json.dumps(e)+'\n' for e in events))
    assert 'autoTools' not in d
    return reply({'reply':'Comparison result','modelId':MODEL})
   if u.path=='/api/connectors':
    if req.method=='GET':return reply({'signedIn':True,'accountId':ACCOUNT,'connected':[]})
    body=req.post_data_json;reads.append(body)
    assert body=={'action':'mcp-call','server':'openai-docs','tool':'search_openai_docs','query':'API streaming examples','approved':True,'expectedAccountId':ACCOUNT}
    return reply({'document':{'title':'OpenAI documentation search','text':'Fixture public documentation evidence','source':'https://developers.openai.com/mcp','truncated':False}})
   if u.path=='/api/account/plugins':return reply({'installed':['calculator','developer-docs']})
   if u.path=='/api/account/third-party-plugins':
    assert req.method=='GET','Unexpected automatic MCP action'
    return reply({'revision':1,'plugins':[PACKAGE]})
   if u.path.startswith('/api/'):return reply({'models':[],'conversations':[],'skills':[]})
   return r.continue_()
  page.route('**/*',route)
  page.goto(BASE+'/workspace',wait_until='domcontentloaded',timeout=120000)
  page.get_by_text('Synced to your account',exact=True).wait_for(state='attached',timeout=60000)
  box=page.get_by_role('textbox',name='Message Megan');box.fill('Calculate eight times nine');page.get_by_role('button',name='Send message').click()
  activity=page.get_by_role('region',name='Tool activity')
  expect(activity).to_contain_text('Arithmetic calculated locally.',timeout=15000)
  expect(activity).to_contain_text('Approval required')
  expect(activity.get_by_role('button',name='Review docs read')).to_be_enabled()
  assert not reads
  # MCP opens the exact installed server, but no discovery/call until separate user approval.
  activity.get_by_role('button',name='Review MCP request').click()
  mcp=page.get_by_role('region',name='External MCP tool')
  expect(mcp).to_contain_text('https://docs.fixture.org/mcp',timeout=15000)
  expect(mcp.get_by_role('button',name='Discover tools')).to_be_disabled()
  assert not reads
  page.keyboard.press('Escape')
  expect(page.get_by_role('dialog',name='Chat tools')).not_to_be_visible()
  # Documentation request prefilled, checkbox never preapproved.
  activity.get_by_role('button',name='Review docs read').click()
  dialog=page.get_by_role('dialog',name='Chat tools')
  expect(dialog.get_by_role('textbox',name='Query')).to_have_value('API streaming examples',timeout=15000)
  run=dialog.get_by_role('button',name='Run approved read')
  expect(run).to_be_disabled();assert not reads
  dialog.get_by_role('checkbox',name='I approve this specific read',exact=False).check();run.click()
  expect(dialog).to_contain_text('Fixture public documentation evidence')
  assert len(reads)==1
  dialog.get_by_role('button',name='Attach reviewed result to this message').click()
  expect(page.locator('.staged-context')).to_contain_text('OpenAI documentation search (MCP)')
  expect(box).to_have_value('Use the reviewed tool result to continue my previous request.')
  # Nothing attached is sent until user clicks Send.
  assert len(provider)==1
  page.get_by_role('button',name='Send message').click()
  page.locator('.message.assistant').nth(1).get_by_text('The calculated answer is 72.',exact=False).wait_for(timeout=15000)
  page.get_by_text('Synced to your account',exact=True).wait_for(state='attached',timeout=15000)
  assert len(provider)==2
  # Saved proposals remain in the original assistant message, not in guest session storage.
  id=next(iter(rows));saved=rows[id]
  assert len(saved['messages'][1]['toolActivity'])==4
  assert 'API streaming examples' not in page.evaluate('JSON.stringify(sessionStorage)+JSON.stringify(localStorage)')
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.reload(wait_until='domcontentloaded')
  page.get_by_text('Synced to your account',exact=True).wait_for(state='attached',timeout=30000)
  if width<700:
   nav=page.get_by_role('button',name='Open navigation');nav.click();expect(nav).to_have_attribute('aria-expanded','true');page.wait_for_timeout(400)
  page.get_by_role('button',name='Calculate eight times nine',exact=True).click()
  expect(page.get_by_role('region',name='Tool activity')).to_contain_text('API streaming examples',timeout=15000)
  assert not errors,errors
  # No real third-party or provider domain was reached by any mocked request.
  assert not unexpected,unexpected
  print(f'{width}px: local tool completion, exact unapproved MCP/docs proposals, manually approved docs read, reviewed attachment and saved history',flush=True)
  page.close()
 browser.close()
