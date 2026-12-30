"""Mocked connector-chat regression. MEGAN_URL=http://127.0.0.1:PORT python tests/connector-chat-browser.py
No real private connector access, provider calls, database writes, or secrets. Routes are intercepted.
"""
import os,json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, Error
BASE=os.environ['MEGAN_URL'].rstrip('/')
A='f1000000-0000-4000-8000-000000000001'
B='f1000000-0000-4000-8000-000000000002'
scope={'id':A}
reads=[];chats=[];held=[]
PRIVATE='fixture-private-review-12345'
LATE='late-fixture-should-not-stage'
def api(r):
 req=r.request
 if not req.url.startswith(BASE):return r.abort()
 u=urlparse(req.url)
 def reply(data,status=200):return r.fulfill(status=status,json=data)
 if u.path=='/api/account':
  return reply({'configured':True,'user':{'id':scope['id'],'email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False,'tavily':False}})
 if u.path=='/api/health':
  return reply({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
 if u.path=='/api/connectors':
  if req.method=='GET':return reply({'signedIn':True,'accountId':scope['id'],'googleConfigured':False,'connected':['github'] if scope['id']==A else []})
  body=req.post_data_json;reads.append(body)
  if body['expectedAccountId']!=scope['id']:return reply({'error':'Account changed.'},401)
  assert body['approved'] is True
  if body['query']=='defer':
   held.append(r);return
  if body['action']=='tool-read':
   assert body['connector']=='github';return reply({'items':[{'title':'fixture/repo','detail':PRIVATE}]})
  assert body['action']=='mcp-call';return reply({'document':{'title':'OpenAI documentation search','text':'Public fixture search','source':'https://developers.openai.com/mcp','truncated':False}})
 if u.path=='/api/chat':
  chats.append(req.post_data_json)
  return r.fulfill(status=200,content_type='application/x-ndjson',body=''.join(json.dumps(e)+'\n' for e in [{'type':'delta','content':'Fixture answer.'},{'type':'done','modelId':'test/model:free','provider':'openrouter','latency':1,'truncated':False}]))
 if u.path.startswith('/api/conversations'):
  if req.method=='GET':return reply({'conversations':[]})
  return reply({'error':'Fixture deliberately does not persist data.'},409)
 if u.path.startswith('/api/'):
  return reply({})
 return r.continue_()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 page.route('**/*',api)
 page.goto(BASE+'/workspace')
 page.get_by_text('fixture@example.invalid',exact=True).wait_for(state='attached')
 def open_connector():
  page.get_by_role('button',name='Chat tools',exact=True).click();page.get_by_role('button',name='Connected apps & MCP',exact=True).click()
 def open_tool(tool,query):
  open_connector()
  panel=page.locator('.connector-chat-tools')
  panel.get_by_label('Read-only tool').select_option(tool)
  panel.get_by_label('Query',exact=True).fill(query)
  run=panel.get_by_role('button',name='Run approved read')
  assert run.is_disabled()
  panel.get_by_role('checkbox').check()
  assert run.is_enabled()
  return panel,run
 panel,run=open_tool('github','test repo')
 assert not reads and not chats
 run.click()
 panel.get_by_text(PRIVATE,exact=False).wait_for()
 assert not chats and not page.locator('.staged-context').count()
 panel.get_by_role('button',name='Attach reviewed result to this message').click()
 page.locator('.staged-context').get_by_text('GitHub results (read-only)',exact=False).wait_for()
 assert not chats
 page.get_by_role('textbox',name='Message Megan').fill('Summarize these results')
 page.get_by_role('button',name='Send message').click()
 page.get_by_text('Fixture answer.',exact=True).wait_for()
 assert PRIVATE in chats[0]['context'][0]['text']
 assert chats[0]['accountId']==A
 # Reset conversation, then delay a connector response and close the panel.
 page.get_by_role('button',name='New conversation').click()
 panel,run=open_tool('search_openai_docs','defer')
 run.click()
 page.wait_for_function("document.querySelector('.connector-chat-tools').innerText.includes('Reading')")
 # Closing aborts the fetch, or prevents an already-completed response reappearing.
 page.get_by_role('button',name='Chat tools',exact=True).click()
 assert not panel.get_by_role('button',name='Attach reviewed result to this message').count()
 if held:
  try:held.pop().fulfill(json={'document':{'title':'late','text':LATE,'source':'https://developers.openai.com/mcp','truncated':False}})
  except Error:pass
 panel,run=open_tool('search_openai_docs','second read')
 run.click()
 panel.get_by_text('Public fixture search',exact=False).wait_for()
 assert LATE not in panel.inner_text()
 # Switch accounts as a real sign-in would (reload). Unattached and staged A data must not carry.
 scope['id']=B
 page.reload()
 page.get_by_text('fixture@example.invalid',exact=True).wait_for(state='attached')
 assert PRIVATE not in page.locator('body').inner_text()
 assert not page.locator('.staged-context').count()
 open_connector()
 panel=page.locator('.connector-chat-tools')
 panel.get_by_label('Read-only tool').wait_for()
 assert panel.locator('option[value=github]').count()==0
 panel.get_by_label('Read-only tool').select_option('search_openai_docs')
 panel.get_by_label('Query',exact=True).fill('allowed public read')
 panel.get_by_role('checkbox').check()
 panel.get_by_role('button',name='Run approved read').click()
 panel.get_by_text('Public fixture search',exact=False).wait_for()
 assert reads[-1]['expectedAccountId']==B
 assert len(chats)==1
 browser.close()
print('PASS chat connectors: approved read, review before staging, attach then send, cancel stale result, account transition isolation')
