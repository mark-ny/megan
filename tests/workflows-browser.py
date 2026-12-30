"""Mock-only browser fixture for recurring task controls and cross-device workflow history."""
import os,json
from datetime import datetime,timezone
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
base=os.getenv('MEGAN_TEST_ORIGIN','http://127.0.0.1:4165')
A='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';B='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
rows={A:{},B:{}}
def routes(page,acct,ready):
 def intercept(r):
  u=urlparse(r.request.url)
  def respond(o,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(o))
  if not r.request.url.startswith(base):return r.abort()
  if u.path=='/api/account':return respond({'configured':True,'user':{'id':acct,'email':'qa@example.invalid'},'keys':{'openrouter':False,'google':False}})
  if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path=='/api/account/agent-runs':return respond({'runs':[],'schedulerEnabled':False,'limits':{'maxRuns':30,'maxDailyModelSteps':24}})
  if u.path=='/api/account/workflows':
   assert parse_qs(u.query)['accountId']==[acct]
   bucket=rows[acct]
   if r.request.method=='GET':return respond({'workflows':list(bucket.values()),'schedulerReady':ready,'maxWorkflows':10,'maxOccurrences':14})
   body=r.request.post_data_json;id=body['id'];act=body['action']
   if act=='create':
    assert body['mode']=='local';assert body['cadence'] in ['once','daily','weekly']
    row={'id':id,'revision':1,'leaseUntil':None,'updatedAt':datetime.now(timezone.utc).isoformat(),'snapshot':{'goal':body['goal'],'context':body['context'],'mode':body['mode'],'cadence':body['cadence'],'maxRuns':body['maxRuns'],'usedRuns':0,'includeApproval':body['includeApproval'],'consentUntil':None,'nextDue':body['startAt'],'enabled':body['enabled'],'activeRun':None,'activeDue':None,'history':[],'notice':''}}
    assert not body['enabled'] or ready
    bucket.setdefault(id,row)
    return respond({'workflow':bucket[id]},201)
   row=bucket[id]; assert row['revision']==body['expectedRevision']
   s=row['snapshot'];row['revision']+=1
   if act=='pause':s['enabled']=False;s['notice']='Paused by you.'
   elif act=='enable':assert ready;s['enabled']=True;s['notice']=''
   elif act=='delete':assert not s['enabled'];del bucket[id];return respond({'deleted':True})
   elif act=='run-now':
    s['usedRuns']+=1;s['history'].insert(0,{'at':body['expectedRevision']*1000,'runId':'fixture-run','status':'completed','note':'Draft complete.'});s['notice']=''
   else:raise AssertionError('Unexpected workflow operation '+act)
   return respond({'workflow':row})
  if u.path.startswith('/api/chat') or u.path.startswith('/api/agents/draft') or u.path.startswith('/api/agents/schedule'):raise AssertionError('No provider/cron request expected')
  if u.path.startswith('/api/account/'):return respond({'conversations':[],'skills':[],'documents':[],'artifacts':[]})
  return r.continue_()
 page.route('**/*',intercept)
def open_agents(page,mobile=False):
 page.goto(base+'/workspace')
 if mobile:page.get_by_role('button',name='Open navigation').click()
 page.get_by_role('button',name='Agents',exact=True).click()
 page.get_by_role('region',name='Scheduled tasks and autonomous workflows').wait_for()
 return page.get_by_role('region',name='Scheduled tasks and autonomous workflows')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 a=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');routes(a,A,True);panel=open_agents(a)
 panel.get_by_text('Background scheduler configured.',exact=False).wait_for()
 panel.get_by_label('Workflow goal',exact=True).fill('Weekly local planning')
 panel.locator('label').filter(has_text='Repeat').locator('select').select_option('weekly')
 panel.get_by_label('Total occurrences',exact=False).fill('3')
 panel.get_by_role('button',name='Save workflow').click()
 panel.get_by_role('heading',name='Weekly local planning').wait_for()
 panel.get_by_text('Enabled · weekly',exact=False).wait_for()
 panel.get_by_role('button',name='Run now / continue').click()
 panel.get_by_text('1/3 occurrences',exact=False).wait_for()
 panel.get_by_text('Activity and checkpoints',exact=False).click()
 panel.get_by_text('Draft complete.',exact=False).wait_for()
 b=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce');routes(b,A,True);mobile=open_agents(b,True)
 mobile.get_by_role('heading',name='Weekly local planning').wait_for()
 mobile.get_by_text('1/3 occurrences',exact=False).wait_for()
 assert b.evaluate('document.documentElement.scrollWidth<=innerWidth')
 mobile.get_by_role('button',name='Pause workflow').click()
 mobile.get_by_text('Paused by you.',exact=True).wait_for()
 mobile.get_by_role('button',name='Enable workflow').click()
 mobile.get_by_text('Enabled · weekly',exact=False).wait_for()
 mobile.get_by_role('button',name='Pause workflow').click()
 mobile.get_by_text('Paused by you.',exact=True).wait_for()
 b.on('dialog',lambda d:d.accept());mobile.get_by_role('button',name='Delete workflow').click()
 mobile.get_by_text('No scheduled workflows yet.').wait_for()
 c=browser.new_page(viewport={'width':1280,'height':850});routes(c,B,False);disabled=open_agents(c)
 disabled.get_by_text('Background scheduler is not configured.',exact=False).wait_for()
 assert disabled.get_by_label('Enable recurring background runs').is_disabled()
 disabled.get_by_label('Workflow goal',exact=True).fill('Paused manual workflow')
 disabled.get_by_role('button',name='Save workflow').click()
 disabled.get_by_text('Paused · daily',exact=False).wait_for()
 assert disabled.get_by_role('button',name='Enable workflow').is_disabled()
 assert not rows[A] and len(rows[B])==1
 print('PASS: desktop scheduled weekly create, mocked manual run/history, second mobile device restore, pause/enable/delete, disabled scheduler manual availability, tenant separation; no provider calls')
 browser.close()
