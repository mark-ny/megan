"""Built-in guidance and private pack import fixture. No provider/cloud/external traffic."""
import os,json,copy
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_CREATIVE_QA_URL','http://127.0.0.1:4181')
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
WORKSPACE={'projects':[{'id':'existing-project','name':'Existing project','instructions':'Keep original project','files':[{'id':'existing-file','name':'Existing.txt','text':'Existing file text.'}]}],'memory':{'enabled':True,'text':'Keep personal memory','entries':[{'id':'existing-note','label':'Existing scoped memory','text':'Original memory record','projectId':'existing-project','updatedAt':1}]}}
PACK={'format':'megan-creative-project-v1','name':'Synthetic creative pack','instructions':'Original fixture instructions.','files':[{'name':'Fixture notes.md','text':'Original fixture knowledge. No private material.'}]}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 for width in (1440,390,320):
  context=browser.new_context(viewport={'width':width,'height':900},reduced_motion='reduce',permissions=['clipboard-read','clipboard-write'])
  page=context.new_page();errors=[];writes=[];calls=[];external=[];saved=copy.deepcopy(WORKSPACE);revision=[7]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def handle(route):
   req=route.request;url=urlparse(req.url)
   if not req.url.startswith(BASE):external.append(req.url);return route.abort()
   def reply(d,status=200):return route.fulfill(json=d,status=status)
   if url.path=='/api/account':return reply({'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False}})
   if url.path=='/api/health':return reply({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if url.path.startswith('/api/account/conversations'):return reply({'conversations':[]})
   if url.path=='/api/account/projects':
    assert parse_qs(url.query)['accountId']==[ACCOUNT]
    if req.method=='GET':return reply({'data':saved,'revision':revision[0]})
    assert req.method=='PUT'
    d=req.post_data_json;assert d['revision']==revision[0]
    writes.append(d);saved.clear();saved.update(d['data']);revision[0]+=1
    return reply({'data':saved,'revision':revision[0]})
   if url.path=='/api/chat':calls.append(req.post_data_json);return reply({'error':'Unexpected model call'},403)
   if url.path.startswith('/api/'):
    if req.method!='GET':calls.append(url.path)
    return reply({'models':[],'conversations':[],'skills':[]})
   return route.continue_()
  page.route('**/*',handle)
  page.goto(BASE+'/workspace?view=knowledge',wait_until='domcontentloaded',timeout=120000)
  library=page.get_by_role('region',name='Creative Team Library')
  expect(library).to_be_visible(timeout=60000)
  library.get_by_role('combobox',name='Filter creative category').select_option('marketing')
  first=library.get_by_role('article').first
  title=first.get_by_role('heading',level=3).inner_text()
  assert title
  first.locator('summary').click()
  expect(first.get_by_text('Provenance:',exact=False)).to_be_visible()
  search=library.get_by_role('textbox',name='Search creative guidance')
  search.fill(title.split()[0]);expect(library.get_by_role('article').first).to_be_visible()
  library.get_by_role('checkbox',name='Select '+title,exact=True).check()
  preview=library.get_by_label('Exact creative guidance preview')
  exact=preview.inner_text()
  assert title in exact and 'Provenance:' in exact and 'not proof of execution' in exact
  # Choice remains explicit when the card is hidden by search.
  search.fill('nonsenseNoMatchingCreativeGuidanceZZ');expect(library.get_by_text('No matching guidance.',exact=False)).to_be_visible()
  expect(preview).to_be_visible()
  library.get_by_role('button',name='Copy guidance').click()
  expect(library.get_by_role('status').filter(has_text='Exact selected guidance copied')).to_be_visible(timeout=10000)
  assert page.evaluate('navigator.clipboard.readText()')==exact
  assert not writes and not calls
  library.get_by_role('button',name='Stage selected guidance').click()
  staged=page.locator('.staged-context');expect(staged).to_contain_text('Creative Team Library')
  row=staged.locator('.context-row').filter(has_text='Creative Team Library')
  row.locator('summary').click();assert row.locator('pre').inner_text()==exact
  # Local evidence remains independently usable and does not replace Creative Team Library.
  if width<700:
   page.get_by_role('button',name='Open navigation').click()
  page.get_by_role('button',name='Knowledge',exact=True).click()
  evidence=page.get_by_role('region',name='Evidence')
  page.locator('#knowledge-files').set_input_files({'name':'local-fixture.txt','mimeType':'text/plain','buffer':b'Synthetic local document evidence. A useful local detail.'})
  expect(page.get_by_text('1 source imported.',exact=True)).to_be_visible(timeout=20000)
  evidence.get_by_role('textbox',name='Search document text').fill('useful')
  evidence.get_by_role('checkbox',name='Select',exact=False).first.check()
  evidence.get_by_role('button',name='Attach 1 excerpt').click()
  expect(staged).to_contain_text('Creative Team Library');expect(staged).to_contain_text('Knowledge excerpts')
  assert not calls and not writes
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  # Private owner pack: exact review, no mutation before explicit Add and Save.
  page.goto(BASE+'/workspace?view=projects',wait_until='domcontentloaded')
  imp=page.get_by_role('region',name='Import private creative project')
  expect(imp).to_be_visible(timeout=45000)
  picker=imp.get_by_label('Choose creative project JSON')
  picker.set_input_files({'name':'bad.json','mimeType':'application/json','buffer':json.dumps({**PACK,'memory':{'text':'bad overwrite'}}).encode()})
  expect(imp.get_by_role('alert')).to_contain_text('Invalid creative project pack')
  assert not writes and not calls
  picker.set_input_files({'name':'fixture.json','mimeType':'application/json','buffer':json.dumps(PACK).encode()})
  review=imp.get_by_role('region',name='Review creative project pack')
  expect(review).to_contain_text(PACK['instructions']);expect(review).to_contain_text('Fixture notes.md')
  assert not writes and not calls
  review.get_by_role('button',name='Add to workspace draft').click()
  expect(page.get_by_text('Creative project added as a new private draft',exact=False)).to_be_visible()
  assert not writes and not calls
  page.get_by_role('button',name='Save workspace').click()
  expect(page.get_by_text('Saved privately to your account.',exact=True)).to_be_visible(timeout=15000)
  assert len(writes)==1 and writes[0]['revision']==7 and saved['projects'][0]==WORKSPACE['projects'][0] and saved['memory']==WORKSPACE['memory']
  assert saved['projects'][1]['name']==PACK['name'] and saved['projects'][1]['instructions']==PACK['instructions']
  assert saved['projects'][1]['id']!='existing-project' and saved['projects'][1]['files'][0]['id']!='existing-file'
  assert saved['projects'][1]['files'][0]['text']==PACK['files'][0]['text']
  assert not calls and not errors and not external,(calls,errors,external)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  print(f'{width}px: searchable guidance, exact clipboard/stage, local evidence preserved, new owner-only draft and explicit Save; no model or external request',flush=True)
  context.close()
 # Guests may browse public advice but cannot import private workspace packs.
 guest=browser.new_page(viewport={'width':390,'height':900},reduced_motion='reduce')
 def guest_route(r):
  url=urlparse(r.request.url)
  if not r.request.url.startswith(BASE):return r.abort()
  if url.path=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False}})
  if url.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if url.path=='/api/account/projects':raise AssertionError('guest private project request')
  if url.path.startswith('/api/'):return r.fulfill(json={'models':[],'conversations':[],'skills':[]})
  return r.continue_()
 guest.route('**/*',guest_route);guest.goto(BASE+'/workspace?view=projects')
 expect(guest.get_by_text('Sign in to sync private projects.',exact=True)).to_be_visible(timeout=30000)
 assert not guest.get_by_role('region',name='Import private creative project').count()
 print('guest: private pack import unavailable',flush=True)
 guest.close();browser.close()
