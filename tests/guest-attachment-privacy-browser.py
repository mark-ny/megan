"""Guest retention and signed-in transition regression; synthetic references only."""
import os,json,copy
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
BASE=os.environ['MEGAN_GUEST_PRIVACY_URL']
KEY='sk-or-v1-'+'a'*32
REF='PRIVATE_LOCAL_REFERENCE_ABC123'
CARD='PRIVATE_CLARIFICATION_987'
SIGNED='PRIVATE_SIGNED_REFERENCE_456'
scope={'user':None}
calls=[];saved={}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 def route(r):
  req=r.request
  if not req.url.startswith(BASE):return r.abort()
  url=urlparse(req.url)
  def reply(data,status=200):return r.fulfill(json=data,status=status)
  if url.path=='/api/account':return reply({'configured':True,'user':scope['user'],'keys':{'openrouter':bool(scope['user']),'google':False}})
  if url.path=='/api/health':return reply({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if url.path.startswith('/api/account/conversations'):
   assert scope['user'] and parse_qs(url.query)['accountId']==[scope['user']['id']]
   if url.path=='/api/account/conversations':return reply({'conversations':[x['conversation'] for x in saved.values()]})
   cid=url.path.rsplit('/',1)[1]
   if req.method=='PUT':
    d=req.post_data_json;previous=saved.get(cid,{}).get('conversation',{}).get('revision',0)
    assert d['expectedRevision']==previous
    summary={'id':cid,'title':d['title'],'modelId':d['modelId'],'messageCount':len(d['messages']),'revision':previous+1,'updatedAt':'2026-12-29T00:00:00Z'}
    saved[cid]={'conversation':summary,'messages':copy.deepcopy(d['messages']),'systemPrompt':d['systemPrompt']}
    return reply({'conversation':summary},200 if previous else 201)
   return reply(saved[cid]) if cid in saved else reply({'error':'Not found'},404)
  if url.path=='/api/chat':
   d=req.post_data_json;calls.append(d);n=len(calls)
   model='example/fixture:free';events=[{'type':'route','provider':'openrouter','modelId':model,'fallback':False,'reasoning':False}]
   done={'type':'done','provider':'openrouter','modelId':model,'latency':1,'truncated':False}
   if n in (1,2):
    events+=[{'type':'delta','content':'Visible partial '+str(n)+'. '},{'type':'error','status':429,'error':'Shared rate limit.'}]
   elif n==3:events+=[{**done,'clarification':[{'prompt':'Choose a style?','kind':'essential','options':['Clean','Bold']}]}]
   elif n==4:events+=[{'type':'delta','content':'Visible clarified answer.'},{'type':'error','status':429,'error':'Shared rate limit.'}]
   else:events+=[{'type':'delta','content':'Signed-in completed response.'},done]
   return r.fulfill(status=200,content_type='application/x-ndjson',body='\n'.join(json.dumps(e) for e in events)+'\n')
  if req.method not in ('GET','HEAD'):return r.abort()
  r.continue_()
 page.route('**/*',route)
 def open_page():
  page.goto(BASE+'/workspace',wait_until='networkidle')
  page.get_by_role('textbox',name='Message Megan').wait_for()
 def connect():
  page.get_by_role('button',name='Connect API key',exact=True).click()
  page.get_by_label('OpenRouter',exact=True).fill(KEY)
  page.get_by_role('button',name='Apply connections').click()
 def send(prompt):
  page.get_by_role('textbox',name='Message Megan').fill(prompt)
  page.get_by_role('button',name='Send message').click()
 def attach(text):
  page.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Knowledge',exact=True).click()
  page.locator('#knowledge-files').set_input_files({'name':'fixture-notes.txt','mimeType':'text/plain','buffer':text.encode()})
  page.get_by_text('1 source imported.',exact=True).wait_for()
  page.get_by_role('textbox',name='Search document text').fill(text)
  page.get_by_role('checkbox',name='Select',exact=False).check()
  page.get_by_role('button',name='Attach 1 excerpt').click()
  page.locator('.staged-context').wait_for()
 def storage():
  return page.evaluate("sessionStorage.getItem('megan_tasks_v2_byok')||''")
 open_page();connect();attach(REF);send('Guest reference task')
 page.get_by_text('Incomplete response',exact=True).last.wait_for()
 assert REF in calls[0]['context'][0]['text']
 page.get_by_role('button',name='Continue',exact=True).click()
 page.get_by_text('Visible partial 2.',exact=False).wait_for()
 page.get_by_text('Incomplete response',exact=True).last.wait_for()
 assert calls[1]['context']==calls[0]['context']
 assert REF not in storage() and 'Visible partial' in storage() and KEY not in storage()
 # Simulate an old version snapshot with raw attachment content on storage.
 # Recovery must sanitize it before loading or re-saving.
 page.evaluate('''(value)=>{const k='megan_tasks_v2_byok';const j=JSON.parse(sessionStorage.getItem(k));const first=Object.values(j)[0];first.messages[0].context=[{title:'old reference',text:value}];sessionStorage.setItem(k,JSON.stringify(j));}''',REF)
 page.reload(wait_until='networkidle')
 page.get_by_role('button',name='Guest reference task',exact=True).click()
 page.get_by_text('Original private context unavailable',exact=True).wait_for()
 assert REF not in storage() and 'Visible partial' in storage()
 assert page.get_by_role('button',name='Continue',exact=True).count()==0
 assert len(calls)==2
 # Pending clarification without a private reference is usable in the active
 # guest tab. Its submitted answer must not be retained across a refresh.
 connect();send('Guest clarification task')
 form=page.get_by_role('form',name='Clarification questions');form.wait_for()
 form.get_by_label('Other',exact=True).check()
 form.get_by_role('textbox',name='Answer question 1').fill(CARD)
 form.get_by_role('button',name='Continue task').click()
 page.get_by_text('Visible clarified answer.',exact=False).wait_for()
 page.get_by_text('Incomplete response',exact=True).last.wait_for()
 assert calls[3]['clarificationAnswers'][0]['answers']==[CARD]
 assert CARD not in storage() and 'Visible clarified answer' in storage()
 page.reload(wait_until='networkidle')
 page.get_by_role('button',name='Guest reference task',exact=True).click()
 # Guest chat title is the first turn; the latest card answer is unavailable.
 page.get_by_text('Original private context unavailable',exact=True).wait_for()
 assert CARD not in storage() and REF not in storage()
 assert len(calls)==4
 # Simulated verified sign-in: old guest session storage cannot enter account
 # history, and signed-in selected context is still sent to private save API.
 scope['user']={'id':'signed-fixture','email':'signed@example.invalid'}
 page.reload(wait_until='networkidle')
 page.get_by_text('signed@example.invalid',exact=True).wait_for(state='attached')
 page.wait_for_function("sessionStorage.getItem('megan_tasks_v2_byok')===null")
 assert page.get_by_role('button',name='Guest reference task',exact=True).count()==0
 assert not saved
 attach(SIGNED);send('Signed reference task')
 page.get_by_text('Signed-in completed response.',exact=True).wait_for()
 for _ in range(80):
  if any(any(m.get('context') and SIGNED in m['context'][0]['text'] for m in row['messages']) for row in saved.values()):break
  page.wait_for_timeout(100)
 else:raise AssertionError('Signed-in reference snapshot not saved')
 assert calls[-1]['context'][0]['text'].find(SIGNED)>=0
 assert storage()==''
 print('PASS guest active retry retains reference; session snapshots and historical migration strip private attachment/clarification answers and block incorrect reload recovery; sign-in clears guest; signed-in snapshot preserved')
 browser.close()
