"""Native OfflineAudioContext sample-level gain automation proof, no remote."""
import os,pathlib,subprocess,tempfile,json
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 d=pathlib.Path(td);bundle=d/'fixture.js'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'tests/manual-editor-audio-volume-keys-native-fixture.ts'),'--bundle','--platform=browser','--format=iife',f'--outfile={bundle}'],check=True,cwd=ROOT)
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page();unexpected=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route(r):
  if r.request.url=='http://127.0.0.1:41342/':r.fulfill(body='<!doctype html><body><output></output></body>',content_type='text/html')
  else:unexpected.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto('http://127.0.0.1:41342/');page.add_script_tag(path=str(bundle))
 page.wait_for_function("document.querySelector('output').value.length>0",timeout=20000)
 proof=json.loads(page.locator('output').evaluate('e=>e.value'))
 assert proof['frames']==192000 and proof['sampleRate']==48000
 assert all(abs(p['actual']-p['expected'])<.0005 for p in proof['samples']),proof
 assert not errors and not unexpected,(errors,unexpected)
 print(json.dumps(proof));browser.close()
