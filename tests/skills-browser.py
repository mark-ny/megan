"""Real browser UI, intercepted account/skill/provider fixtures. No live inference."""
import json,os
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_SKILLS_URL','http://127.0.0.1:4158')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 for width in (1440,390,320):
  records={};requests=[];account={'id':'fixture-a','email':'test@example.invalid'}
  page=browser.new_page(viewport={'width':width,'height':850},reduced_motion='reduce')
  def route(r):
   req=r.request;u=urlparse(req.url)
   if not req.url.startswith(base):return r.abort()
   def respond(o,status=200):r.fulfill(status=status,content_type='application/json',body=json.dumps(o))
   if u.path=='/api/account':return respond({'configured':True,'user':account,'keys':{'openrouter':True,'google':False}})
   if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if u.path=='/api/skills':
    q=parse_qs(u.query);assert q['accountId']==[account['id']]
    slug=q.get('slug',[None])[0]
    if req.method=='POST':
     data=req.post_data_json;skill=data['skill'];records[skill['slug']]=skill
    elif req.method=='DELETE':records.pop(slug,None)
    elif slug:return respond({'skill':records[slug]})
    return respond({'skills':[{k:v for k,v in skill.items() if k!='instructions'} for skill in records.values()]})
   if u.path=='/api/chat':
    requests.append(req.post_data_json)
    return respond({'reply':'Skill used correctly.','modelId':'openrouter/free'})
   return r.continue_()
  page.route('**/*',route)
  def nav(name):
   if width<768:page.get_by_role('button',name='Open navigation').click()
   page.get_by_role('navigation',name='Main navigation').get_by_role('button',name=name,exact=True).click()
  page.goto(base+'/workspace')
  page.get_by_text('test@example.invalid').wait_for(state='attached')
  nav('Skills');page.get_by_role('heading',name='Skills.',exact=True).wait_for()
  page.get_by_label('Import skill file').set_input_files({'name':'SKILL.md','mimeType':'text/markdown','buffer':b'---\nname: visual-audit\ndescription: Review layout\n---\nInspect visual hierarchy first.'})
  page.get_by_text('Skill detected. Review the instructions, then save it.').wait_for()
  assert not records
  page.get_by_role('button',name='Save skill',exact=True).click()
  page.get_by_text('Saved to your account. Use /visual-audit in chat.').wait_for()
  assert records['visual-audit']['instructions']=='Inspect visual hierarchy first.'
  page.get_by_label('Import skill file').set_input_files({'name':'writing.json','mimeType':'application/json','buffer':json.dumps({'name':'Write Brief','description':'Concise','instructions':'Use plain English.'}).encode()})
  page.get_by_role('button',name='Save skill',exact=True).click();page.get_by_text('Saved to your account. Use /write-brief in chat.').wait_for()
  assert len(records)==2
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  # New device or tab fetches same persisted account-backed mock library.
  page.reload();page.get_by_text('test@example.invalid').wait_for(state='attached');nav('Chat') if width>=768 else None
  box=page.get_by_role('textbox',name='Message Megan')
  box.fill('/vis')
  page.get_by_role('button',name='visual-audit /visual-audit',exact=False).wait_for()
  box.press('Enter')
  page.get_by_text('Skill attached for your next message. Review it before sending.').wait_for()
  assert box.input_value()==''
  assert len(requests)==0
  box.fill('Review my website')
  page.get_by_role('button',name='Send message').click();page.get_by_text('Skill used correctly.').wait_for()
  assert len(requests)==1 and requests[0]['context']==[{'title':'Skill /visual-audit','text':'Inspect visual hierarchy first.','kind':'skill'}]
  # The skill has not silently attached to future messages.
  box.fill('Another message');page.get_by_role('button',name='Send message').click()
  page.wait_for_function("document.querySelectorAll('.message.assistant').length===2")
  assert len(requests)==2 and 'context' not in requests[1]
  nav('Skills');page.get_by_role('button',name='Write Brief /write-brief',exact=False).click()
  page.get_by_role('button',name='Delete',exact=True).click();page.get_by_role('button',name='Confirm delete').click()
  page.get_by_text('Skill removed from your account.').wait_for()
  assert list(records)==['visual-audit']
  print(f'PASS {width}px: Markdown/JSON import, reload, slash selection, exact one-turn attachment, delete',flush=True)
  page.close()
 browser.close()
