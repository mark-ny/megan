"""Actual mobile/desktop browser QA of compact chat, mocked account/API/voice. No external calls."""
import os,json,sys
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_COMPOSER_URL','http://127.0.0.1:4303').rstrip('/')
SKILL={'name':'Audit','slug':'audit','description':'Review layout','instructions':'Check layout before writing.'}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [360,390,1440]:
  page=browser.new_page(viewport={'width':width,'height':800},is_mobile=width<500,has_touch=width<500,reduced_motion='reduce');calls=[];errors=[];network=[]
  page.on('pageerror',lambda err:errors.append(str(err)))
  def route(r):
   path=urlparse(r.request.url).path
   if not r.request.url.startswith(BASE):network.append(r.request.url);return r.abort()
   if path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':'fixture-a','email':'fixture@example.invalid'},'keys':{'openrouter':True,'google':False,'tavily':False}})
   if path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
   if path=='/api/models':return r.fulfill(json={'models':[],'source':'curated-unverified'})
   if path=='/api/account/plugins':return r.fulfill(json={'installed':['calculator','json-toolkit']})
   if path=='/api/connectors':return r.fulfill(json={'signedIn':True,'accountId':'fixture-a','connected':[]})
   if path=='/api/skills':return r.fulfill(json={'skill':SKILL} if parse_qs(urlparse(r.request.url).query).get('slug') else {'skills':[{k:v for k,v in SKILL.items() if k!='instructions'}]})
   if path.startswith('/api/'):
    if r.request.method!='GET':calls.append(path);return r.fulfill(status=400,json={'error':'Unexpected request'})
    return r.fulfill(json={'items':[],'models':[],'installed':[],'skills':[],'conversations':[]})
   return r.continue_()
  page.route('**/*',route)
  page.add_init_script("""window.voiceFixture={starts:0,aborts:0};class MockRecognition{start(){window.voiceFixture.starts++}abort(){window.voiceFixture.aborts++}stop(){this.onend?.()}};Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:MockRecognition});""")
  page.goto(BASE+'/workspace');page.get_by_text('fixture@example.invalid').wait_for(state='attached');box=page.get_by_role('textbox',name='Message Megan');expect(box).to_be_visible();plus=page.get_by_role('button',name='Chat tools',exact=True);voice=page.get_by_role('button',name='Voice controls',exact=True);expect(plus).to_be_visible();expect(voice).to_be_visible();assert page.get_by_role('button',name='Plugins',exact=True).count()==0 and page.get_by_role('button',name='Connected apps & MCP',exact=True).count()==0
  empty=page.locator('.composer').bounding_box();whole=page.locator('.composer-wrap').bounding_box();assert empty['height']<90,(width,empty);assert box.bounding_box()['height']<=46;assert not page.get_by_role('button',name='Send message').is_enabled();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.screenshot(path=f'/tmp/megan-composer-after-{width}.png')
  box.fill('A long editable draft. '*30);expect(page.get_by_role('button',name='Send message')).to_be_enabled();page.wait_for_timeout(100);assert box.bounding_box()['height']>44 and box.bounding_box()['height']<=144
  box.fill('Keep draft');expect(box).to_have_value('Keep draft');assert box.bounding_box()['height']<=46
  # keyboard activation + Escape and focus; touch activation on mobile
  plus.focus();plus.press('Enter');tools=page.get_by_role('dialog',name='Chat tools');expect(tools).to_be_visible();assert tools.bounding_box()['x']>=0 and tools.bounding_box()['x']+tools.bounding_box()['width']<=width+1
  page.keyboard.press('Escape');expect(tools).not_to_be_visible();expect(plus).to_be_focused()
  if width<500:plus.tap()
  else:plus.click()
  tools.get_by_role('button',name='Plugins',exact=True).click();tools.get_by_role('button',name='Calculator',exact=True).click();tools.get_by_role('textbox',name='Expression').fill('6 * 7');tools.get_by_role('button',name='Calculate',exact=True).click();expect(tools.locator('.plugin-result')).to_have_text('42');tools.get_by_role('button',name='Attach result to chat').click();expect(page.locator('.staged-context')).to_contain_text('Plugin: Calculator');expect(box).to_have_value('Keep draft');assert not calls
  plus.click();tools.get_by_role('button',name='Connected apps & MCP',exact=True).click();expect(tools.get_by_label('Read-only tool')).to_be_visible();expect(tools.get_by_role('button',name='Run approved read')).to_be_disabled();page.get_by_role('button',name='Close chat tools').click();expect(tools).not_to_be_visible();expect(box).to_have_value('Keep draft');expect(page.locator('.staged-context')).to_contain_text('Plugin: Calculator')
  plus.click();group=tools.get_by_role('group',name='Web search mode');group.get_by_role('button',name='On',exact=True).click();assert page.get_by_role('button',name='Search web',exact=True).get_attribute('aria-pressed')=='true';tools.get_by_role('button',name='Edit public search query').click();page.get_by_role('region',name='Public search query').get_by_label('Public search query').fill('public query');page.get_by_role('button',name='Use message topic').click();plus.click();group.get_by_role('button',name='Auto',exact=True).click();tools.get_by_text('Response routing & quotas').click();expect(tools.get_by_text('Auto Router chooses a verified free model',exact=False)).to_be_visible();page.keyboard.press('Escape')
  voice.click();dialog=page.get_by_role('dialog',name='Voice controls');expect(dialog).to_be_visible();assert page.evaluate('window.voiceFixture.starts')==0;expect(dialog.get_by_role('button',name='Start microphone')).to_be_disabled();dialog.get_by_role('checkbox',name='Enable microphone',exact=False).check();dialog.get_by_role('button',name='Start microphone').click();page.wait_for_function('window.voiceFixture.starts===1');box.click();expect(dialog).to_be_visible();expect(box).to_have_value('Keep draft');page.get_by_role('button',name='Close voice controls').click();page.wait_for_function('window.voiceFixture.aborts>=1');voice.click();expect(dialog.get_by_role('button',name='Start microphone')).to_be_disabled();page.keyboard.press('Escape');expect(voice).to_be_focused()
  box.fill('/au');slash=page.get_by_label('Skill commands');expect(slash).to_be_visible();expect(slash.get_by_role('button',name='Audit /audit')).to_be_visible();box.press('Enter');expect(page.locator('.staged-context')).to_contain_text('Skill /audit');expect(page.locator('.staged-context')).to_contain_text('Plugin: Calculator');expect(box).to_have_value('')
  if width<500:
   page.evaluate("Object.defineProperty(window.visualViewport,'height',{configurable:true,get:()=>420});window.visualViewport.dispatchEvent(new Event('resize'))")
   page.wait_for_function("document.querySelector('.megan-shell').getBoundingClientRect().height<=421");assert page.locator('.composer').bounding_box()['y']+page.locator('.composer').bounding_box()['height']<=421, page.evaluate("Object.fromEntries(['.megan-shell','.megan-main','.workspace-chat-pane','.chat-feed','.composer-wrap','.composer','.staged-context'].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return [s,{top:r.top,bottom:r.bottom,height:r.height}]}))");page.evaluate("delete window.visualViewport.height;window.visualViewport.dispatchEvent(new Event('resize'))")
  assert not calls,calls;assert not errors,errors;assert not network,network;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');print(f'PASS {width}px: empty composer {empty["height"]:.1f}px, complete bottom area {whole["height"]:.1f}px; single-row/grow, keyboard/touch menus, local plugin, retained context, web modes, reviewed voice consent/stop, slash skill, visual viewport fit',flush=True);page.close()
 browser.close()
