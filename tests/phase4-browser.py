"""Mocked persistent agents and media receipts desktop/mobile; no database or provider calls."""
import json,os,copy
from datetime import datetime,timezone
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
base=os.getenv('MEGAN_TEST_ORIGIN','http://127.0.0.1:4165')
A='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';B='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
records={A:{},B:{}}
media={A:[{'id':'img-fixture','kind':'image','model':'Fixture FLUX','description':'Metadata only','createdAt':'2026-12-30T00:00:00Z'}],B:[]}
advances=[];model_calls=[]
def now():return datetime.now(timezone.utc).isoformat()
def add_routes(page,account):
 def route(r):
  req=r.request;u=urlparse(req.url)
  def respond(o,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(o))
  if not req.url.startswith(base):return r.abort()
  if u.path=='/api/account':return respond({'configured':True,'user':{'id':account,'email':'qa@example.invalid'},'keys':{'openrouter':False,'google':False,'tavily':False,'cloudflare':False}})
  if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path=='/api/account/agent-runs':
   assert parse_qs(u.query)['accountId']==[account]
   bucket=records[account]
   if req.method=='GET':return respond({'runs':list(bucket.values()),'schedulerEnabled':False,'limits':{'maxRuns':30,'maxDailyModelSteps':24,'maxParallelSteps':2,'maxSteps':8}})
   body=req.post_data_json;id=body['id']
   if body['action']=='create':
    row={'id':id,'revision':1,'updatedAt':now(),'leaseUntil':None,'snapshot':{'dueAt':None,'activeMs':0,'job':{'version':1,'id':id,'mode':body['mode'],'goal':body['goal'],'context':body['context'],'usedSteps':0,'startedAt':None,'budget':{'steps':8,'concurrency':2,'durationMs':120000},'schedule':{'enabled':False,'kind':'manual-only','durableRunner':'not-configured'},'status':'ready','tasks':[{'id':i,'title':t,'role':i,'status':'pending','dependsOn':d,'requiresApproval':False,'approval':'none'} for i,t,d in [('research','Map questions and evidence',[]),('review','Review and synthesize',['research'])]]}}}
    bucket.setdefault(id,row);return respond({'run':bucket[id]},201)
   if id not in bucket:return respond({'error':'Run not found.'},404)
   row=bucket[id]
   if row['revision']!=body['expectedRevision']:return respond({'error':'Run changed.'},409)
   if body['action']=='advance':
    job=row['snapshot']['job']
    if job['mode']=='model':
     model_calls.append(body);return respond({'error':'Connect your own OpenRouter key in Connections.'},401)
    advances.append(body);job['usedSteps']+=1
    task=next(t for t in job['tasks'] if t['status']=='pending');task['status']='succeeded';task['artifact']={'kind':'planning-artifact','title':task['title'],'text':'Fixture draft: '+task['title'],'evidence':[{'kind':'local-draft','label':'Local planning only'}]}
    job['status']='completed' if all(t['status']=='succeeded' for t in job['tasks']) else 'running'
    row['revision']+=1;return respond({'run':row})
   if body['action']=='delete':del bucket[id];return respond({'deleted':True})
   return respond({'error':'Unmocked action'},400)
  if u.path=='/api/account/workflows':return respond({'conversations':[]} if account==A else {'workflows':[],'schedulerReady':False,'maxWorkflows':10,'maxOccurrences':14})
  if u.path=='/api/account/media':
   assert parse_qs(u.query)['accountId']==[account]
   if req.method=='GET':return respond({'receipts':media[account]})
   body=req.post_data_json
   if body['action']=='delete':
    media[account]=[x for x in media[account] if x['id']!=body['id']];return respond({'deleted':True})
   return respond({'error':'Unexpected media submission'},400)
  if u.path=='/api/image/models':return respond({'checkedAt':'2026-12-30T00:00:00Z','freeCount':0,'models':[]})
  if u.path.startswith('/api/image') or u.path.startswith('/api/video') or u.path in ['/api/chat','/api/agents/draft']:
   raise AssertionError('Unexpected provider request '+u.path)
  if u.path.startswith('/api/account/'):
   # Other workspace sync stores are deliberately empty in this browser test.
   return respond({'conversations':[],'skills':[],'documents':[],'artifacts':[]})
  return r.continue_()
 page.route('**/*',route)
def agents(page,mobile=False):
 page.goto(base+'/workspace')
 if mobile:page.get_by_role('button',name='Open navigation').click()
 page.get_by_role('button',name='Agents',exact=True).click()
 page.get_by_role('heading',name='Persistent agent runs').wait_for()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 a=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');add_routes(a,A);agents(a)
 a.get_by_label('Goal',exact=True).fill('Fixture research plan')
 a.get_by_text('Background scheduler is not configured for your account.',exact=False).wait_for()
 a.get_by_role('button',name='Create saved plan').click()
 a.get_by_role('button',name='Run / continue').click()
 a.get_by_text('completed · 2/8 steps',exact=False).wait_for(timeout=30000)
 assert len(advances)==2
 a.reload();a.get_by_role('button',name='Agents',exact=True).click()
 a.get_by_role('heading',name='Fixture research plan',exact=True).wait_for()
 b=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce');add_routes(b,A);agents(b,True)
 b.get_by_role('heading',name='Fixture research plan',exact=True).wait_for()
 assert b.evaluate('document.documentElement.scrollWidth<=innerWidth')
 # No-key model mode can prepare a plan, but cannot start provider work.
 b.get_by_label('Goal',exact=True).fill('Fixture model plan')
 b.get_by_text('Free-model specialist drafts',exact=False).click()
 b.get_by_text('I authorize sending',exact=False).click()
 b.get_by_role('button',name='Create saved plan').click()
 b.get_by_role('heading',name='Fixture model plan',exact=True).wait_for()
 b.get_by_role('button',name='Run / continue').click()
 b.get_by_text('Save your OpenRouter key in Connections',exact=False).wait_for()
 assert not model_calls
 c=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');add_routes(c,B);agents(c)
 assert c.get_by_role('heading',name='Fixture research plan',exact=True).count()==0
 b.goto(base+'/image');b.get_by_role('button',name='View account receipts').click()
 b.get_by_text('Fixture FLUX',exact=True).wait_for()
 b.get_by_text('User-recorded metadata: Metadata only',exact=False).wait_for()
 b.on('dialog',lambda d:d.accept());b.get_by_role('button',name='Delete receipt').click()
 b.get_by_text('No saved receipts in this studio.',exact=True).wait_for()
 assert not media[A]
 print('PASS: local durable run without saved key, two checkpoints, reload and mobile restore, separate account, no-key model refusal, private media receipt list/delete, no provider calls')
 browser.close()
