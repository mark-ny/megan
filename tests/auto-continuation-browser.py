"""Only mocked free model responses; zero provider network calls."""
import json,os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_AUTO_URL','http://127.0.0.1:4122')
MODEL='openrouter/free'
KEY='sk-or-v1-'+'f'*32
def line(events):return ''.join(json.dumps(x)+'\n' for x in events)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 for width in [1440,390]:
  page=browser.new_page(viewport={'width':width,'height':844},reduced_motion='reduce')
  received=[]
  def route(r):
   u=r.request.url
   if u==BASE+'/api/chat':
    received.append(r.request.post_data_json);i=len(received)
    ev=[{'type':'route','modelId':MODEL,'provider':'openrouter','fallback':False,'reasoning':False},{'type':'heartbeat'},{'type':'delta','content':f'part-{i} '}]
    if i==1:ev+=[{'type':'error','status':504,'error':'fixture hosting limit'}]
    else:ev+=[{'type':'done','provider':'openrouter','modelId':MODEL,'latency':1,'truncated':i!=3}]
    r.fulfill(content_type='application/x-ndjson',status=200,body=line(ev))
   elif u.startswith(BASE):r.continue_()
   else:r.abort()
  page.route('**/*',route)
  page.goto(BASE+'/workspace')
  page.get_by_role('checkbox',name='Auto-continue (up to 4 free parts)').wait_for()
  page.get_by_role('button',name='Connect API key',exact=True).click()
  page.get_by_label('OpenRouter',exact=True).fill(KEY)
  page.get_by_role('button',name='Apply connections').click()
  page.get_by_role('textbox',name='Message Megan').fill('Long fixture')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Answer completed in 3 free-model parts.').wait_for()
  assert len(received)==3
  answer=page.locator('.message.assistant').last
  assert 'part-1 part-2 part-3' in answer.inner_text()
  assert page.locator('.message.user').count()==1
  assert received[1]['messages'][-2]=={'role':'assistant','content':'part-1 '}
  assert received[2]['messages'][-2]=={'role':'assistant','content':'part-1 part-2 '}
  assert all(r['modelId']==MODEL and r['provider']=='openrouter' and r['allowGoogle']==False for r in received)
  page.get_by_role('textbox',name='Message Megan').fill('Always truncated fixture')
  page.get_by_role('button',name='Send message').click()
  page.get_by_text('Output limit reached',exact=True).wait_for()
  assert len(received)==7, len(received)
  assert page.get_by_role('button',name='Continue',exact=True).is_visible()
  page.close()
  print(f'{width}px: timeout and truncation continue, merge chunks, stop at four requests',flush=True)
 browser.close()
