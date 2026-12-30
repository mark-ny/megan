"""Real browser UI, deterministic fixture responses; no Tavily or model calls."""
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
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False,'google':False,'tavily':False}})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/web/search':
    d=req.post_data_json;searches.append(d)
    assert d=={'query':QUERY,'key':KEY,'freePlanConfirmed':True},d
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
  page.get_by_label('Tavily Web Search',exact=True).fill(KEY)
  page.get_by_text('My Tavily account is on the free Researcher plan',exact=False).click()
  page.get_by_role('button',name='Apply connections').click()
  assert not searches
  prompt=page.get_by_role('textbox',name='Message Megan')
  prompt.fill('Search the web for '+QUERY)
  assert page.get_by_role('button',name='Search web',exact=True).get_attribute('aria-pressed')=='true'
  assert not searches
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Search credit limit reached.',exact=False).wait_for()
  assert not chats and prompt.input_value()=='Search the web for '+QUERY
  prompt.fill(PRIVATE)
  page.get_by_role('button',name='Search web',exact=True).click()
  page.get_by_role('button',name='Chat tools',exact=True).click();page.get_by_role('button',name='Edit public search query').click()
  page.get_by_role('region',name='Public search query').get_by_label('Public search query').fill(QUERY)
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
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
  page.reload(wait_until='networkidle')
  assert len(searches)==2
  assert page.get_by_role('button',name='Connect API key',exact=True).count()==1
  # A held search is aborted by the same Stop control before any inference.
  if width==1440:
   page.get_by_role('button',name='Connect API key',exact=True).click()
   page.get_by_label('OpenRouter',exact=True).fill(ORKEY)
   page.get_by_label('Tavily Web Search',exact=True).fill(KEY)
   page.get_by_text('My Tavily account is on the free Researcher plan',exact=False).click()
   page.get_by_role('button',name='Apply connections').click()
   page.evaluate('''() => { const f=window.fetch;window.fetch=(url,options)=>url==='/api/web/search'?new Promise((resolve,reject)=>{window.heldSearch=true;options.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true})}):f(url,options) }''')
   prompt.fill('Search the web for '+QUERY)
   page.get_by_role('button',name='Send message').click()
   page.wait_for_function('window.heldSearch===true')
   page.get_by_role('button',name='Stop response').click()
   page.get_by_text('Search stopped. Your message is still here.',exact=True).wait_for()
   assert prompt.input_value()=='Search the web for '+QUERY and len(chats)==2
  print(f'PASS {width}px: auto-search failure preserves input, explicit override only public query, no duplicate search through handoff, guest retention and no overflow/refresh search',flush=True)
  page.close()
 b.close()
