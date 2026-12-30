"""Mocked account/project/history and a browser-controlled interrupted NDJSON stream. No real providers or database."""
import os,json
from urllib.parse import urlparse,parse_qs
from datetime import datetime,timezone
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_PHASE1_URL','http://127.0.0.1:4165')
account='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
records={}
projects={'revision':0,'data':{'projects':[],'memory':{'enabled':False,'text':''}}}
partial='Here is the design.\n\n```html\n<!doctype html><html><body><h1>Original design</h1>'
rest='</body></html>\n```'
def summary(id,row):
 return {'id':id,'title':row['title'],'modelId':row['modelId'],'messageCount':len(row['messages']),'revision':row['revision'],'updatedAt':row['updatedAt']}
def install(page):
 def route(r):
  req=r.request;u=urlparse(req.url)
  def response(d,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(d))
  if not req.url.startswith(base):return r.abort()
  if u.path=='/api/account':return response({'configured':True,'user':{'id':account,'email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False}})
  if u.path=='/api/health':return response({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path=='/api/account/projects':
   assert parse_qs(u.query)['accountId']==[account]
   if req.method=='PUT':
    body=req.post_data_json;assert body['revision']==projects['revision'];projects.update({'revision':body['revision']+1,'data':body['data']})
   return response(projects)
  if u.path.startswith('/api/account/conversations'):
   assert parse_qs(u.query)['accountId']==[account]
   id=u.path.split('/')[-1] if u.path!='/api/account/conversations' else None
   if req.method=='GET':
    if not id:return response({'conversations':[summary(k,v) for k,v in records.items()]})
    row=records[id];return response({'conversation':summary(id,row),'messages':row['messages'],'systemPrompt':row['systemPrompt']})
   if req.method=='PUT':
    body=req.post_data_json;rev=records.get(id,{}).get('revision',0);assert body['expectedRevision']==rev
    row={**body,'revision':rev+1,'updatedAt':datetime.now(timezone.utc).isoformat()};records[id]=row
    return response({'conversation':summary(id,row)})
  return r.continue_()
 page.route('**/*',route)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 install(page)
 page.goto(base+'/workspace')
 page.get_by_text('Synced to your account',exact=True).wait_for()
 nav=page.get_by_role('navigation',name='Main navigation')
 nav.get_by_role('button',name='Projects',exact=True).click()
 page.get_by_role('button',name='New',exact=True).click()
 page.get_by_label('Project name').fill('Fixture project')
 page.get_by_label('Instructions',exact=True).fill('Keep exact task constraints.')
 page.get_by_role('checkbox',name='Enable manual memory').check()
 page.get_by_role('textbox',name='Personal memory').fill('Remember my fictional brand preferences.')
 page.get_by_role('button',name='Save workspace').click()
 page.get_by_text('Saved privately to your account.').wait_for()
 page.reload()
 page.get_by_text('Synced to your account',exact=True).wait_for()
 nav.get_by_role('button',name='Projects',exact=True).click()
 page.get_by_role('button',name='Fixture project').click()
 assert page.get_by_role('textbox',name='Personal memory').input_value()=='Remember my fictional brand preferences.'
 page.get_by_role('checkbox',name='Include memory for this task').check()
 page.get_by_role('button',name='Stage selected context in chat').click()
 page.get_by_text('Project context staged. Review before sending.').wait_for()
 page.evaluate('''(partial)=>{
 const real=window.fetch.bind(window);
 window.fetch=(url,opts)=>{
 if(!String(url).endsWith('/api/chat'))return real(url,opts);
 window.fixtureRequest=JSON.parse(opts.body);
 const enc=new TextEncoder();const body=new ReadableStream({start(c){c.enqueue(enc.encode(JSON.stringify({type:'route',provider:'openrouter',modelId:'test/model:free',fallback:false,reasoning:false})+'\\n'));c.enqueue(enc.encode(JSON.stringify({type:'delta',content:partial})+'\\n'))}});
 return Promise.resolve(new Response(body,{headers:{'Content-Type':'application/x-ndjson'}}));
 };
 }''',partial)
 page.get_by_role('textbox',name='Message Megan').fill('Build test page')
 page.get_by_role('button',name='Send message').click()
 page.get_by_text('Original design',exact=False).last.wait_for()
 # Wait for a second acknowledged write while the upstream stream remains active.
 for _ in range(30):
  page.wait_for_timeout(500)
  if records and next(iter(records.values()))['messages'][-1].get('content')==partial:break
 row=next(iter(records.values()));assert row['messages'][-1]['content']==partial,row
 assert row['messages'][0]['context'][0]['text']=='Keep exact task constraints.'
 page.reload()
 page.get_by_role('button',name='Build test page',exact=True).click()
 page.get_by_text('Incomplete response',exact=True).wait_for()
 page.evaluate('''(rest)=>{
 const real=window.fetch.bind(window);
 window.fetch=(url,opts)=>{
 if(!String(url).endsWith('/api/chat'))return real(url,opts);
 window.fixtureRecovery=JSON.parse(opts.body);
 const enc=new TextEncoder();const body=new ReadableStream({start(c){c.enqueue(enc.encode(JSON.stringify({type:'delta',content:rest})+'\\n'));c.enqueue(enc.encode(JSON.stringify({type:'done',provider:'openrouter',modelId:'test/model:free',latency:1,truncated:false})+'\\n'));c.close()}});
 return Promise.resolve(new Response(body,{headers:{'Content-Type':'application/x-ndjson'}}));
 };
 }''',rest)
 page.get_by_role('button',name='Continue',exact=True).click()
 panel=page.get_by_role('complementary',name='Generated artifact')
 panel.wait_for()
 assert page.evaluate('window.fixtureRecovery.context[0].text')=='Keep exact task constraints.'
 panel.get_by_role('button',name='Code',exact=True).click()
 editor=panel.get_by_role('textbox',name='Generated artifact source')
 editor.fill(editor.input_value().replace('Original design','Versioned edit'))
 panel.get_by_role('button',name='Close artifact preview').click()
 page.get_by_text('Synced to your account',exact=True).wait_for()
 page.reload()
 page.get_by_role('button',name='Build test page',exact=True).click()
 panel.wait_for()
 page.frame_locator('iframe[title="Generated website static preview"]').get_by_role('heading',name='Versioned edit',exact=True).wait_for()
 browser.close()
 print('PASS: account project and manual memory reload, interrupted stream checkpoint, exact task context recovery, close/reopen artifact edit')
