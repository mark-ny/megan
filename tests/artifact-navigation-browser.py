"""Compact artifact workspace regression. MEGAN_URL=http://127.0.0.1:PORT python tests/artifact-navigation-browser.py
All account/runner checks use fixtures; no provider/model call.
"""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=os.environ['MEGAN_URL'].rstrip('/')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce')
  calls=[]
  def route(r):
   u=urlparse(r.request.url)
   if not r.request.url.startswith(base):return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':'fixture','email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False}})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/account/conversations':return r.fulfill(json={'conversations':[]})
   if u.path=='/api/sandbox':
    calls.append(r.request.method)
    assert r.request.method=='GET'
    return r.fulfill(json={'enabled':True,'accountId':'fixture'})
   return r.continue_()
  page.route('**/*',route);page.goto(base+'/workspace')
  if width<=760:page.get_by_role('button',name='Open navigation').click()
  # Navigation may be a link in the integrated sidebar.
  nav=page.get_by_role('navigation',name='Main navigation')
  entry=nav.get_by_role('button',name='Artifacts',exact=True)
  if entry.count():entry.click()
  else:nav.get_by_role('link',name='Artifacts',exact=True).click()
  page.get_by_role('heading',name='Build, preview, export.').wait_for()
  assert page.get_by_role('button',name='Update preview').is_visible()
  assert page.get_by_role('button',name='Save revision').is_visible()
  assert page.get_by_role('button',name='Export safe HTML').is_visible()
  assert page.locator('iframe[title="Static artifact preview"]').is_visible()
  assert not page.get_by_role('button',name='Prepare dry-run plan').count()
  assert not page.get_by_role('region',name='Isolated runner').count()
  assert not page.get_by_label('Session revisions').is_visible()
  assert not page.get_by_role('button',name='Project brief',exact=True).is_visible()
  assert not page.get_by_role('button',name='Download original source (.txt)').is_visible()
  assert not calls
  page.get_by_text('Versions and export options',exact=True).click()
  assert page.get_by_label('Session revisions').is_visible()
  assert page.get_by_role('button',name='Download original source (.txt)').is_visible()
  page.get_by_text('Versions and export options',exact=True).click()
  # Save a revision, make a draft edit, cancel replacement and confirm both survive.
  editor=page.get_by_role('textbox',name='Artifact source')
  page.get_by_role('button',name='Save revision').click()
  editor.fill('<h1>Keep this draft</h1>')
  page.get_by_text('Start from a template',exact=True).click()
  page.once('dialog',lambda d:d.dismiss())
  page.get_by_role('button',name='Project brief',exact=True).click()
  assert editor.input_value()=='<h1>Keep this draft</h1>'
  page.get_by_text('Versions and export options',exact=False).click()
  assert page.get_by_label('Session revisions').locator('option').count()==2
  page.get_by_text('Versions and export options',exact=False).click()
  # Confirm explicitly. The new template is loaded and revision list cleared.
  page.once('dialog',lambda d:d.accept())
  page.get_by_role('button',name='Project brief',exact=True).click()
  assert 'Keep this draft' not in editor.input_value()
  page.get_by_text('Versions and export options',exact=True).click()
  assert page.get_by_label('Session revisions').locator('option').count()==1
  page.get_by_text('Versions and export options',exact=True).click()
  page.get_by_text('Start from a template',exact=True).click()
  assert not page.get_by_role('button',name='Run limited JS').count()
  assert not calls
  page.get_by_role('region',name='Artifact editor').get_by_label('Format').select_option('python')
  page.get_by_role('textbox',name='Artifact source').fill('print(42)')
  page.get_by_role('button',name='Prepare exact code run').wait_for()
  assert calls==['GET']
  assert not page.get_by_role('button',name='Prepare dry-run plan').is_visible()
  page.get_by_text('Advanced execution plan',exact=True).click()
  page.get_by_role('button',name='Prepare dry-run plan').click()
  page.get_by_text('Denied; no open ports',exact=True).wait_for()
  page.get_by_role('button',name='Prepare exact code run').click()
  assert page.get_by_role('button',name='Run in managed sandbox').is_disabled()
  assert calls==['GET']
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  print(f'PASS {width}px compact artifact default and contextual controls; no execution without consent')
  page.close()
 browser.close()
