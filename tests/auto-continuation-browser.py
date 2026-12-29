"""Only mocked free model responses; zero provider network calls.
Long answers stay in a single turn; bounded rolling context does not cap total output."""
import json,os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_AUTO_URL','http://127.0.0.1:4122')
MODEL='openrouter/free'
ACTUAL='example/verified:free'
KEY='sk-or-v1-'+'f'*32
def line(events):return ''.join(json.dumps(x)+'\n' for x in events)
def part(i):return ('PART-'+str(i)+'-START '+('unique-'+str(i)+' text '*1800)+' PART-'+str(i)+'-END\n\n')
def done(truncated=False):return {'type':'done','provider':'openrouter','modelId':ACTUAL,'latency':1,'truncated':truncated}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 for width in [1440,390]:
  page=browser.new_page(viewport={'width':width,'height':844},reduced_motion='reduce')
  received=[]
  duplicate='duplicate entire segment '+('repeat exactly '*20)
  def route(r):
   u=r.request.url
   if u==BASE+'/api/chat':
    req=r.request.post_data_json
    received.append(req);i=len(received)
    ev=[{'type':'route','modelId':ACTUAL,'provider':'openrouter','fallback':False,'reasoning':True},{'type':'heartbeat'}]
    if i<=7:
     ev+=[{'type':'delta','content':part(i)}]
     if i==1:ev+=[{'type':'error','status':504,'error':'fixture hosting limit'}]
     else:ev+=[done(i!=7)]
    elif i<=9:ev+=[{'type':'delta','content':duplicate},done(True)]
    elif i==10:ev+=[{'type':'delta','content':'Explicit model answer.'},done()]
    else:ev+=[{'type':'delta','content':'Short fragment A. ' if i%2 else 'Short fragment B. '},done(True)]
    r.fulfill(content_type='application/x-ndjson',status=200,body=line(ev))
   elif u.startswith(BASE):r.continue_()
   else:r.abort()
  page.route('**/*',route)
  page.goto(BASE+'/workspace')
  assert page.get_by_label('Routing mode').count()==0
  assert page.get_by_role('checkbox',name='Allow one free fallback').count()==0
  assert page.get_by_role('checkbox',name='Auto-continue',exact=False).count()==0
  page.get_by_role('button',name='Connect API key',exact=True).click()
  page.get_by_label('OpenRouter',exact=True).fill(KEY)
  page.get_by_role('button',name='Apply connections').click()
  page.get_by_role('textbox',name='Message Megan').fill('Long fixture')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Answer completed in 7 free-model parts.').wait_for(timeout=90000)
  assert len(received)==7
  answer=page.locator('.message.assistant').last.inner_text()
  assert all('PART-'+str(i)+'-START' in answer and 'PART-'+str(i)+'-END' in answer for i in range(1,8))
  assert len(answer)>60000,len(answer)
  assert page.locator('.message.user').count()==1 and page.locator('.message.assistant').count()==1
  assert received[0]['modelId']==MODEL and received[0]['routing']=='reasoning'
  assert all(r['modelId']==ACTUAL and r['routing']=='selected' for r in received[1:])
  assert all(r['provider']=='openrouter' and r['allowGoogle']==False and r['allowFallback']==True for r in received)
  for r in received[1:]:
   assert r['messages'][-3]['content']=='Long fixture'
   assert len(r['messages'][-2]['content'])<=28000
   assert 'Continue exactly' in r['messages'][-1]['content']
   assert len(json.dumps(r).encode())<=300000
  page.get_by_role('textbox',name='Message Megan').fill('Duplicate-only fixture')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('The model produced no new text.',exact=False).wait_for(timeout=30000)
  assert len(received)==9,len(received)
  assert page.get_by_role('button',name='Continue',exact=True).is_visible()
  assert page.locator('.message.assistant').last.inner_text().count('duplicate entire segment')==1
  chosen=page.locator('#active-model option').evaluate_all("(options)=>options.find(o=>o.value.endsWith(':free')).value")
  page.locator('#active-model').select_option(chosen)
  page.get_by_role('textbox',name='Message Megan').fill('Explicit model fixture')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Explicit model answer.',exact=True).wait_for()
  assert len(received)==10 and received[9]['modelId']==chosen and received[9]['routing']=='selected'
  page.get_by_role('textbox',name='Message Megan').fill('Alternating short duplicate fixture')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('The model repeated an earlier continuation.',exact=False).wait_for(timeout=30000)
  assert len(received)==13 and page.locator('.message.assistant').last.inner_text().count('Short fragment A.')==1
  page.close()
  print(f'{width}px: seven parts >60k merge, exact task + bounded rolling tail, verified free model stickiness and duplicate-stop passed',flush=True)
 browser.close()
