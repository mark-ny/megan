"""Actual Chromium round trip through real OAuth handlers and synthetic local provider, no app login or live external network."""
import os, json, subprocess, time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect
PORT=os.getenv('MEGAN_MCP_AUTH_TEST_PORT','4326')
BASE='http://127.0.0.1:'+PORT
server=subprocess.Popen(['node','--import','tsx','tests/mcp-authorization-browser-fixture.ts'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
 for _ in range(80):
  if server.poll() is not None: raise RuntimeError(server.stderr.read())
  try:
   with urlopen(BASE+'/fixture-status',timeout=.2): break
  except Exception: time.sleep(.15)
 else: raise RuntimeError('Fixture did not start')
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),headless=True,args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':390,'height':844});outside=[];responses=[];callback=[]
  def route(r):
   if not r.request.url.startswith(BASE+'/'):
    outside.append(r.request.url);return r.abort()
   if 'operation=oauth-callback' in r.request.url: callback.append(r.request.url)
   return r.continue_()
  page.route('**/*',route)
  page.on('response',lambda response: responses.append(response.url))
  page.goto(BASE+'/');expect(page.locator('#status')).to_have_text('Disconnected')
  page.get_by_role('button',name='Connect OAuth').click();expect(page.locator('#review')).to_contain_text('mock-provider.example.net | read')
  assert not any('/fixture-provider' in url for url in responses)
  page.get_by_role('button',name='Continue to provider').click();expect(page.get_by_role('heading',name='Mock provider consent')).to_be_visible()
  page.get_by_role('link',name='Allow requested scope').click();expect(page.locator('#status')).to_have_text('Connected');assert 'mcpAuth=connected' in page.url
  page.reload();expect(page.locator('#status')).to_have_text('Connected')
  snapshot=page.evaluate("fetch('/api/account/third-party-plugins?operation=auth&accountId=browser-fixture').then(r=>r.text())")
  assert 'fixture-token-not-real' not in snapshot and 'fixture-refresh-not-real' not in snapshot
  assert page.evaluate('localStorage.length===0&&sessionStorage.length===0')
  page.get_by_role('button',name='Disconnect saved login').click();expect(page.locator('#status')).to_have_text('Disconnected');page.goto(callback[0]);expect(page.locator('#status')).to_have_text('Disconnected');assert 'mcpAuth=expired' in page.url
  with urlopen(BASE+'/fixture-status') as r: assert json.load(r)=={'starts':1,'exchanges':1}
  assert not outside;browser.close()
 print('PASS: real Chromium provider navigation, explicit consent, callback, server-side saved status after reload, disconnect, callback replay blocked, zero remote requests.')
finally:
 server.terminate();server.wait(timeout=10)
