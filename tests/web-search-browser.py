"""Actual UI, mocked Tavily and chat generation; no real credentials, external calls or charges."""
import os,json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
BASE=os.environ['MEGAN_WEB_SEARCH_URL']
KEY='tvly-fixture_test_key_123456789'
ORKEY='sk-or-v1-'+'b'*32
QUERY='Latest public Next.js release'
PRIVATE='PRIVATE CHAT TASK DETAILS'
EXCERPT='Fixture release notes explain the latest version.'
EVIDENCE={'query':QUERY,'checkedAt':'2026-12-29T00:00:00.000Z','sources':[{'id':1,'title':'Official release notes','url':'https://nextjs.org/blog','excerpt':EXCERPT}]}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 for width in [1440,390,320]:
  page=b.new_page(viewport={'width':width,'height':844},reduced_motion='reduce')
  searches=[]; chats=[];outs=[]
  def route(r):
   req=r.request;u=urlparse(req.url)
   if not req.url.startswith(BASE):outs.append(req.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False,'google':False}})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/web/search':
    d=req.post_data_json;searches.append(d)
    assert d=={'query':QUERY,'key':KEY,'freePlanConfirmed':True}
    assert PRIVATE not in json.dumps(d)
    return r.fulfill(status=200 if len(searches)==2 else 429,json=EVIDENCE if len(searches)==2 else {'error':'Search credit limit reached.'})
   if u.path=='/api/chat':
    d=req.post_data_json;chats.append(d)
    assert KEY not in json.dumps(d)
    n=len(chats);actual='example/a:free' if n==1 else 'example/b:free'
    ev=[{'type':'route','modelId':actual,'provider':'openrouter','fallback':False,'reasoning':False}]
    ev+=[{'type':'delta','content':'Based on source [S1]. ' if n==1 else 'The same source supports this conclusion.'}]
    ev+=[{'type':'error','status':429,'error':'Model-specific capacity','modelExit':{'modelId':actual,'reason':'provider-capacity'}}] if n==1 else [{'type':'done','modelId':actual,'provider':'openrouter','latency':1,'truncated':False}]
    return r.fulfill(content_type='application/x-ndjson',body='\n'.join(json.dumps(e) for e in ev)+'\n')
   if req.method not in ['GET','HEAD']:return r.abort()
   return r.continue_()
  page.route('**/*',route)
  page.goto(BASE+'/workspace',wait_until='networkidle')
  page.get_by_role('button',name='Connect API key',exact=True).click()
  page.get_by_label('OpenRouter',exact=True).fill(ORKEY)
  page.get_by_role('button',name='Apply connections').click()
  page.get_by_role('textbox',name='Message Megan').fill(PRIVATE)
  page.get_by_role('button',name='Search web',exact=True).click()
  panel=page.get_by_role('region',name='Web search')
  panel.get_by_label('Search query').fill(QUERY)
  panel.get_by_label('Tavily API key').fill(KEY)
  assert panel.get_by_role('button',name='Search (1 credit)').is_disabled()
  panel.get_by_role('checkbox').check()
  panel.get_by_role('button',name='Search (1 credit)').click()
  panel.get_by_role('alert').get_by_text('Search credit limit reached.').wait_for()
  assert not chats and panel.get_by_role('button',name='Attach sources').count()==0
  panel.get_by_role('button',name='Search (1 credit)').click()
  panel.get_by_role('link',name='[S1] Official release notes',exact=False).wait_for()
  assert panel.get_by_role('link',name='[S1] Official release notes',exact=False).get_attribute('href')=='https://nextjs.org/blog'
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  panel.get_by_role('button',name='Attach sources').click()
  page.locator('.staged-context').wait_for()
  assert page.get_by_role('textbox',name='Message Megan').input_value()==PRIVATE
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Answer completed in 2 free-model parts.').wait_for(timeout=60000)
  assert len(searches)==2 and len(chats)==2
  assert chats[0]['context']==chats[1]['context']
  assert chats[0]['context'][0]['kind']=='web' and json.loads(chats[0]['context'][0]['text'])==EVIDENCE
  assert PRIVATE in chats[0]['messages'][-1]['content']
  assert KEY not in page.evaluate('JSON.stringify(sessionStorage)+JSON.stringify(localStorage)')
  assert EXCERPT not in page.evaluate('JSON.stringify(sessionStorage)+JSON.stringify(localStorage)')
  assert page.locator('.message.user').count()==1 and page.locator('.message.assistant').count()==1
  assert not outs,outs
  print(f'PASS {width}px: explicit free search, no key or chat sent in wrong payload, 429 visible, safe source links, same sources through automatic handoff, guest retention and no overflow')
  page.close()
 b.close()
