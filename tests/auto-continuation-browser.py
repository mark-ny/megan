"""Only mocked free model responses; zero provider network calls.
Long answers stay in a single turn; bounded rolling context does not cap total output."""
import json,os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_AUTO_URL','http://127.0.0.1:4122')
MODEL='openrouter/free'
A='example/coder:free';B='example/reason:free';C='example/writer:free'
KEY='sk-or-v1-'+'f'*32
def line(events):return ''.join(json.dumps(x)+'\n' for x in events)
def part(i):return ('PART-'+str(i)+'-START '+('unique-'+str(i)+' text '*1800)+' PART-'+str(i)+'-END\n\n')
def done(actual,truncated=False):return {'type':'done','provider':'openrouter','modelId':actual,'latency':1,'truncated':truncated}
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
    actual=([A,B,C,B,C,B,C][i-1] if i<=7 else A if i in [8,14,15,16] else B if i in [9,12,17,19] else C if i in [13,21] else req['modelId'])
    ev=[{'type':'route','modelId':actual,'provider':'openrouter','fallback':False,'reasoning':True},{'type':'heartbeat'}]
    if i<=7:
     ev+=[{'type':'delta','content':part(i)}]
     if i==1:ev+=[{'type':'error','status':429,'error':'Model-specific provider capacity','modelExit':{'modelId':A,'reason':'provider-capacity'}}]
     else:ev+=[done(actual,i!=7)]
    elif i<=9:ev+=[{'type':'delta','content':duplicate},done(actual,True)]
    elif i==10:ev+=[{'type':'delta','content':'Explicit model answer.'},done(actual)]
    elif i<=13:ev+=[{'type':'delta','content':'Short fragment A. ' if i%2 else 'Short fragment B. '},done(actual,True)]
    elif i==14:ev+=[{'type':'error','status':429,'error':'Shared account rate limit.'}]
    elif i==15:ev+=[{'type':'error','status':402,'error':'Account billing limit.'}]
    elif i==16:ev+=[{'type':'error','status':503,'error':'Model temporarily unavailable','modelExit':{'modelId':A,'reason':'provider-unavailable'}}]
    elif i==17:ev+=[{'type':'delta','content':'Rotated before any output.'},done(actual)]
    elif i==18:ev+=[{'type':'delta','content':'Selected first model emitted this code. '},{'type':'error','status':429,'error':'Selected provider limit','modelExit':{'modelId':actual,'reason':'provider-capacity'}}]
    elif i==19:ev+=[{'type':'delta','content':'Second verified model finished the same answer.'},done(actual)]
    elif i==20:ev+=[{'type':'delta','content':'Selected model reached output length. '},done(actual,True)]
    else:ev+=[{'type':'delta','content':'Another verified model completed it.'},done(actual)]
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
  page.get_by_role('textbox',name='Message Megan').fill('Build a website in HTML')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Answer completed in 7 free-model parts.').wait_for(timeout=90000)
  assert len(received)==7
  answer=page.locator('.message.assistant').last.inner_text()
  assert all('PART-'+str(i)+'-START' in answer and 'PART-'+str(i)+'-END' in answer for i in range(1,8))
  assert len(answer)>60000,len(answer)
  assert page.locator('.message.user').count()==1 and page.locator('.message.assistant').count()==1
  assert received[0]['modelId']==MODEL and received[0]['routing']=='auto' and received[0]['autoTask']=='coding'
  assert all(r['modelId']==MODEL and r['routing']=='auto' and r['autoTask']=='coding' for r in received)
  assert all(A in r['rotation']['blocked'] for r in received[1:])
  assert [r['rotation']['previous'] for r in received[1:]]==[A,B,C,B,C,B]
  assert all(r['provider']=='openrouter' and r['allowGoogle']==False and r['allowFallback']==True for r in received)
  for r in received[1:]:
   assert r['messages'][-3]['content']=='Build a website in HTML'
   assert len(r['messages'][-2]['content'])<=28000
   assert 'Continue exactly' in r['messages'][-1]['content'] and 'Structured model handoff' in r['messages'][-1]['content']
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
  assert len(received)==10 and received[9]['modelId']==chosen and received[9]['routing']=='selected' and received[9]['autoRotate']==True
  page.get_by_role('textbox',name='Message Megan').fill('Alternating short duplicate fixture')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('The model repeated an earlier continuation.',exact=False).wait_for(timeout=30000)
  assert len(received)==13 and page.locator('.message.assistant').last.inner_text().count('Short fragment A.')==1
  page.locator('#active-model').select_option(MODEL)
  page.get_by_role('textbox',name='Message Megan').fill('Write a brand caption')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Shared account rate limit.',exact=True).wait_for()
  assert len(received)==14 and received[-1]['autoTask']=='writing'
  page.get_by_role('textbox',name='Message Megan').fill('Prove an equation')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Account billing limit.',exact=True).wait_for()
  assert len(received)==15 and received[-1]['autoTask']=='reasoning'
  page.get_by_role('textbox',name='Message Megan').fill('Explain the subject')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Rotated before any output.',exact=True).wait_for()
  assert len(received)==17 and received[-1]['rotation']['blocked']==[A]
  page.locator('#active-model').select_option(chosen)
  before_users=page.locator('.message.user').count()
  before_answers=page.locator('.message.assistant').count()
  page.get_by_role('textbox',name='Message Megan').fill('Build my manual model landing page')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Second verified model finished the same answer.',exact=False).wait_for()
  assert len(received)==19
  assert received[17]['modelId']==chosen and received[17]['routing']=='selected' and received[17]['autoRotate']==True
  assert received[18]['routing']=='auto' and received[18]['modelId']==MODEL and received[18]['rotation']['blocked']==[chosen] and received[18]['rotation']['previous']==chosen
  assert received[18]['messages'][-3]['content']=='Build my manual model landing page'
  assert 'Selected first model emitted this code.' in page.locator('.message.assistant').last.inner_text()
  assert page.locator('.message.user').count()==before_users+1 and page.locator('.message.assistant').count()==before_answers+1
  page.get_by_role('textbox',name='Message Megan').fill('Continue a long answer from my manual model')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Another verified model completed it.',exact=False).wait_for()
  assert len(received)==21 and received[19]['modelId']==chosen and received[19]['routing']=='selected'
  assert received[20]['modelId']==MODEL and received[20]['routing']=='auto' and received[20]['rotation']['previous']==chosen and received[20]['rotation']['blocked']==[]
  assert 'Selected model reached output length.' in page.locator('.message.assistant').last.inner_text()
  assert all(r['provider']=='openrouter' and r['allowGoogle']==False for r in received)
  page.close()
  print(f'{width}px: seven parts >60k merge, exact task + bounded rolling tail, task routing, typed capacity handoff, shared quota stop, explicit selected capacity/length handoff, duplicate-stop and pre-output rotation passed',flush=True)
 browser.close()
