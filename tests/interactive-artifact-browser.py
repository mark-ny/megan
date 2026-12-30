"""Run against combined Megan server. No real account, DB or sandbox/provider calls."""
import os,json,sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=sys.argv[1].rstrip('/') if len(sys.argv)>1 else 'http://127.0.0.1:3000'
source='''<main><h1>Interactive fixture</h1><button id="counterButton">Increment</button><p id="output">0</p><a href="https://evil.invalid/">Blocked link</a><script>let count=0; const btn=document.getElementById('counterButton'); btn.addEventListener('click',()=>{count++; document.getElementById('output').textContent=String(count); console.log(count);});</script></main>'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':900});external=[];managed=[]
  def route(r):
   u=urlparse(r.request.url)
   if not r.request.url.startswith(base):external.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':'fixture','email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False}})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/account/conversations':return r.fulfill(json={'conversations':[]})
   if u.path=='/api/sandbox':
    if r.request.method=='GET':return r.fulfill(json={'enabled':True,'accountId':'fixture'})
    b=r.request.post_data_json;assert b['consent'] is True and b['runtime']=='python' and b['source']=='print(42)' and len(b['digest'])==64;managed.append(b);return r.fulfill(json={'stdout':'42','stderr':'','exitCode':0,'truncated':False})
   return r.continue_()
  page.route('**/*',route);page.goto(base+'/workspace')
  if width<=760:page.get_by_role('button',name='Open navigation').click()
  page.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Artifacts',exact=True).click()
  editor=page.get_by_role('textbox',name='Artifact source');editor.fill(source)
  page.get_by_role('button',name='Run limited JS').click();f=page.frame_locator('iframe[title="Isolated limited JavaScript run"]')
  f.get_by_text('Running · limited interactive JavaScript').wait_for();assert page.locator('iframe[title="Isolated limited JavaScript run"]').get_attribute('sandbox')=='allow-scripts'
  f.get_by_role('button',name='Increment').click();f.get_by_role('button',name='Increment').click();assert f.locator('#output').inner_text()=='2';assert f.locator('#__megan_run_output').inner_text().strip()=='1\n2'
  assert f.locator('a').get_attribute('href') is None;assert f.locator('body').evaluate('el=>{try{parent.document;return false}catch{return true}}');assert f.locator('body').evaluate('el=>{try{localStorage.getItem("x");return false}catch{return true}}')
  page.get_by_role('button',name='Stop run').click();assert page.locator('iframe[title="Isolated limited JavaScript run"]').count()==0
  page.get_by_role('button',name='Save revision').click();editor.fill(source.replace('Interactive fixture','Edited fixture'));page.get_by_text('Versions and export options',exact=False).click();page.get_by_label('Session revisions').select_option('0');page.get_by_role('button',name='Compare draft').click();page.get_by_label('Artifact revision diff').get_by_text('Edited fixture',exact=False).wait_for();page.get_by_role('button',name='Restore revision').click();assert editor.input_value()==source
  editor.fill('<main><h1>Attack</h1><script>fetch("https://evil.invalid/");</script></main>');page.get_by_role('button',name='Run limited JS').click();f.locator('#__megan_run_status').get_by_text('Stopped:',exact=False).wait_for();page.get_by_role('button',name='Stop run').click()
  page.get_by_role('region',name='Artifact editor').locator('label').filter(has_text='Format').locator('select').select_option('python');editor.fill('print(42)');page.get_by_role('button',name='Prepare exact code run').click();button=page.get_by_role('button',name='Run in managed sandbox');assert button.is_disabled();page.get_by_label('I approve sending this exact code').check();button.click();page.get_by_text('42',exact=True).wait_for();assert len(managed)==1
  assert not any('evil.invalid' in item for item in external),external
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  print(f'{width}px: limited JS interaction, sandbox opaque origin, stop, revision compare/restore, attack blocked, explicitly approved mocked Python execution PASS',flush=True);page.close()
 browser.close()
