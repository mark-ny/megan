"""Local deterministic browser regression: MEGAN_URL=http://127.0.0.1:PORT python tests/drive-save-browser.py.
Mocks account, connector and model requests. No live provider calls, storage mutations, or external URLs.
Optional MEGAN_DRIVE_FIXTURE_PATH points to a temporary component harness with text/image controls;
otherwise tests the production workspace MessageRow wiring.
"""
import os, json
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright
base=os.environ["MEGAN_URL"].rstrip("/")
fixture=os.getenv("MEGAN_DRIVE_FIXTURE_PATH")
owner="fixture-owner"
text="Fixture answer to export. α"
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True,executable_path=os.getenv("CHROMIUM","/tmp/chromium"),args=["--no-sandbox"])
 for width in (1440,390):
  page=browser.new_page(viewport={"width":width,"height":850},reduced_motion='reduce')
  state={"configured":False,"connected":False,"account":owner}
  saves=[];connects=[]; failure={"outcome":None}
  def api(route):
   req=route.request
   if not req.url.startswith(base):return route.abort()
   path=urlparse(req.url).path
   if path=="/api/connectors":
    if req.method=="GET":
     return route.fulfill(json={"signedIn":True,"accountId":state["account"],"googleConfigured":state["configured"],"connected":["google-drive"],"driveSaveConnected":state["connected"]})
    body=req.post_data_json;connects.append(body)
    assert body["expectedAccountId"]==owner and body["connector"]=="google-drive-save"
    if body["action"]=="connect-google":
     state["connected"]=True
     return route.fulfill(json={"saved":True})
    if body["action"]=="test-drive-save":
     return route.fulfill(json={"tested":True})
    if body["action"]=="disconnect":
     state["connected"]=False
     return route.fulfill(json={"disconnected":True})
    raise AssertionError(body)
   if path=="/api/connectors/drive-save":
    assert req.headers["x-megan-account"]==owner and req.headers["x-megan-drive-save"]=="approved"
    name=unquote(req.headers["x-megan-filename"]);mime=req.headers["content-type"];payload=req.post_data_buffer
    saves.append((name,mime,payload))
    if mime=="text/markdown":
     assert payload==text.encode("utf-8")
    else:
     assert mime=="image/png" and payload.startswith(b"\x89PNG")
    if failure["outcome"]=="rejected":
     return route.fulfill(status=403,json={"error":"Google Drive API is disabled for the OAuth project.","outcome":"rejected","folderReady":False})
    if failure["outcome"]=="unknown":
     return route.fulfill(status=503,json={"error":"Save could not be confirmed.","outcome":"unknown","folderReady":True})
    return route.fulfill(json={"saved":{"id":"fixture-file","name":name,"mimeType":mime,"url":"https://drive.google.com/open?id=fixture-file"}})
   if path=="/api/account":
    return route.fulfill(json={"configured":True,"user":{"id":owner,"email":"fixture@example.invalid"},"keys":{"openrouter":True,"google":False,"tavily":False}})
   if path=="/api/health":
    return route.fulfill(json={"workspaceMode":"byok","database":{"connected":False},"serverKeys":{}})
   if path=="/api/chat":
    return route.fulfill(content_type='application/x-ndjson',body=''.join(json.dumps(e)+'\n' for e in [{'type':'delta','content':text},{'type':'done','provider':'openrouter','modelId':'test/model:free','latency':1,'truncated':False}]))
   if path.startswith("/api/"):
    return route.fulfill(json={"conversations":[],"revision":0,"data":{"projects":[],"memory":{"enabled":False,"text":""}}})
   return route.continue_()
  page.route("**/*",api)
  page.goto(base+"/connectors")
  card=page.locator('.connector-grid article').filter(has=page.get_by_role('heading',name='Google Drive Save',exact=True))
  card.get_by_text('SETUP REQUIRED',exact=True).wait_for()
  assert card.get_by_role('button',name='Connect Google Drive Save').count()==0
  assert not saves and not connects
  state['configured']=True; page.reload()
  card.get_by_role('button',name='Connect Google Drive Save',exact=True).click()
  card.get_by_text('CONNECTED',exact=True).wait_for()
  assert connects[-1]['connector']=='google-drive-save'
  assert page.locator('select option[value="google-drive-save"]').count()==0
  card.get_by_role('button',name='Test Save connection (no upload)').click()
  page.get_by_text('Google Drive Save connection test passed.',exact=False).wait_for()
  assert connects[-1]['action']=='test-drive-save' and not saves
  page.goto(base+(fixture or "/workspace"))
  if not fixture:
   page.get_by_text('fixture@example.invalid',exact=True).wait_for(state='attached')
   page.get_by_role('textbox',name='Message Megan').fill('Create a fixture answer')
   page.get_by_role('button',name='Send message').click()
   page.get_by_text(text,exact=True).wait_for()
  control=page.get_by_role('button',name='Save to Drive',exact=True).first
  control.wait_for(); assert not saves
  control.click()
  confirm=page.get_by_role('button',name='Save file to Drive',exact=True)
  confirm.wait_for(); assert not saves
  page.get_by_text("The folder is created if needed.",exact=False).wait_for()
  page.get_by_role('button',name='Cancel',exact=True).click()
  assert not saves
  control.click(); confirm.wait_for(); assert not saves
  confirm.click();page.get_by_text('Saved to the Megan folder in your Google Drive.',exact=True).wait_for()
  assert len(saves)==1
  assert page.get_by_role('link',name='Open saved file').get_attribute('href')=='https://drive.google.com/open?id=fixture-file'
  page.get_by_role('button',name='Done',exact=True).click()
  if fixture:
   img=page.get_by_role('button',name='Save to Drive',exact=True).nth(1)
   img.click();confirm.wait_for();assert len(saves)==1
   confirm.click();page.get_by_text('Saved to the Megan folder in your Google Drive.',exact=True).wait_for();assert len(saves)==2
   page.get_by_role('button',name='Done',exact=True).click()
  baseline=len(saves)
  for outcome,expected in [('rejected','This selected file was not uploaded.'),('unknown','Check Drive before trying again.')]:
   failure["outcome"]=outcome
   control.click();confirm.wait_for()
   confirm.click()
   alert=page.get_by_role('alert').filter(has_text=expected)
   alert.wait_for()
   assert ("The Megan folder was prepared before the upload." in alert.inner_text())==(outcome=="unknown")
   assert page.get_by_role('link',name='Manage or test Google Drive Save').count()==1
   assert page.get_by_role('link',name='Open saved file').count()==0
   page.get_by_role('button',name='Cancel',exact=True).click()
  assert len(saves)==baseline+2 # one request for each explicit click, never retries
  # Provider status may be stale after an account switch; never transmit prior content.
  state['account']='other-account'
  control.click()
  page.get_by_role('alert').filter(has_text='Your account changed').wait_for()
  assert len(saves)==baseline+2
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  page.close()
 browser.close()
print('PASS separate Drive connect UI; explicit text confirmation, exact payload, account switch guard and responsive layout'+('; image confirmation passed' if fixture else ''))
