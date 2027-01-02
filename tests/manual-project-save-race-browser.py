"""Deterministic React/IndexedDB recovery-versus-explicit-save race.
No native media decoders, remote providers, worker, or network calls."""
import os,pathlib,subprocess,tempfile
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 d=pathlib.Path(td);bundle=d/'fixture.js'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'tests/manual-project-save-race-fixture.tsx'),'--bundle','--platform=browser','--format=iife',f'--outfile={bundle}'],check=True,cwd=ROOT)
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page(viewport={'width':390,'height':550});unexpected=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route(r):
  if r.request.url=='http://127.0.0.1:41322/':r.fulfill(body='<!doctype html><meta charset=utf-8><body><div id="fixture"></div></body>',content_type='text/html')
  else:unexpected.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto('http://127.0.0.1:41322/');page.add_script_tag(path=str(bundle));page.add_style_tag(path=str(d/'fixture.css'))
 def begin(scope,name):
  page.evaluate('(v)=>{GalleryRaceFixture.gate();GalleryRaceFixture.mount(v[0],v[1])}',[scope,name])
  save=page.get_by_role('button',name='Save & return',exact=True);expect(save).to_be_enabled(timeout=10000);return save
 def wait_auto():
  page.wait_for_function('GalleryRaceFixture.gateStarted()',timeout=10000)
  expect(page.locator('#auto')).to_have_text('automatic recovery in progress')
 def inspect(scope):return page.evaluate('(s)=>GalleryRaceFixture.inspect(s)',scope)
 # Pointer down immediately before debounce fires; the button must not lose
 # its explicit click when automatic recovery starts between down and up.
 save=begin('race-one','Queued photo edit');box=save.bounding_box();assert box
 page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);page.mouse.down()
 wait_auto();expect(save).to_be_enabled();page.mouse.up()
 expect(page.get_by_label('Device recovery status')).to_contain_text('Finishing recovery save before your requested action')
 expect(save).to_be_disabled();assert inspect('race-one')['records']==[]
 page.evaluate('GalleryRaceFixture.release()')
 expect(page.get_by_role('button',name='Open Queued photo edit',exact=True)).to_be_visible(timeout=10000)
 assert inspect('race-one')=={'records':[{'name':'Queued photo edit','bytes':[7,2,3,4],'revision':1}],'recovery':None}
 # CAS conflict: a different editor wins the recovery slot while our own
 # recovery hashes are gated. A queued named save still succeeds and must
 # not consume the other recovery draft.
 save=begin('race-conflict','Independent named edit');wait_auto();expect(save).to_be_enabled();save.click()
 expect(page.get_by_label('Device recovery status')).to_contain_text('Finishing recovery save before your requested action')
 page.evaluate("GalleryRaceFixture.otherDraft('race-conflict')");page.evaluate('GalleryRaceFixture.release()')
 expect(page.get_by_role('button',name='Open Independent named edit',exact=True)).to_be_visible(timeout=10000)
 expect(page.get_by_role('button',name='Resume draft Protected other draft',exact=True)).to_be_visible()
 assert inspect('race-conflict')=={'records':[{'name':'Independent named edit','bytes':[7,2,3,4],'revision':1}],'recovery':'Protected other draft'}
 # Account/component switch while the explicit action is waiting must not
 # create a saved slot in either the old or new scope.
 save=begin('race-old-account','Old account edit');wait_auto();save.click()
 expect(page.get_by_label('Device recovery status')).to_contain_text('Finishing recovery save')
 page.evaluate("GalleryRaceFixture.mount('race-new-account','New account',true)")
 expect(page.locator('#scope')).to_have_text('race-new-account');expect(page.get_by_role('button',name='New project',exact=True)).to_be_enabled()
 page.evaluate('GalleryRaceFixture.release()')
 page.wait_for_function("async ()=>(await GalleryRaceFixture.inspect('race-old-account')).recovery==='Old account edit'",timeout=10000)
 assert inspect('race-old-account')=={'records':[],'recovery':'Old account edit'}
 assert inspect('race-new-account')=={'records':[],'recovery':None}
 assert not unexpected and not errors,(unexpected,errors)
 print('Three deterministic real React/IndexedDB race cases passed: pointer click during gated recovery, recovery CAS conflict with protected draft, account unmount before queued save. No remote requests or native rendering.')
 browser.close()
