"""Actual workspace UI, intercepted private history/skill APIs/NDJSON generation. No live model calls."""
import os,json,time,copy
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_SKILLS_URL','http://127.0.0.1:4173')
account={'id':'alice','email':'alice@example.invalid'}
skills={
 'alice':{
  'visual-audit':{'slug':'visual-audit','name':'Visual Audit','description':'Audit real layout','format':'md','instructions':'# Workflow\nInspect actual mobile layout, then give actionable changes.'},
  'write-brief':{'slug':'write-brief','name':'Write Brief','description':'Clear copy','format':'json','instructions':'Use plain English. Give a concise recommendation.'},
 },
 'bob':{'other-skill':{'slug':'other-skill','name':'Other Skill','description':'Separate account','format':'md','instructions':'Bob private instructions.'}}
}
rows={'alice':{},'bob':{}};calls=[]
def exact(slug,owner='alice'):
 return [{'title':'Skill /'+slug,'kind':'skill','text':skills[owner][slug]['instructions']}]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 def route(r):
  req=r.request;u=urlparse(req.url)
  if not req.url.startswith(base):return r.abort()
  def respond(o,status=200):return r.fulfill(status=status,content_type='application/json',body=json.dumps(o))
  if u.path=='/api/account':return respond({'configured':True,'user':account,'keys':{'openrouter':True,'google':False}})
  if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path=='/api/skills':
   q=parse_qs(u.query);assert q['accountId']==[account['id']]
   library=skills[account['id']];slug=q.get('slug',[None])[0]
   if slug:return respond({'skill':library[slug]})
   return respond({'skills':[{k:v for k,v in s.items() if k!='instructions'} for s in library.values()]})
  if u.path.startswith('/api/account/conversations'):
   q=parse_qs(u.query);assert q['accountId']==[account['id']]
   owned=rows[account['id']]
   if u.path=='/api/account/conversations':return respond({'conversations':[v['conversation'] for v in owned.values()]})
   id=u.path.rsplit('/',1)[1]
   if req.method=='PUT':
    body=req.post_data_json;prior=owned.get(id,{}).get('conversation',{}).get('revision',0);assert body['expectedRevision']==prior
    summary={'id':id,'title':body['title'],'modelId':body['modelId'],'messageCount':len(body['messages']),'revision':prior+1,'updatedAt':'2026-12-29T00:00:00Z'}
    owned[id]={'conversation':summary,'messages':copy.deepcopy(body['messages']),'systemPrompt':body['systemPrompt']}
    return respond({'conversation':summary},200 if prior else 201)
   return respond(owned[id]) if id in owned else respond({'error':'Not found'},404)
  if u.path=='/api/chat':
   body=req.post_data_json;calls.append(body);n=len(calls)
   if n==1:
    events=[{'type':'route','provider':'openrouter','modelId':'example/coder-a:free','fallback':False,'reasoning':False},
      {'type':'delta','content':'First visible segment.'},{'type':'error','status':503,'error':'Model capacity','modelExit':{'modelId':'example/coder-a:free','reason':'provider-capacity'}}]
   elif n==2:
    events=[{'type':'route','provider':'openrouter','modelId':'example/coder-b:free','fallback':False,'reasoning':False},
      {'type':'delta','content':'Second visible segment.'},{'type':'error','status':422,'error':'Fixture terminal interruption'}]
   else:
    events=[{'type':'route','provider':'openrouter','modelId':'example/coder-b:free','fallback':False,'reasoning':False},
      {'type':'delta','content':'Completed request '+str(n)+'.'},{'type':'done','provider':'openrouter','modelId':'example/coder-b:free','latency':1,'truncated':False}]
   return r.fulfill(status=200,content_type='application/x-ndjson',body='\n'.join(json.dumps(e) for e in events)+'\n')
  return r.continue_()
 page.route('**/*',route)
 def open_workspace():
  page.goto(base+'/workspace',wait_until='domcontentloaded',timeout=90000)
  page.get_by_text(account['email']).wait_for(state='attached',timeout=90000)
 def choose(slug):
  box=page.get_by_role('textbox',name='Message Megan')
  box.fill('/'+slug)
  page.get_by_role('button',name=skills[account['id']][slug]['name']+' /'+slug,exact=False).wait_for()
  box.press('Enter')
  page.get_by_text('Skill attached for your next message. Review it before sending.').wait_for()
  assert box.input_value()==''
 def send(prompt):
  page.get_by_role('textbox',name='Message Megan').fill(prompt)
  page.get_by_role('button',name='Send message').click()
 open_workspace();choose('visual-audit');send('Review dashboard')
 page.get_by_role('button',name='Retry answer').wait_for(timeout=30000)
 assert len(calls)==2 and calls[0]['context']==exact('visual-audit') and calls[1]['context']==exact('visual-audit')
 assert 'example/coder-a:free' in calls[1]['rotation']['blocked']
 assert len(rows['alice'])==1
 # Wait for terminal snapshot to persist, not merely the initial user prompt.
 for _ in range(100):
  if next(iter(rows['alice'].values()))['messages'][-1].get('interruption'):break
  page.wait_for_timeout(100)
 assert next(iter(rows['alice'].values()))['messages'][0]['context']==exact('visual-audit')
 page.reload(wait_until='domcontentloaded');page.get_by_text(account['email']).wait_for(state='attached')
 page.get_by_role('button',name='Review dashboard',exact=True).click()
 page.get_by_role('button',name='Retry answer').wait_for()
 # New composer attachment must not replace historical task's original skill.
 choose('write-brief');page.get_by_role('button',name='Retry answer').click()
 page.get_by_text('Completed request 3.').wait_for(timeout=30000)
 assert calls[2]['context']==exact('visual-audit')
 send('Write a fresh brief');page.get_by_text('Completed request 4.').wait_for()
 assert calls[3]['context']==exact('write-brief')
 send('Unrelated next question');page.get_by_text('Completed request 5.').wait_for()
 assert 'context' not in calls[4]
 # Account B reload has separate skills and no Alice conversation.
 account.update(id='bob',email='bob@example.invalid')
 page.reload(wait_until='domcontentloaded');page.get_by_text(account['email']).wait_for(state='attached')
 box=page.get_by_role('textbox',name='Message Megan');box.fill('/')
 page.get_by_role('button',name='Other Skill /other-skill',exact=False).wait_for()
 assert page.get_by_role('button',name='Visual Audit /visual-audit',exact=False).count()==0
 assert page.get_by_role('button',name='Review dashboard',exact=True).count()==0
 box.press('Enter');page.get_by_text('Skill attached for your next message. Review it before sending.').wait_for()
 send('Bob task');page.get_by_text('Completed request 6.').wait_for()
 assert calls[5]['context']==exact('other-skill','bob')
 print('PASS: slash selection, typed model rotation, exact skill snapshots on reload/retry, independent new tasks, account isolation')
 browser.close()
