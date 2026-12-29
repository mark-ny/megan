"""Bulk import happy path, duplicate protection and actual catalog parser feedback (mocked account API)."""
import json,os
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_SKILLS_URL','http://127.0.0.1:4161')
packpath=os.environ.get('MEGAN_REAL_PACK')
raw=open(packpath,'rb').read() if packpath else json.dumps({'skills':[{'name':f'fixture-{i}','instructions':f'# Fixture {i}\n'+'Text '*100, 'format':'md'} for i in range(128)]}).encode()
names=[s['name'] for s in json.loads(raw)['skills']]
assert len(names)==128
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 for width in (1440,390):
  records={};batches=[];account={'id':'fixture-a','email':'test@example.invalid'}
  page=browser.new_page(viewport={'width':width,'height':844},reduced_motion='reduce')
  def route(r):
   req=r.request;u=urlparse(req.url)
   if not req.url.startswith(base):return r.abort()
   def respond(o,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(o))
   if u.path=='/api/account':return respond({'configured':True,'user':account,'keys':{'openrouter':True,'google':False}})
   if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/skills':
    assert parse_qs(u.query)['accountId']==[account['id']]
    if req.method=='POST':
     batch=req.post_data_json['skills'];assert 1<=len(batch)<=12;batches.append(len(batch))
     saved=[];skipped=[]
     for s in batch:
      if s['slug'] in records:skipped.append(s['slug'])
      else:records[s['slug']]=s;saved.append(s['slug'])
     return respond({'saved':saved,'skipped':skipped},201)
    return respond({'skills':[{k:v for k,v in s.items() if k!='instructions'} for s in records.values()]})
   return r.continue_()
  page.route('**/*',route)
  page.goto(base+'/workspace');page.get_by_text('test@example.invalid').wait_for(state='attached')
  if width<768:page.get_by_role('button',name='Open navigation').click()
  page.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Skills',exact=True).click()
  page.get_by_label('Import skill file').set_input_files({'name':'catalog.json','mimeType':'application/json','buffer':b'{"entries":[{"name":"metadata"}]}'})
  page.get_by_text('This catalog contains skill names only. Download and import the full Macro Skills pack instead.').wait_for()
  page.get_by_label('Import skill file').set_input_files({'name':'macro-full.json','mimeType':'application/json','buffer':raw})
  page.get_by_role('heading',name='128 detected skills').wait_for()
  assert not records
  page.get_by_label('Review imported skill').select_option(index=1)
  page.get_by_role('button',name='Import 128 skills').click()
  page.get_by_text('Imported 128 skills. Type / in chat to find them.').wait_for(timeout=60000)
  assert len(records)==128 and len(batches)==11 and sum(batches)==128
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.get_by_label('Import skill file').set_input_files({'name':'macro-full.json','mimeType':'application/json','buffer':raw})
  page.get_by_role('button',name='Import 128 skills').click()
  page.get_by_text('Imported 0 skills. Skipped 128 existing skills or entries beyond the account limit. Type / in chat to find them.').wait_for(timeout=60000)
  assert len(records)==128 and len(batches)==22
  print(f'PASS {width}px: 128-skill pack preview, 11 bounded batches, duplicates preserved, metadata-only error explained',flush=True)
  page.close()
 browser.close()
