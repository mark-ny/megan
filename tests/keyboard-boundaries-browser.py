"""Keyboard accessibility for existing dialogs and offscreen mobile navigation."""
import os
from playwright.sync_api import sync_playwright
BASE=os.environ['MEGAN_KEYBOARD_URL']
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 for w,h in [(1440,900),(768,900),(390,844),(320,700)]:
  page=browser.new_page(viewport={'width':w,'height':h},reduced_motion='reduce')
  def route(r):
   u=r.request.url
   if u==BASE+'/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False,'google':False}})
   if u==BASE+'/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.startswith(BASE) and r.request.method in ('GET','HEAD'):return r.continue_()
   return r.abort()
  page.route('**/*',route)
  page.goto(BASE+'/workspace',wait_until='networkidle')
  drawer=page.locator('.megan-sidebar')
  main=page.locator('.megan-main')
  if w<=760:
   assert drawer.evaluate('e=>e.inert')
   menu=page.get_by_role('button',name='Open navigation',exact=True)
   menu.focus();page.keyboard.press('Enter')
   page.wait_for_function("document.activeElement?.closest('.megan-sidebar')")
   assert main.evaluate('e=>e.inert') and not drawer.evaluate('e=>e.inert')
   for key in ['Tab']*22+['Shift+Tab']*6:
    page.keyboard.press(key);assert page.evaluate("!!document.activeElement?.closest('.megan-sidebar')"),(w,key)
   page.keyboard.press('Escape')
   page.wait_for_function("document.activeElement?.getAttribute('aria-label')==='Open navigation'")
   assert drawer.evaluate('e=>e.inert') and not main.evaluate('e=>e.inert')
  else:assert not drawer.evaluate('e=>e.inert')
  trigger=page.locator('.topbar-actions').get_by_role('button',name='Connect API key',exact=True)
  trigger.focus();page.keyboard.press('Enter')
  # The dialog's aria-labelledby text is implementation-specific; locate role.
  page.get_by_role('dialog').wait_for()
  page.wait_for_function("document.activeElement?.closest('[role=dialog]')")
  assert drawer.evaluate('e=>e.inert') and main.evaluate('e=>e.inert')
  for key in ['Tab']*22+['Shift+Tab']*8:
   page.keyboard.press(key);assert page.evaluate("!!document.activeElement?.closest('[role=dialog]')"),(w,key)
  page.keyboard.press('Escape');page.get_by_role('dialog').wait_for(state='detached')
  page.wait_for_function("document.activeElement?.classList.contains('connect-button')")
  assert not main.evaluate('e=>e.inert')
  # Change from Connections to a lazy-loaded account dialog: same boundary,
  # no background focus, and close restores the original Connections trigger.
  trigger.focus();page.keyboard.press('Enter')
  page.get_by_role('button',name='Sign in to sync keys').click()
  page.get_by_role('heading',name='Sign in or create account').wait_for()
  page.wait_for_function("document.activeElement?.closest('[role=dialog]')")
  for key in ['Tab']*13+['Shift+Tab']*5:
   page.keyboard.press(key);assert page.evaluate("!!document.activeElement?.closest('[role=dialog]')"),(w,key)
  page.keyboard.press('Escape');page.get_by_role('dialog').wait_for(state='detached')
  page.wait_for_function("document.activeElement?.classList.contains('connect-button')")
  assert not main.evaluate('e=>e.inert')
  print(f'{w}px keyboard modal containment, lazy dialog, Escape and focus restore; mobile inert drawer passed',flush=True)
  page.close()
 browser.close()
