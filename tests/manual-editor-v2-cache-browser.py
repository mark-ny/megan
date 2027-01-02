"""Lightweight genuine native V2 decoder/seek/canvas proof, no recorder/provider."""
import os,pathlib,subprocess,tempfile,json
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 d=pathlib.Path(td);bundle=d/'fixture.js';source=d/'moving.webm'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=lime:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=1','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(source)],check=True)
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'tests/manual-editor-v2-native-fixture.ts'),'--bundle','--platform=browser','--format=iife',f'--outfile={bundle}'],check=True,cwd=ROOT)
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=browser.new_page(viewport={'width':390,'height':700});unexpected=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route(r):
  if r.request.url=='http://127.0.0.1:41337/':r.fulfill(body='<!doctype html><body><input type=file><canvas width=320 height=180></canvas><output></output></body>',content_type='text/html')
  elif r.request.url.startswith('blob:'):r.continue_()
  else:unexpected.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto('http://127.0.0.1:41337/');page.add_script_tag(path=str(bundle));page.locator('input').set_input_files(str(source))
 page.wait_for_function("document.querySelector('output').value.length>0",timeout=50000)
 proof=json.loads(page.locator('output').evaluate('e=>e.value'))
 colors=[c['center'] for c in proof['colors']];assert colors[0][0]>180 and colors[1][1]>180 and colors[1][0]<80 and colors[2][2]>180 and colors[2][0]<80 and colors[3][0]>180,proof
 assert all(c['edge'][0]>180 and c['edge'][1]<80 for c in proof['colors'])
 assert proof['count']==36 and not errors and not unexpected,(proof,errors,unexpected)
 print(json.dumps(proof));browser.close()
