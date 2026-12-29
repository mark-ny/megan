"""Actual UI + mocked account, skill, cloud history, and provider endpoints. No external generation."""
import os,json,copy
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_CLARIFICATION_URL','http://127.0.0.1:4175')
owner={'id':'alice','email':'alice@example.invalid'}
history={'alice':{},'bob':{}};calls=[]
skill={'name':'Audit','slug':'audit','description':'Review layout','format':'md','instructions':'# Audit\nInspect actual design and give clear steps.'}
questions=[{'prompt':'What output format?','kind':'preference','options':['PDF','HTML'],'recommended':1},{'prompt':'Who is the audience?','kind':'essential','options':['Customers','Developers']}]
defaults=[{'prompt':'Preferred visual treatment?','kind':'preference','options':['Clean','Bold'],'recommended':0}]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 def api(route):
  req=route.request;url=urlparse(req.url)
  if not req.url.startswith(base):return route.abort()
  def reply(data,status=200):return route.fulfill(status=status,content_type='application/json',body=json.dumps(data))
  if url.path=='/api/account':return reply({'configured':True,'user':owner,'keys':{'openrouter':True,'google':False}})
  if url.path=='/api/health':return reply({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if url.path=='/api/skills':
   q=parse_qs(url.query);assert q['accountId']==[owner['id']]
   return reply({'skill':skill}) if q.get('slug') else reply({'skills':[{k:v for k,v in skill.items() if k!='instructions'}] if owner['id']=='alice' else []})
  if url.path.startswith('/api/account/conversations'):
   q=parse_qs(url.query);assert q['accountId']==[owner['id']]
   rows=history[owner['id']]
   if url.path=='/api/account/conversations':return reply({'conversations':[v['conversation'] for v in rows.values()]})
   cid=url.path.rsplit('/',1)[1]
   if req.method=='PUT':
    data=req.post_data_json;prev=rows.get(cid,{}).get('conversation',{}).get('revision',0);assert data['expectedRevision']==prev
    summary={'id':cid,'title':data['title'],'modelId':data['modelId'],'messageCount':len(data['messages']),'revision':prev+1,'updatedAt':'2026-12-29T00:00:00Z'}
    rows[cid]={'conversation':summary,'messages':copy.deepcopy(data['messages']),'systemPrompt':data['systemPrompt']}
    return reply({'conversation':summary},200 if prev else 201)
   return reply(rows[cid]) if cid in rows else reply({'error':'Not found'},404)
  if url.path=='/api/chat':
   x=req.post_data_json;calls.append(x);n=len(calls)
   model='example/second:free' if n>1 else 'example/first:free'
   events=[{'type':'route','provider':'openrouter','modelId':model,'fallback':False,'reasoning':False}]
   done={'type':'done','provider':'openrouter','modelId':model,'latency':1,'truncated':False}
   if n==1:events.extend([{'type':'delta','content':'Useful opening. '},{**done,'truncated':True}])
   elif n==2:events.append({**done,'clarification':questions})
   elif n in (5,7):events.append({**done,'clarification':defaults})
   else:events.extend([{'type':'delta','content':'Completed '+str(n)+'.'},done])
   return route.fulfill(status=200,content_type='application/x-ndjson',body='\n'.join(json.dumps(e) for e in events)+'\n')
  return route.continue_()
 page.route('**/*',api)
 def open_page():
  page.goto(base+'/workspace',wait_until='domcontentloaded',timeout=90000);page.get_by_text(owner['email']).wait_for(state='attached',timeout=90000)
 def send(value):
  page.get_by_role('textbox',name='Message Megan').fill(value);page.get_by_role('button',name='Send message').click()
 def wait_saved(predicate):
  for _ in range(100):
   if predicate():return
   page.wait_for_timeout(100)
  raise AssertionError('Snapshot not saved')
 open_page()
 box=page.get_by_role('textbox',name='Message Megan');box.fill('/aud');page.get_by_role('button',name='Audit /audit',exact=False).wait_for();box.press('Enter')
 page.get_by_text('Skill attached for your next message. Review it before sending.').wait_for()
 send('Make a document')
 form=page.get_by_role('form',name='Clarification questions');form.wait_for(timeout=30000)
 assert len(calls)==2 and calls[0]['context']==calls[1]['context']
 page.get_by_text('Useful opening.',exact=False).wait_for(timeout=25000)
 assert page.get_by_role('button',name='Send message').is_disabled()
 assert form.get_by_role('button',name='Use recommended').count()==0
 assert not page.get_by_text('is responding…',exact=False).count()
 wait_saved(lambda:len(history['alice'])==1 and next(iter(history['alice'].values()))['messages'][-1].get('clarification'))
 cid=next(iter(history['alice']))
 page.reload(wait_until='domcontentloaded');page.get_by_text(owner['email']).wait_for(state='attached')
 page.get_by_role('button',name='Make a document',exact=True).click();form=page.get_by_role('form',name='Clarification questions');form.wait_for()
 form.get_by_label('HTML',exact=False).check()
 form.get_by_label('Other',exact=True).last.check()
 form.get_by_role('textbox',name='Answer question 2').fill('Small businesses')
 form.get_by_role('button',name='Continue task').click()
 page.get_by_text('Useful opening. Completed 3.',exact=False).wait_for(timeout=30000)
 assert len(calls)==3
 assert calls[2]['context']==calls[0]['context'] and calls[2]['clarificationAnswers'][0]['answers']==['HTML','Small businesses']
 assert any(m['role']=='assistant' and m['content']=='Useful opening. ' for m in calls[2]['messages'])
 wait_saved(lambda:history['alice'][cid]['messages'][-1]['content'].endswith('Completed 3.'))
 assert len(history['alice'][cid]['messages'])==2
 page.get_by_role('button',name='Edit answers').click();form=page.get_by_role('form',name='Clarification questions');form.wait_for()
 form.get_by_label('PDF',exact=True).check();form.get_by_role('button',name='Continue task').click()
 page.get_by_text('Completed 4.',exact=True).wait_for()
 assert calls[3]['clarificationAnswers'][0]['answers']==['PDF','Small businesses']
 assert calls[3]['context']==calls[0]['context']
 send('A new task');form=page.get_by_role('form',name='Clarification questions');form.wait_for()
 assert 'context' not in calls[4] and 'clarificationAnswers' not in calls[4]
 page.set_viewport_size({'width':390,'height':850});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 form.get_by_role('button',name='Use recommended').click();page.get_by_text('Completed 6.',exact=True).wait_for()
 assert calls[5]['clarificationAnswers'][0]['answers']==['Clean']
 send('Another task');form=page.get_by_role('form',name='Clarification questions');form.wait_for()
 form.get_by_role('button',name='Dismiss questions').click()
 page.get_by_text('Clarification dismissed',exact=True).wait_for()
 assert not page.get_by_role('button',name='Send message').is_enabled() # empty prompt, but pending lock gone
 send('Unrelated');page.get_by_text('Completed 8.',exact=True).wait_for()
 assert 'clarificationAnswers' not in calls[7]
 owner.update(id='bob',email='bob@example.invalid')
 page.reload(wait_until='domcontentloaded');page.get_by_text(owner['email']).wait_for(state='attached')
 assert page.get_by_role('form',name='Clarification questions').count()==0
 print('PASS: pending card after partial output, no generation until answer, reload recovery with original skill, inline Other, edit/re-run, recommended, dismiss, independent new task, mobile fit, second-account isolation')
 b.close()
