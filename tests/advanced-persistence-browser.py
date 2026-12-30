"""Account API + provider fixtures for actual project/memory/retrieval/history UI.
Run against integrated app; no real database/model calls or external network."""
import os,json
from urllib.parse import urlparse,parse_qs
from datetime import datetime,timezone
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_ADVANCED_URL','http://127.0.0.1:4165')
A='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';B='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
project_records={};chats={};calls=[]
def summary(id,row):
 return {'id':id,'title':row['title'],'modelId':row['modelId'],'messageCount':len(row['messages']),'revision':row['revision'],'updatedAt':row['updatedAt'],**{k:row[k] for k in ('projectId','parentConversationId') if row.get(k)}}
def install(page,account):
 def route(r):
  req=r.request;u=urlparse(req.url)
  def response(d,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(d))
  if not req.url.startswith(base):return r.abort()
  if u.path=='/api/account':return response({'configured':True,'user':{'id':account,'email':account[:1]+'@example.invalid'},'keys':{'openrouter':True,'google':False}})
  if u.path=='/api/health':return response({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path=='/api/account/projects':
   assert parse_qs(u.query)['accountId']==[account]
   state=project_records.setdefault(account,{'revision':0,'data':{'projects':[],'memory':{'enabled':False,'text':''}}})
   if req.method=='PUT':
    body=req.post_data_json
    if body['revision']!=state['revision']:return response({'error':'Project workspace changed on another device.'},409)
    state.update({'revision':state['revision']+1,'data':body['data']})
   return response(state)
  if u.path.startswith('/api/account/conversations'):
   assert parse_qs(u.query)['accountId']==[account]
   bucket=chats.setdefault(account,{})
   id=u.path.split('/')[-1] if u.path!='/api/account/conversations' else None
   if req.method=='GET':
    if not id:return response({'conversations':[summary(k,v) for k,v in bucket.items()]})
    if id not in bucket:return response({'error':'Not found'},404)
    row=bucket[id];return response({'conversation':summary(id,row),'messages':row['messages'],'systemPrompt':row['systemPrompt']})
   if req.method=='PUT':
    body=req.post_data_json;rev=bucket.get(id,{}).get('revision',0)
    if body['expectedRevision']!=rev:return response({'error':'Conversation changed on another device.'},409)
    row={**body,'revision':rev+1,'updatedAt':datetime.now(timezone.utc).isoformat()};bucket[id]=row
    return response({'conversation':summary(id,row)})
  if u.path=='/api/chat':
   body=req.post_data_json;assert body.get('accountId')==account;calls.append(body)
   return response({'reply':'Completed deterministic fixture answer.','modelId':'openrouter/free'})
  return r.continue_()
 page.route('**/*',route)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');install(page,A);page.goto(base+'/workspace')
 page.get_by_text('Synced to your account',exact=True).wait_for()
 nav=page.get_by_role('navigation',name='Main navigation')
 def project_nav():nav.get_by_role('button',name='Projects',exact=True).click()
 def send(prompt):page.get_by_role('textbox',name='Message Megan').fill(prompt);page.get_by_role('button',name='Send message').click();page.get_by_text('Completed deterministic fixture answer.',exact=True).last.wait_for()
 def synced():page.get_by_text('Synced to your account',exact=True).wait_for(timeout=30000)
 project_nav();page.get_by_role('button',name='New',exact=True).click()
 page.get_by_label('Project name').fill('Turbine A')
 page.get_by_label('Instructions',exact=True).fill('Respect project requirements.')
 page.get_by_label('Import project file').set_input_files({'name':'manual.txt','mimeType':'text/plain','buffer':('Unrelated historical detail.\n'*420+'\nRARE turbine fixture specification is 48 mm.').encode()})
 page.get_by_text('Extracted text and page/line locations added.',exact=False).wait_for()
 page.get_by_role('checkbox',name='Enable manual memory').check()
 page.get_by_role('button',name='+ Project note',exact=True).click()
 page.get_by_text('New project note · Project note',exact=True).click()
 page.get_by_label('Note label').fill('Turbine constraint')
 page.get_by_label('Memory text').fill('The turbine design uses the approved fixture.')
 page.get_by_role('button',name='Save workspace').click();page.get_by_text('Saved privately to your account.').wait_for()
 project_id=project_records[A]['data']['projects'][0]['id']
 page.reload();synced();project_nav();page.get_by_role('button',name='Turbine A',exact=True).click()
 page.get_by_role('button',name='New project chat').click()
 page.get_by_text('Project conversation',exact=False).wait_for()
 # New project instructions are persistent custom instructions.
 project_nav();page.get_by_role('button',name='Turbine A',exact=True).click()
 page.get_by_role('checkbox',name='Include memory for this task').check()
 page.get_by_label('Search relevant context').fill('rare turbine')
 page.get_by_role('button',name='Find relevant excerpts').click()
 hit=page.locator('details').filter(has_text='48 mm').first
 hit.locator('summary').click();hit.get_by_role('checkbox',name='Include this excerpt').check()
 memo=page.locator('details').filter(has_text='Turbine constraint · Project memory').first
 memo.locator('summary').click();memo.get_by_role('checkbox',name='Include this excerpt').check()
 page.get_by_role('button',name='Stage retrieved excerpts').click()
 page.get_by_text('Project context staged.',exact=False).wait_for()
 send('Create turbine design');synced()
 first=next(iter(chats[A]));assert chats[A][first]['projectId']==project_id
 attached=json.dumps(calls[-1]['context']);assert '48 mm' in attached and 'approved fixture' in attached
 page.get_by_role('button',name='Conversation actions').click()
 page.get_by_role('button',name='Branch conversation').click()
 page.get_by_text('A new independent branch was saved.',exact=False).wait_for();synced()
 branch=next(k for k,v in chats[A].items() if v.get('parentConversationId')==first)
 assert chats[A][branch]['projectId']==project_id
 # Other signed-in device edits same branch; stale local write must not overwrite.
 chats[A][branch]['revision']+=1
 chats[A][branch]['messages'][-1]['content']='OTHER DEVICE VERSION'
 send('Additional local task')
 page.get_by_text('Conversation changed on another device',exact=True).wait_for()
 page.get_by_role('button',name='Recover as new chat').click()
 page.get_by_text('Your local draft was saved as a separate recovered chat.',exact=False).wait_for()
 recovered=next(k for k,v in chats[A].items() if v.get('parentConversationId')==branch)
 assert chats[A][branch]['messages'][-1]['content']=='OTHER DEVICE VERSION'
 assert any(m['content']=='Additional local task' for m in chats[A][recovered]['messages'])
 # Different account sees no project, memory or conversation records.
 b=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');install(b,B);b.goto(base+'/workspace');b.get_by_text('Synced to your account',exact=True).wait_for()
 b.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Projects',exact=True).click()
 b.get_by_role('heading',name='Projects.',exact=True).wait_for()
 assert not b.get_by_role('button',name='Turbine A',exact=True).count()
 assert not chats.get(B) and not project_records[B]['data']['projects']
 browser.close()
 print('PASS: private searchable project + scoped memory, persistent project chat, branch and conflict recovery, separate-account isolation')
