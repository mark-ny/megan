"""Signed-in conversation save, reload, device sync and deletion with deterministic providers and account API fixtures."""
import json,os
from datetime import datetime,timezone
from urllib.parse import urlparse,parse_qs,unquote
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_HISTORY_URL','http://127.0.0.1:4165')
records={};provider_calls={};puts=[]
account_a='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'; account_b='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
def summary(id,row):
 return {'id':id,'title':row['title'],'modelId':row['modelId'],'messageCount':len(row['messages']),'revision':row['revision'],'updatedAt':row['updatedAt']}
def now():return datetime.now(timezone.utc).isoformat()
def add_routes(page,account):
 def route(r):
  req=r.request;u=urlparse(req.url)
  def respond(o,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(o))
  if not req.url.startswith(base):return r.abort()
  if u.path=='/api/account':return respond({'configured':True,'user':{'id':account,'email':'qa@example.invalid'} if account else None,'keys':{'openrouter':bool(account),'google':False}})
  if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path.startswith('/api/account/conversations'):
   assert account and parse_qs(u.query)['accountId']==[account],(account,u.query)
   path=u.path.split('/');id=unquote(path[-1]) if len(path)>4 else None
   bucket=records.setdefault(account,{})
   if req.method=='GET':
    if id is None:return respond({'conversations':[summary(k,v) for k,v in bucket.items() if not v.get('deleted')]})
    row=bucket.get(id)
    if not row or row.get('deleted'):return respond({'error':'Conversation not found.'},404)
    return respond({'conversation':summary(id,row),'messages':row['messages'],'systemPrompt':row['systemPrompt']})
   body=req.post_data_json;row=bucket.get(id);revision=row['revision'] if row else 0
   if body['expectedRevision']!=revision or (row and row.get('deleted')):return respond({'error':'Conversation changed or was deleted on another device.'},409)
   if req.method=='PUT':
    row={**body,'revision':revision+1,'updatedAt':now()};bucket[id]=row;puts.append((account,id,revision,len(body['messages'])))
    return respond({'conversation':summary(id,row)},201)
   if req.method=='DELETE':bucket[id]={'deleted':True,'revision':revision+1};return respond({'deleted':True,'revision':revision+1})
  if u.path=='/api/chat':
   body=req.post_data_json;first=body['messages'][0]['content'];conv=body['conversationId'];i=provider_calls.get(conv,0)+1;provider_calls[conv]=i
   # 7 provider parts; the UI stores the complete accumulated answer, not only the recent model tail.
   piece=f'\nPart {i}: '+(f'{i} unique sentence of this response. '*330)+f' end-{i} '
   events=[{'type':'route','modelId':'test/model:free','provider':'openrouter','fallback':False,'reasoning':True},{'type':'delta','content':piece},{'type':'done','modelId':'test/model:free','provider':'openrouter','latency':1,'truncated':i<7}]
   return r.fulfill(content_type='application/x-ndjson',status=200,body=''.join(json.dumps(e)+'\n' for e in events))
  return r.continue_()
 page.route('**/*',route)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 a=browser.new_page(viewport={'width':1440,'height':850},reduced_motion='reduce');add_routes(a,account_a)
 a.goto(base+'/workspace');a.get_by_text('Synced to your account',exact=True).wait_for()
 box=a.get_by_role('textbox',name='Message Megan');box.fill('Saved long conversation');a.get_by_role('button',name='Send message').click()
 a.get_by_text('Answer completed in 7 free-model parts.').wait_for(timeout=60000)
 a.get_by_text('Synced to your account',exact=True).wait_for(timeout=30000)
 id=next(iter(records[account_a]));row=records[account_a][id]
 assert len(row['messages'])==2 and len(row['messages'][1]['content'])>60000 and 'end-7' in row['messages'][1]['content']
 assert [i[2] for i in puts if i[1]==id]==[0,1],puts
 a.reload();a.get_by_role('button',name='Saved long conversation',exact=True).wait_for()
 a.get_by_role('button',name='Saved long conversation',exact=True).click();a.locator('.message.assistant').get_by_text('end-7',exact=False).wait_for()
 assert len(a.locator('.message.assistant .message-content').inner_text())>60000
 # Separate device sees the actual saved conversation, no new model request.
 b=browser.new_page(viewport={'width':390,'height':850},reduced_motion='reduce');add_routes(b,account_a)
 b.goto(base+'/workspace');b.get_by_role('button',name='Open navigation').click()
 b.get_by_role('button',name='Saved long conversation',exact=True).wait_for()
 b.get_by_role('button',name='Saved long conversation',exact=True).click()
 b.locator('.message.assistant').get_by_text('end-7',exact=False).wait_for()
 assert provider_calls[id]==7
 c=browser.new_page(viewport={'width':1440,'height':850},reduced_motion='reduce');add_routes(c,account_b);c.goto(base+'/workspace');c.get_by_text('Synced to your account',exact=True).wait_for()
 assert c.get_by_role('button',name='Saved long conversation',exact=True).count()==0
 # A stale device may retain local copy, but cannot overwrite the newer revision.
 records[account_a][id]['revision']+=1
 records[account_a][id]['messages'][-1]['content']='NEWER DEVICE VERSION'
 a.get_by_role('textbox',name='Message Megan').fill('stale local edit')
 a.get_by_role('button',name='Send message').click()
 a.get_by_text('Cloud history could not be saved.',exact=False).wait_for(timeout=30000)
 assert records[account_a][id]['messages'][-1]['content']=='NEWER DEVICE VERSION'
 a.get_by_role('button',name='Send message').wait_for(timeout=50000)
 # Reload B to acquire the newest revision and delete with user confirmation.
 b.reload();b.get_by_role('button',name='Open navigation').click();b.get_by_role('button',name='Saved long conversation',exact=True).click()
 b.get_by_text('NEWER DEVICE VERSION',exact=True).wait_for()
 b.on('dialog',lambda dialog:dialog.accept());b.get_by_role('button',name='Open navigation').click()
 b.get_by_role('button',name='Delete Saved long conversation').click()
 b.get_by_role('button',name='Saved long conversation',exact=True).wait_for(state='detached')
 assert records[account_a][id]['deleted']
 a.reload();a.get_by_text('Synced to your account',exact=True).wait_for();assert a.get_by_role('button',name='Saved long conversation',exact=True).count()==0
 print('PASS: signed-in 7-part >60k answer saved in two logical writes; desktop refresh, second mobile device, distinct account isolation, stale revision refusal, confirmed deletion/tombstone',flush=True)
 browser.close()
