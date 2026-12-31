"""Visible-only agent metadata polling against integrated production UI.
All account state and responses are local fixtures; never calls models/cron."""
import os,json,time
from collections import Counter
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_TEST_ORIGIN','http://127.0.0.1:4165')
A='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';B='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
paths=['/api/account/agent-runs','/api/account/workflows']
counts=Counter();acct=A
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 def intercept(r):
  u=urlparse(r.request.url)
  def respond(obj,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(obj))
  if not r.request.url.startswith(base):return r.abort()
  if u.path=='/api/account':return respond({'configured':True,'user':{'id':acct,'email':acct[0]+'@example.invalid'},'keys':{'openrouter':False,'google':False}})
  if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path in paths:
   assert r.request.method=='GET',r.request.method
   requested=parse_qs(u.query)['accountId'][0];counts[(requested,u.path)]+=1
   if requested!=acct:return respond({'error':'Sign-in changed.'},401)
   if u.path==paths[0]:return respond({'runs':[],'schedulerEnabled':False,'limits':{'maxRuns':30,'maxDailyModelSteps':24}})
   return respond({'workflows':[],'schedulerReady':False,'maxWorkflows':10,'maxOccurrences':14})
  if u.path.startswith('/api/chat') or u.path.startswith('/api/agents/'):raise AssertionError('Unexpected provider/cron request')
  if u.path.startswith('/api/account/') or u.path=='/api/skills':return respond({'conversations':[],'skills':[],'documents':[],'artifacts':[]})
  return r.continue_()
 page.route('**/*',intercept)
 def navigate(name):page.get_by_role('navigation',name='Main navigation').get_by_role('button',name=name,exact=True).click()
 def wait_counts(account,before=(0,0)):
  limit=time.monotonic()+20
  while time.monotonic()<limit:
   value=tuple(counts[(account,path)] for path in paths)
   if all(v>b for v,b in zip(value,before)):return value
   page.wait_for_timeout(100)
  raise AssertionError(('missing fresh reads',account,counts))
 page.goto(base+'/workspace')
 page.get_by_text('Synced to your account',exact=True).wait_for(state='attached')
 navigate('Agents')
 panel=page.get_by_role('region',name='Scheduled tasks and autonomous workflows')
 panel.get_by_text('Background scheduler is not configured.',exact=False).wait_for()
 initial=wait_counts(A)
 page.get_by_placeholder('Prepare a weekly campaign plan, review an idea…').fill('Retain this unsaved workflow draft')
 page.get_by_placeholder('What should the team prepare?').fill('Retain this agent draft')
 navigate('Chat')
 page.get_by_role('textbox',name='Message Megan').wait_for()
 hidden_start=tuple(counts[(A,path)] for path in paths)
 page.wait_for_timeout(8500) # longer than both previous 5s and 7s intervals
 assert tuple(counts[(A,path)] for path in paths)==hidden_start,counts
 navigate('Agents')
 panel.wait_for()
 resumed=wait_counts(A,hidden_start)
 assert page.get_by_placeholder('Prepare a weekly campaign plan, review an idea…').input_value()=='Retain this unsaved workflow draft'
 assert page.get_by_placeholder('What should the team prepare?').input_value()=='Retain this agent draft'
 # The current verified account changes while this retained pane is open.
 acct=B;page.evaluate("window.dispatchEvent(new Event('focus'))")
 wait_counts(B)
 page.wait_for_function("() => !Array.from(document.querySelectorAll('textarea')).some(t=>t.value.includes('Retain this'))")
 prior_counts=tuple(counts[(A,path)] for path in paths)
 page.wait_for_timeout(7500)
 assert tuple(counts[(A,path)] for path in paths)==prior_counts,counts
 print(json.dumps({'initial':initial,'hidden':hidden_start,'resumed':resumed,'accountAAfterSwitch':prior_counts,'accountB':tuple(counts[(B,path)] for path in paths)}))
 browser.close()
 print('PASS: no hidden metadata polling; draft state survives reentry and old account stops polling on switch')
