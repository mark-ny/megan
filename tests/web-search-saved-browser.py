"""Saved connection and second-device automatic search, mocked encrypted-vault API contract."""
import os,json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
BASE=os.environ['MEGAN_WEB_SEARCH_URL']
KEY='tvly-fixture_test_key_123456789'
USER='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
saved=False; searches=[]; chats=[]; records={}
def setup(page):
 def route(r):
  global saved
  u=urlparse(r.request.url);req=r.request
  if not req.url.startswith(BASE):return r.abort()
  if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':USER,'email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False,'tavily':saved},'vaultAvailable':True})
  if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path=='/api/account/connections':
   assert req.post_data_json=={'accountId':USER,'tavily':KEY,'tavilyFreePlanConfirmed':True}, req.post_data_json
   saved=True
   return r.fulfill(json={'keys':{'openrouter':True,'google':False,'tavily':True}})
  if u.path.startswith('/api/account/conversations'):
   if req.method=='GET':return r.fulfill(json={'conversations':[]})
   d=req.post_data_json
   cid=u.path.split('/')[-1];row={**d,'revision':d['expectedRevision']+1}
   records[cid]=row
   return r.fulfill(json={'conversation':{'id':cid,'title':d['title'],'modelId':d['modelId'],'messageCount':len(d['messages']),'revision':row['revision'],'updatedAt':'2026-12-29T00:00:00.000Z'}})
  if u.path=='/api/web/search':
   d=req.post_data_json;searches.append(d)
   assert d=={'query':['top liked cars','open website tenders in Zambia'][len(searches)-1],'accountId':USER},d
   return r.fulfill(json={'query':d['query'],'checkedAt':'2026-12-29T00:00:00.000Z','sources':[{'id':1,'title':'Public car ranking fixture','url':'https://example.org/public-car-rankings','excerpt':'Synthetic car-ranking test result.'}]})
  if u.path=='/api/chat':
   d=req.post_data_json;chats.append(d)
   assert KEY not in json.dumps(d) and d['accountId']==USER
   model='test/free:free'
   return r.fulfill(content_type='application/x-ndjson',body='\n'.join(json.dumps(e) for e in [{'type':'route','modelId':model,'provider':'openrouter','fallback':False,'reasoning':False},{'type':'delta','content':'Public answer [S1].'},{'type':'done','provider':'openrouter','modelId':model,'latency':1,'truncated':False}])+'\n')
  if req.method not in ['GET','HEAD']:return r.abort()
  return r.continue_()
 page.route('**/*',route)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 a=b.new_page(viewport={'width':1440,'height':844},reduced_motion='reduce');setup(a);a.goto(BASE+'/workspace',wait_until='networkidle')
 a.get_by_role('button',name='Connections',exact=True).last.click()
 a.get_by_label('Tavily Web Search',exact=True).fill(KEY)
 a.get_by_text('My Tavily account is on the free Researcher plan',exact=False).click()
 a.get_by_text('Save new keys to my account for all my devices',exact=False).click()
 a.get_by_role('button',name='Apply connections').click()
 a.get_by_text('Keys saved privately',exact=False).wait_for()
 assert saved and not searches
 a.close()
 m=b.new_page(viewport={'width':390,'height':844},reduced_motion='reduce');setup(m);m.goto(BASE+'/workspace',wait_until='networkidle')
 m.get_by_role('button',name='Connections',exact=True).last.click()
 assert m.locator('#tavily-key').input_value()==''
 assert m.locator('label[for=tavily-key]').get_by_text('Saved in your account').count()==1
 m.get_by_role('button',name='Close connections').click()
 m.get_by_role('textbox',name='Message Megan').fill('search for me top liked cars')
 assert not searches
 m.get_by_role('button',name='Send message').click()
 m.get_by_text('Public answer [S1].',exact=False).wait_for()
 m.get_by_text('Synced to your account',exact=True).wait_for(state='attached',timeout=30000)
 assert len(searches)==1 and len(chats)==1
 # Preserve the existing procurement route, and verify ordinary chat Send as a second turn.
 m.get_by_role('textbox',name='Message Megan').fill('Search for open website tenders in Zambia')
 assert len(searches)==1
 m.get_by_role('button',name='Send message').click()
 m.get_by_text('Public answer [S1].',exact=False).last.wait_for()
 m.wait_for_function("document.querySelectorAll('.message.assistant').length === 2 && !document.querySelector('.thinking')",timeout=30000)
 assert len(searches)==2 and len(chats)==2
 assert KEY not in m.evaluate('JSON.stringify(sessionStorage)+JSON.stringify(localStorage)')
 assert any(row.get('messages',[{}])[0].get('context',[{}])[0].get('kind')=='web' for row in records.values())
 print('PASS: opted-in signed-in connection saved once; second-device key is not returned, automatic fresh search sends only query/account ID, immutable context saved privately, no typing call',flush=True)
 b.close()
