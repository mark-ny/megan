"""Real Megan /video manual editor -> Blood WASM -> replacement timeline; no external service."""
import os,json,tempfile,pathlib,subprocess,hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4199')
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);ref=root/'reference.webm';replacement=root/'replacement.webm'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=green:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=1','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]','-map','[v]','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(ref)],check=True)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc2=s=320x180:r=24:d=5','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(replacement)],check=True)
 hashes=[hashlib.sha256(x.read_bytes()).hexdigest() for x in [ref,replacement]]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True,reduced_motion='reduce');errors=[];external=[];wasm=[]
 page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
 def routes(r):
  u=urlparse(r.request.url)
  if r.request.url.startswith(('blob:','data:')):return r.continue_()
  if not r.request.url.startswith(BASE):external.append(r.request.url);return r.abort()
  if u.path=='/reference-template-blood-v0.0.30.wasm':wasm.append(r.request.method);return r.continue_()
  if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False}})
  if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
  if u.path.startswith('/api/video/') or u.path.startswith('/api/chat'):external.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden by fixture'})
  if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
  return r.continue_()
 page.route('**/*',routes);page.add_init_script("""window.__bloodCalls=0;const original=WebAssembly.instantiate;WebAssembly.instantiate=async function(module,imports){const result=await original.call(WebAssembly,module,imports);if(module instanceof WebAssembly.Module&&WebAssembly.Module.exports(module).some(x=>x.name==='infer_reference_cuts'))window.__bloodCalls++;return result}""")
 page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000);page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
 page.get_by_role('button',name='Manual edit',exact=True).click();page.get_by_role('button',name='New project',exact=True).click(timeout=60000);editor=page.get_by_role('region',name='Manual video editor')
 editor.get_by_label('Select local videos').set_input_files(str(replacement));timeline=editor.get_by_role('region',name='Sequence timeline');expect(timeline.get_by_role('button',name='Select clip 1 replacement.webm')).to_be_visible()
 template=editor.locator('details[aria-label="Reference template extractor"]');template.locator('summary').click()
 expect(template.get_by_label('Local reference video')).to_be_visible();template.get_by_label('Local reference video').set_input_files(str(ref))
 template.get_by_role('button',name='Extract with Blood').click()
 expect(template.get_by_text('3 shots · 3s target timeline',exact=False)).to_be_visible(timeout=45000)
 assert page.evaluate('window.__bloodCalls')==1 and wasm==['GET']
 for i in range(1,4):template.get_by_label(f'shot-{i:02d} replacement footage').select_option(label='replacement.webm (5s)')
 template.get_by_label('shot-01 duration seconds').fill('1.25');template.get_by_label('shot-01 duration seconds').press('Tab')
 with page.expect_download() as d:template.get_by_role('button',name='Download template JSON').click()
 out=root/'template.json';d.value.save_as(out);recipe=json.loads(out.read_text());assert recipe['engine']=='blood-0.0.30';assert recipe['shots'][0]['durationMs']==1250;assert 'reference.webm' not in out.read_text()
 template.get_by_role('button',name='Apply template to timeline').click();expect(timeline.get_by_role('button',name='Select clip 3 replacement.webm')).to_be_visible();expect(timeline.get_by_role('button',name='Select clip 1 replacement.webm')).to_be_visible()
 assert editor.get_by_role('region',name='Media bin').get_by_text('reference.webm',exact=True).count()==0
 inspector=editor.get_by_role('region',name='Clip inspector');timeline.get_by_role('button',name='Select clip 1 replacement.webm').click()
 expect(inspector.get_by_label('Trim end seconds')).to_have_value('1.25');inspector.get_by_label('Trim end seconds').fill('0.7');inspector.get_by_role('button',name='Apply trim').click();expect(inspector.get_by_label('Trim end seconds')).to_have_value('0.7')
 assert not errors and not external,(errors,external)
 assert [hashlib.sha256(x.read_bytes()).hexdigest() for x in [ref,replacement]]==hashes
 print(json.dumps({'actual_app_blood_wasm':True,'shots':len(recipe['shots']),'reference_cuts_ms':[s['referenceStartMs'] for s in recipe['shots']],'trim_after_apply':True,'source_unchanged':True,'no_external_requests':True}))
 browser.close()
