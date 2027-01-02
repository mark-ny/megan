"""Real Chromium fixture: local synthetic video -> compiled Blood WebAssembly -> template -> editable timeline."""
import contextlib, hashlib, http.server, json, os, pathlib, shutil, subprocess, tempfile, threading
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
def command(*args,**kw):subprocess.run(list(args),check=True,**kw)
@contextlib.contextmanager
def serve(directory):
 class Handler(http.server.SimpleHTTPRequestHandler):
  def __init__(self,*a,**kw):super().__init__(*a,directory=directory,**kw)
  def log_message(self,*_):pass
 server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
 try:yield f'http://127.0.0.1:{server.server_port}'
 finally:server.shutdown();server.server_close();thread.join()

with tempfile.TemporaryDirectory() as work:
 folder=pathlib.Path(work);ref=folder/'reference.webm';replacement=folder/'replacement.webm'
 command('ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=green:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=1','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]','-map','[v]','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(ref))
 command('ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc2=s=320x180:r=24:d=5','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(replacement))
 hashes=[hashlib.sha256(x.read_bytes()).hexdigest() for x in [ref,replacement]]
 wasm=ROOT/'public/reference-template-blood-v0.0.30.wasm';assert hashlib.sha256(wasm.read_bytes()).hexdigest()=='da8f6da18cf7cae6034f7c8ba0d57090cc68f0699b18222148da19bcb39025a4'
 shutil.copyfile(wasm,folder/wasm.name)
 transition=ROOT/'public/transition-blood-v0.0.30.wasm';shutil.copyfile(transition,folder/transition.name)
 fixture='''
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import ReferenceTemplateExtractor from './src/app/video/ReferenceTemplateExtractor';
import {inspectMedia,type LocalAsset} from './src/lib/manual-editor/media';
import {trimClip,projectDuration,type Project} from './src/lib/manual-editor/timeline';
const originalInstantiate=WebAssembly.instantiate;let wasmExecutions=0;
WebAssembly.instantiate=async function(module,imports){const out=await originalInstantiate.call(WebAssembly,module,imports);if(module instanceof WebAssembly.Module&&WebAssembly.Module.exports(module).some(x=>x.name==='infer_reference_cuts')){wasmExecutions++;document.querySelector('#wasm')!.textContent=String(wasmExecutions)}return out};
function Harness(){
 const [assets,setAssets]=useState<LocalAsset[]>([]),[project,setProject]=useState<Project|null>(null),[busy,setBusy]=useState(false);
 return <main>
 <p id="wasm">0</p><p id="source-count">{assets.length}</p><p id="busy">{String(busy)}</p>
 <input aria-label="User replacement" type="file" disabled={busy} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;const a=await inspectMedia(f,assets);setAssets([...assets,a]);}}/>
 <ReferenceTemplateExtractor assets={assets} active={true} disabled={false} onApply={setProject} onBusyChange={setBusy}/>
 <pre id="project">{project?JSON.stringify(project):''}</pre><p id="duration">{project?projectDuration(project):''}</p>
 <button disabled={!project} onClick={()=>project&&setProject(trimClip(project,project.clips[0].id,0,500,assets.map(a=>a.meta)))}>Trim first shot</button>
 </main>
}
createRoot(document.querySelector('#root')!).render(<Harness/>);'''
 (folder/'index.html').write_text('<!doctype html><meta charset=utf-8><link rel=stylesheet href=app.css><div id=root></div><script src=app.js></script>')
 command(str(ROOT/'node_modules/.bin/esbuild'),'--bundle','--format=iife','--loader=tsx','--jsx=automatic','--loader:.module.css=local-css','--sourcefile=reference-fixture.tsx','--tsconfig='+str(ROOT/'tsconfig.json'),'--outfile='+str(folder/'app.js'),cwd=ROOT,input=fixture,text=True)
 with serve(work) as url,sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox']);page=browser.new_page(accept_downloads=True);page.set_default_timeout(30000)
  outside=[];requests=[];errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   target=r.request.url
   if target.startswith(('blob:','data:')):return r.continue_()
   if not target.startswith(url+'/'):outside.append(target);return r.abort()
   requests.append((r.request.method,target.removeprefix(url)));return r.continue_()
  page.route('**/*',route);page.on('dialog',lambda d:d.accept());page.goto(url)
  page.locator('summary').click()
  expect(page.locator('#wasm')).to_have_text('0')
  page.get_by_label('User replacement').set_input_files(str(replacement));expect(page.locator('#source-count')).to_have_text('1')
  page.get_by_label('Local reference video').set_input_files(str(ref))
  page.get_by_role('button',name='Extract with Blood').click()
  expect(page.get_by_text('3 shots · 3s target timeline',exact=False)).to_be_visible(timeout=45000)
  expect(page.locator('#wasm')).to_have_text('1');expect(page.locator('#busy')).to_have_text('false')
  page.get_by_label('shot-01 duration seconds').fill('1.25');page.get_by_label('shot-01 duration seconds').press('Tab')
  for idx in range(1,4):
   page.get_by_label(f'shot-{idx:02d} replacement footage').select_option(label='replacement.webm (5s)')
  with page.expect_download() as download:page.get_by_role('button',name='Download template JSON').click()
  path=folder/'portable.json';download.value.save_as(path);recipe=json.loads(path.read_text())
  assert recipe['engine']=='blood-0.0.30' and len(recipe['shots'])==3
  starts=[x['referenceStartMs'] for x in recipe['shots']]
  assert 850<=starts[1]<=1150 and 1850<=starts[2]<=2150,starts
  assert recipe['shots'][0]['durationMs']==1250
  assert 'reference.webm' not in path.read_text() and 'replacement.webm' not in path.read_text()
  page.get_by_role('button',name='Apply template to timeline').click();expect(page.locator('#project')).not_to_have_text('')
  project=json.loads(page.locator('#project').inner_text());assert len(project['clips'])==3 and len({c['assetId'] for c in project['clips']})==1 and all(c['volume']==0 for c in project['clips'])
  assert project['clips'][0]['outMs']==1250
  original=float(page.locator('#duration').inner_text())
  page.get_by_role('button',name='Trim first shot').click();expect(page.locator('#duration')).to_have_text(str(int(original-750)))
  # Import reusable template; no old replacement selection retained.
  page.get_by_label('Import reference template JSON').set_input_files(str(path));expect(page.get_by_role('button',name='Apply template to timeline')).to_be_disabled()
  expect(page.get_by_label('shot-01 duration seconds')).to_have_value('1.25')
  invalid=folder/'bad.json';invalid.write_text(json.dumps(dict(recipe,url='https://example.invalid/')));page.get_by_label('Import reference template JSON').set_input_files(str(invalid));expect(page.get_by_text('Unexpected or missing template fields.',exact=True)).to_be_visible()
  # Any retry cancellation keeps validated previous recipe.
  page.get_by_label('Local reference video').set_input_files(str(ref));page.get_by_role('button',name='Extract with Blood').click();page.get_by_role('button',name='Cancel extraction').click()
  expect(page.get_by_text('Analysis cancelled. Your previous template is unchanged.',exact=True)).to_be_visible()
  expect(page.get_by_label('shot-01 duration seconds')).to_have_value('1.25')
  assert not errors and not outside,(errors,outside)
  assert all(m=='GET' and pth in ('/','/app.js','/app.css','/'+wasm.name,'/'+transition.name) for m,pth in requests),requests
  assert [hashlib.sha256(x.read_bytes()).hexdigest() for x in [ref,replacement]]==hashes
  print(json.dumps({'blood_wasm':True,'reference_cut_estimates_ms':starts,'editable_replacement_shots':3,'template_json_roundtrip':True,'edit_after_apply':True,'cancel_preserves_template':True,'original_files_unchanged':True,'external_requests':outside,'same_origin_only':requests}))
  browser.close()
