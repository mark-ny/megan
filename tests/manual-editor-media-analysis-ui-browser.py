"""Browser fixture for the actual reusable editor analysis UI (not a mock hook).
The full ManualEditor page wires these same components. All input stays local.
"""
import contextlib, hashlib, http.server, json, os, pathlib, subprocess, tempfile, threading
from playwright.sync_api import sync_playwright,expect

ROOT=pathlib.Path(__file__).resolve().parents[1]
def command(*args,**kw):subprocess.run(list(args),check=True,**kw)

@contextlib.contextmanager
def serve(directory):
 class Handler(http.server.SimpleHTTPRequestHandler):
  def __init__(self,*a,**kw):super().__init__(*a,directory=directory,**kw)
  def log_message(self,*_):pass
 server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
 thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
 try:yield f'http://127.0.0.1:{server.server_port}'
 finally:server.shutdown();server.server_close();thread.join()

with tempfile.TemporaryDirectory() as work:
 folder=pathlib.Path(work);source=folder/'fixture.mp4'
 command('ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc2=s=640x360:r=24:d=6','-f','lavfi','-i',
  r'aevalsrc=0.65*sin(2*PI*400*t)*(between(t\,1\,1.2)+between(t\,3\,3.2)+between(t\,4.8\,5.0)):s=48000:d=6',
  '-c:v','libx264','-preset','ultrafast','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-shortest',str(source))
 webm=folder/'fixture.webm';command('ffmpeg','-v','error','-y','-i',str(source),'-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-b:v','500k','-c:a','libopus',str(webm))
 fixture='''
import React,{useState,useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {inspectMedia,disposeMedia,type LocalAsset} from './src/lib/manual-editor/media';
import {useManualTimelineAnalysis,TimelineAnalysisControl,TimelineMediaStrip} from './src/app/video/TimelineMediaAnalysis';
let creations=0;
const original=URL.createObjectURL;URL.createObjectURL=function(blob){creations++;return original.call(this,blob)};
function Harness(){
 const [assets,setAssets]=useState<LocalAsset[]>([]),[playing,setPlaying]=useState(false),[blocked,setBlocked]=useState(false),[active,setActive]=useState(true),[scope,setScope]=useState<string|null>('fixture-a'),[trim,setTrim]=useState(0),[err,setErr]=useState('');
 const analysis=useManualTimelineAnalysis(assets,{scope,active,blocked,playing});
 return <main>
  <input type="file" aria-label="Source media" onChange={async e=>{try{
   const f=e.target.files?.[0];if(!f)return;const a=await inspectMedia(f,assets);setAssets(prev=>[...prev,a]);
  }catch(e){setErr(String(e))}}}/>
  <button onClick={()=>setPlaying(p=>!p)}>{playing?'Stop playback':'Start playback'}</button>
  <button onClick={()=>setBlocked(p=>!p)}>{blocked?'Finish export':'Start export'}</button>
  <button onClick={()=>setActive(p=>!p)}>{active?'Leave editor':'Return editor'}</button>
  <button onClick={()=>setTrim(v=>v===0?2500:0)}>Change trim</button>
  <button onClick={()=>setScope(v=>v==='fixture-a'?'fixture-b':'fixture-a')}>Switch account</button>
  <button onClick={()=>{assets.forEach(disposeMedia);setAssets([])}}>Remove assets</button>
  <TimelineAnalysisControl analysis={analysis} disabled={!active||playing||blocked}/>
  <div id="source-count">{assets.length}</div><div id="creations">{creations}</div><div id="error">{err}</div>
  {assets.map(a=><div key={a.meta.id} className="clip" style={{width:240,border:'1px solid black'}}>
   <TimelineMediaStrip entry={analysis.entries.get(a.meta.id)} inMs={trim} outMs={Math.min(a.meta.durationMs,trim+2000)} showTransients/>
  </div>)}
 </main>
}
createRoot(document.querySelector('#root')!).render(<Harness/>);
'''
 with open(folder/'index.html','w') as f:f.write('<!doctype html><meta charset=utf-8><div id=root></div><script src=app.js></script>')
 # Entry uses stdin resolved from repository root; alias paths from actual tsconfig.
 command(str(ROOT/'node_modules/.bin/esbuild'),'--bundle','--format=iife','--loader=tsx','--jsx=automatic','--sourcefile=media-analysis-fixture.tsx','--tsconfig='+str(ROOT/'tsconfig.json'),'--outfile='+str(folder/'app.js'),cwd=ROOT,input=fixture,text=True)
 with serve(work) as url,sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
  page=browser.new_page();page.set_default_timeout(20000);errors=[];outside=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def intercept(route):
   if not route.request.url.startswith(url) and not route.request.url.startswith(('blob:','data:')):
    outside.append(route.request.url);route.abort()
   else:route.continue_()
  page.route('**/*',intercept);page.goto(url)
  if not page.evaluate("""Boolean(document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E,mp4a.40.2"'))"""):source=webm
  original_hash=hashlib.sha256(source.read_bytes()).hexdigest()
  page.get_by_label('Source media').set_input_files(str(source))
  expect(page.locator('#source-count')).to_have_text('1')
  base=page.locator('#creations').inner_text()
  page.wait_for_timeout(450)
  assert page.locator('.clip img').count()==0 and page.locator('#creations').inner_text()==base
  page.get_by_role('button',name='Analyze media',exact=True).click()
  page.get_by_role('button',name='Start export').click()
  expect(page.get_by_text('Analysis paused during editing.')).to_be_visible()
  page.wait_for_timeout(400)
  assert page.locator('.clip img').count()==0
  page.get_by_role('button',name='Finish export').click()
  expect(page.get_by_text('1 analyzed locally.')).to_be_visible(timeout=30000)
  expect(page.get_by_role('button',name='Media analyzed')).to_be_disabled()
  expect(page.locator('.clip svg path')).to_be_visible()
  assert page.locator('.clip img').count()>=1
  before=page.locator('.clip img').first.get_attribute('src')
  page.get_by_role('button',name='Change trim').click()
  after=page.locator('.clip img').first.get_attribute('src')
  assert before!=after
  assert page.locator('.clip svg line').count()>=1
  # Preview playback pauses future work but retains reviewed media analysis.
  page.get_by_role('button',name='Start playback').click()
  assert page.locator('.clip svg path').count()==1
  page.get_by_role('button',name='Stop playback').click()
  page.get_by_role('button',name='Switch account').click()
  expect(page.get_by_text('Optional local thumbnails and audio peaks.')).to_be_visible()
  assert page.locator('.clip img').count()==0 and page.locator('.clip svg').count()==0
  page.get_by_role('button',name='Switch account').click();page.wait_for_timeout(300)
  assert page.locator('.clip img').count()==0
  page.get_by_role('button',name='Analyze media',exact=True).click()
  page.get_by_role('button',name='Pause analysis').click()
  expect(page.get_by_text('Analysis paused.',exact=True)).to_be_visible()
  page.get_by_role('button',name='Resume analysis').click()
  expect(page.get_by_text('1 analyzed locally.')).to_be_visible(timeout=30000)
  page.get_by_role('button',name='Remove assets').click()
  expect(page.locator('#source-count')).to_have_text('0')
  expect(page.get_by_role('button',name='Analyze media')).to_be_disabled()
  assert not outside and not errors,(outside,errors)
  assert hashlib.sha256(source.read_bytes()).hexdigest()==original_hash
  print(json.dumps({'input':source.suffix,'no_analysis_before_click':True,'paused_during_export':True,'actual_waveform':True,'trim_maps_to_source':True,'transient_ticks':True,'account_scope_clear':True,'pause_resume':True,'source_unchanged':True,'external_requests':outside}))
  browser.close()
