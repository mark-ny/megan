"""Same-shell navigation browser acceptance. Mock all API calls; no provider inference or private data."""
import sys,os,time,json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=sys.argv[1].rstrip('/') if len(sys.argv)>1 else 'http://127.0.0.1:3000'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  ctx=browser.new_context(viewport={'width':width,'height':900});page=ctx.new_page();writes=[];account_id=['fixture-a'];load_count=[];media_submits=[];media_quotes=[];media_status=[];allow_explicit=[False]
  def route(r):
   parsed=urlparse(r.request.url);path=parsed.path
   if not r.request.url.startswith(base):return r.abort()
   if path.startswith('/api/'):
    if r.request.method!='GET':
     if allow_explicit[0] and path=='/api/video/quote':
      media_quotes.append(r.request.post_data_json);return r.fulfill(json={'quote':'fixture-quote','expiresAt':int(time.time()*1000)+600000,'model':'Fixture video','estimatedCostUsd':0.12,'duration':4,'resolution':'720p','aspectRatio':'9:16','referenceImage':False})
     if allow_explicit[0] and path=='/api/video/submit':
      media_submits.append(r.request.post_data_json);assert media_submits[-1]['confirmed'] is True;return r.fulfill(json={'job':'fixture-job','status':'pending','model':'Fixture video','estimatedCostUsd':0.12})
     if allow_explicit[0] and path=='/api/video/status':
      media_status.append(r.request.post_data_json);return r.fulfill(json={'status':'in_progress','stage':'generating','progress':25,'downloadable':False})
     if allow_explicit[0] and path.startswith('/api/account/conversations'):return r.fulfill(status=409,json={'error':'Mocked local-only history'})
     writes.append(path);return r.fulfill(status=400,json={'error':'Unexpected operation in navigation-only test'})
    if path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':account_id[0],'email':account_id[0]+'@example.invalid'},'keys':{'openrouter':True,'google':False,'tavily':False,'cloudflare':False}})
    if path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
    if path=='/api/connectors':return r.fulfill(json={'signedIn':True,'accountId':account_id[0],'googleConfigured':False,'connected':[]})
    if path=='/api/reasoning/models':return r.fulfill(json={'openrouter':[],'google':[],'openrouterVerified':False})
    if path=='/api/image/models':return r.fulfill(json={'models':[]})
    if path=='/api/video/models':return r.fulfill(json={'models':[{'id':'fixture/video','name':'Fixture video','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False}]})
    if path=='/api/models':return r.fulfill(status=503,json={'error':'Mock offline catalog'})
    if path=='/api/account/conversations':return r.fulfill(json={'conversations':[]})
    return r.fulfill(json={'items':[],'models':[],'skills':[],'conversations':[],'projects':[]})
   return r.continue_()
  page.route('**/*',route);page.add_init_script('''(()=>{const original=window.fetch.bind(window);window.__fixtureChatCalls=0;window.fetch=(url,options)=>{if(!String(url).endsWith('/api/chat'))return original(url,options);window.__fixtureChatCalls++;const encoder=new TextEncoder();return Promise.resolve(new Response(new ReadableStream({start(c){const emit=o=>c.enqueue(encoder.encode(JSON.stringify(o)+'\\n'));emit({type:'route',provider:'openrouter',modelId:'openrouter/free',fallback:false,reasoning:false});emit({type:'delta',content:'\\x60\\x60\\x60html\\n<main><h1>Stream'});setTimeout(()=>{emit({type:'delta',content:' completed</h1></main>\\n\\x60\\x60\\x60'});emit({type:'done',provider:'openrouter',modelId:'openrouter/free',latency:1,truncated:false});c.close();},2200)}}),{headers:{'Content-Type':'application/x-ndjson'}}));};})();''');page.on('domcontentloaded',lambda:load_count.append(1));page.goto(base+'/workspace');page.get_by_text('fixture-a@example.invalid').wait_for(state='attached');page.evaluate('window.__workspaceSentinel=123')
  def nav(name,kind='link'):
   if width<=760:page.get_by_role('button',name='Open navigation').click()
   if name in ('Deep reasoning','Intelligence Tools','Deep research','Connected apps','Image Studio','Video Studio'):
    toggle=page.get_by_role('button',name='Intelligence & Create',exact=True)
    if toggle.get_attribute('aria-expanded')=='false':toggle.click()
   loc=page.get_by_role(kind,name=name,exact=True)
   loc.click()
  box=page.get_by_role('textbox',name='Message Megan');box.fill('Keep this unsent chat draft')
  nav('Deep reasoning');expect(page.locator('.breadcrumb strong')).to_have_text('Deep reasoning');expect(page).to_have_url(base+'/workspace?view=reasoning');expect(page.locator('.workspace-tool-reasoning')).to_be_visible();reason=page.locator('.workspace-tool-reasoning textarea');reason.fill('Keep reasoning draft');
  nav('Intelligence Tools');expect(page.locator('.workspace-tool-intelligence')).to_be_visible();page.get_by_label('Or paste table data').fill('name,value\nA,5');page.get_by_role('button',name='Analyze locally').click();page.get_by_text('1 rows · 2 columns').wait_for();
  nav('Deep research');page.get_by_label('Public research question').fill('How are two frameworks different?');page.get_by_role('button',name='Create research plan').click();
  nav('Connected apps');expect(page.locator('.workspace-tool-connectors')).to_be_visible();expect(page.get_by_role('heading',name='Connected apps.')).to_be_visible();
  nav('Image Studio');expect(page.locator('.workspace-tool-image')).to_be_visible();image_prompt=page.locator('.workspace-tool-image textarea');image_prompt.fill('Keep image draft');
  nav('Video Studio');expect(page.locator('.workspace-tool-video')).to_be_visible();page.locator('#vs-prompt').fill('Keep video draft');
  if width<=760:page.get_by_role('button',name='Open navigation').click()
  page.get_by_role('link',name='Privacy & API keys').click();expect(page.locator('.workspace-tool-privacy')).to_be_visible();expect(page.locator('.workspace-tool-privacy h1')).to_be_visible();
  page.go_back();expect(page.locator('.workspace-tool-video')).to_be_visible();assert page.locator('#vs-prompt').input_value()=='Keep video draft';page.go_forward();expect(page.locator('.workspace-tool-privacy')).to_be_visible();
  nav('Chat','button');expect(box).to_be_visible();assert box.input_value()=='Keep this unsent chat draft';
  nav('Image Studio');assert image_prompt.input_value()=='Keep image draft';nav('Deep reasoning');assert reason.input_value()=='Keep reasoning draft';nav('Intelligence Tools');assert page.get_by_label('Or paste table data').input_value()=='name,value\nA,5';page.get_by_text('1 rows · 2 columns').wait_for();nav('Deep research');assert page.get_by_label('Public research question').input_value()=='How are two frameworks different?';
  page.locator('.workspace-tool-intelligence').get_by_role('link',name='Sign in and save a free-plan Tavily key in Connections.').click();expect(page.get_by_role('dialog',name='Connect your models')).to_be_visible();page.get_by_role('button',name='Close connections').click();expect(page.locator('.workspace-tool-intelligence')).to_be_visible();
  assert page.evaluate('window.__workspaceSentinel')==123 and len(load_count)==1 and len(ctx.pages)==1,(load_count,len(ctx.pages));assert not writes,writes;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  allow_explicit[0]=True
  nav('Chat','button');box.fill('Create a simple HTML page');page.get_by_role('button',name='Send message').click();page.get_by_role('button',name='Stop response').wait_for();nav('Deep reasoning');page.wait_for_timeout(2500);nav('Chat','button');panel=page.get_by_role('complementary',name='Generated artifact');panel.wait_for();assert page.evaluate('window.__fixtureChatCalls')==1
  panel.get_by_role('button',name='Code',exact=True).click();artifact_editor=panel.get_by_role('textbox',name='Generated artifact source');artifact_editor.fill(artifact_editor.input_value().replace('Stream completed','Unsaved artifact edit'));nav('Image Studio');nav('Chat','button');expect(artifact_editor).to_be_visible();assert 'Unsaved artifact edit' in artifact_editor.input_value()
  panel.get_by_role('button',name='Close artifact preview').click();nav('Video Studio');page.locator('#vs-prompt').fill('Explicit mocked video job');page.get_by_role('button',name='Review generation cost').click();page.get_by_label('I authorize this one generation').check();page.get_by_role('button',name='Confirm paid generation').click();page.get_by_text('Awaiting provider output').wait_for();assert len(media_submits)==1 and len(media_quotes)==1;nav('Chat','button');page.wait_for_timeout(250);nav('Video Studio');page.get_by_text('Awaiting provider output').wait_for();assert len(media_submits)==1 and len(media_quotes)==1;assert not writes,writes;assert len(ctx.pages)==1 and page.evaluate('window.__workspaceSentinel')==123
  print(f'{width}px: explicit mocked chat stream survives pane switch, unsaved artifact edit retained, confirmed mocked video job remains single submission',flush=True)
  account_id[0]='fixture-b';page.evaluate('window.dispatchEvent(new Event("focus"))');page.get_by_text('fixture-b@example.invalid').wait_for(state='attached');nav('Deep research');expect(page.get_by_label('Public research question')).to_have_value('');nav('Image Studio');expect(page.locator('.workspace-tool-image textarea')).to_have_value('');
  print(f'{width}px: same document and single tab; chat/media/reasoning/research draft retention, history, dialog, account scope reset; no API writes',flush=True);ctx.close()
 # direct URLs still render standalone route; avoid live provider calls by mocking catalog/account.
 ctx=browser.new_context();page=ctx.new_page();page.route('**/api/**',lambda r:r.fulfill(json={'configured':False,'user':None,'keys':{'openrouter':False,'google':False,'tavily':False},'models':[],'openrouter':[],'google':[],'signedIn':False,'connected':[]}));
 for path,selector in [('/reasoning','.reasoning-shell'),('/intelligence-tools','main'),('/intelligence-tools?mode=deep','main'),('/connectors','.connector-page'),('/image','main'),('/video','main'),('/privacy','.document-content')]:
  page.goto(base+path);page.locator(selector).first.wait_for();assert page.locator('.megan-shell').count()==0
 page.goto(base+'/workspace?view=execution');expect(page.get_by_role('heading',name='Build, preview, export.')).to_be_visible();page.goto(base+'/workspace?view=agents');expect(page.locator('.phase-panel:not([hidden])')).to_be_visible();print('Direct standalone routes and workspace query deep links passed');ctx.close();browser.close()
