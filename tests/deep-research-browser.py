"""Mocked end-to-end Deep Research UI; no model, key or provider traffic."""
import sys, json, os
from playwright.sync_api import sync_playwright
base=sys.argv[1].rstrip('/')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':900},accept_downloads=True)
  page.route('**/api/account',lambda r:r.fulfill(json={'user':{'id':'fixture'},'keys':{'openrouter':True,'tavily':True}}))
  calls=[]
  def research(route):
   b=route.request.post_data_json
   assert b['accountId']=='fixture' and b['consent'] is True and b['creditBudget']==3
   assert b['synthesize'] is True and b['synthesisConsent'] is True
   assert len(b['queries'])==2
   calls.append(b)
   quote={'id':1,'title':'Official source','url':'https://example.com/source','excerpt':'Verified search fixture.'}
   evidence={'query':b['queries'][0],'checkedAt':'2026-12-30T00:00:00.000Z','sources':[quote]}
   coverage={'sources':1,'domains':1,'uncovered':[1],'reason':'Limited evidence','followUp':'Additional sources'}
   source={**quote,'checkedAt':evidence['checkedAt'],'queryIndexes':[0,2]}
   events=[{'kind':'plan','plan':{'question':b['question'],'queries':b['queries'],'creditBudget':3}},
           {'kind':'searching','index':0,'query':b['queries'][0],'phase':'initial'},
           {'kind':'result','index':0,'evidence':evidence},
           {'kind':'coverage','coverage':coverage},
           {'kind':'searching','index':2,'query':'Additional sources','phase':'follow-up'},
           {'kind':'sources','sources':[source]},
           {'kind':'synthesizing'},
           {'kind':'synthesis','synthesis':{'claims':[{'text':'Mocked cited synthesis','sourceIds':[1]}],'limitations':['Evidence review required.'],'modelId':'fixture/model:free'}},
           {'kind':'done','attempted':3,'completed':3,'status':'complete'}]
   route.fulfill(content_type='application/x-ndjson',body='\n'.join(map(json.dumps,events))+'\n')
  page.route('**/api/tools/deep-research',research)
  page.goto(base+'/intelligence-tools?mode=deep')
  page.get_by_role('heading',name='Deep research').wait_for()
  page.get_by_label('Public research question').fill('Compare website performance')
  page.get_by_role('button',name='Create research plan').click()
  page.get_by_label('Initial search 2').fill('Independent public evidence')
  run=page.get_by_role('button',name='Run deep research')
  assert run.is_disabled()
  page.get_by_label('I approve sending these public queries').check()
  page.get_by_label('Optional AI synthesis').check()
  assert run.is_disabled()
  page.get_by_label('I approve sharing my public question').check()
  run.click()
  page.get_by_text('Mocked cited synthesis').wait_for()
  page.get_by_text('Follow-up: Additional sources').wait_for()
  page.get_by_text('Research complete',exact=False).wait_for()
  assert page.get_by_role('link',name='[S1] Official source').get_attribute('href')=='https://example.com/source'
  assert len(calls)==1
  with page.expect_download() as d:page.get_by_role('button',name='Download report').click()
  assert d.value.suggested_filename=='deep-research.md'
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'horizontal overflow {width}'
  print(f'{width}px: plan, consent gates, follow-up, synthesis, cites, report, responsive passed')
  page.close()
 browser.close()
