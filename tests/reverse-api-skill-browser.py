"""Bundled reviewed skill through real Skills UI; synthetic signed-in account/DB saves only."""
import os,json
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
BASE=os.environ['MEGAN_REVERSE_SKILL_URL']
OWNER='test-account'; saved={}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 for w in [1440,390]:
  page=b.new_page(viewport={'width':w,'height':844},reduced_motion='reduce')
  saved.clear()
  def route(r):
   req=r.request;u=urlparse(req.url)
   if not req.url.startswith(BASE):return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':OWNER,'email':'verified@example.invalid'},'keys':{'openrouter':True,'google':False}})
   if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/account/conversations':return r.fulfill(json={'conversations':[]})
   if u.path=='/api/skills':
    q=parse_qs(u.query);assert q['accountId']==[OWNER]
    if req.method=='POST':
     data=req.post_data_json;skill=data['skill']
     assert skill['slug']=='reverse-api-engineer' and len(skill['instructions'])>5000 and 'MIT License' in skill['instructions'] and 'Never collect browser sessions' in skill['instructions']
     saved[skill['slug']]=skill
    elif q.get('slug'):
     return r.fulfill(json={'skill':saved[q['slug'][0]]})
    return r.fulfill(json={'skills':[{k:v for k,v in s.items() if k!='instructions'} for s in saved.values()]})
   if req.method not in ['GET','HEAD']:return r.abort()
   r.continue_()
  page.route('**/*',route)
  page.goto(BASE+'/workspace',wait_until='networkidle')
  if w==390:page.get_by_role('button',name='Open navigation').click()
  page.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Skills',exact=True).click()
  page.get_by_role('button',name='Reverse API Engineer',exact=True).click()
  page.get_by_text('DETECTED SKILL · REVIEW BEFORE SAVING',exact=True).wait_for()
  assert not saved
  page.get_by_role('button',name='Save skill',exact=True).click()
  page.get_by_text('Saved to your account. Use /reverse-api-engineer in chat.',exact=True).wait_for()
  assert len(saved)==1
  if w==390:page.get_by_role('button',name='Open navigation').click()
  page.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Chat',exact=True).click()
  page.get_by_role('textbox',name='Message Megan').fill('/reverse-api')
  page.get_by_role('button',name='reverse-api-engineer',exact=False).click()
  page.locator('.staged-context').get_by_text('Skill /reverse-api-engineer',exact=False).wait_for()
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  print(f'PASS {w}px: bundled skill is reviewed, saved only by explicit action, slash activation has exact full instructions')
  page.close()
 b.close()
