"""Standalone actual Chromium local MediaRecorder proof using synthetic file-picker media.
Usage: python browser-proof.py <checkout> <empty-proof-dir>
No external network requests, provider or worker.
"""
from pathlib import Path
import sys,subprocess,json,tempfile,threading,http.server,functools,hashlib,os
import numpy as np
from playwright.sync_api import sync_playwright
checkout=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]).resolve();out.mkdir(parents=True,exist_ok=True);assert not any(out.iterdir())
fixture=out/'fixture';fixture.mkdir()
# Transpile actual source modules for a tiny isolated static browser harness.
# TS syntax removal only; add .js suffixes to local relative imports.
js="""const ts=require('typescript'),fs=require('fs'),path=require('path');
const out=process.argv[1];for(const name of ['timeline','media','export']) {
 let source=fs.readFileSync(path.join('src/lib/manual-editor',name+'.ts'),'utf8');
 let result=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
 result=result.replace(/from\\s+(['"])(\\.\\/(?:timeline|media|export))\\1/g, "from '$2.js'");
 fs.writeFileSync(path.join(out,name+'.js'),result);
}
"""
subprocess.run(['node','-e',js,str(fixture)],cwd=checkout,check=True)
# Original test patterns and nonmusical steady diagnostic frequencies. No soundtrack.
def make_video(path,colors,frequency):
    filters=[]
    for color,duration in colors:filters.extend(['-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d={duration}'])
    total=sum(d for _,d in colors)
    inputs=''.join(f'[{i}:v]' for i in range(len(colors)))
    subprocess.run(['ffmpeg','-v','error','-y',*filters,'-f','lavfi','-i',f'sine=frequency={frequency}:sample_rate=48000:duration={total}',
        '-filter_complex',inputs+f'concat=n={len(colors)}:v=1:a=0[v]','-map','[v]','-map',f'{len(colors)}:a','-c:v','libvpx','-threads','2','-pix_fmt','yuv420p','-b:v','500k','-c:a','libopus',str(path)],check=True)
a=out/'a.webm';b=out/'b.webm'
make_video(a,[('green',0.5),('red',1.0),('blue',0.5)],500)
make_video(b,[('cyan',0.5),('yellow',1.0),('magenta',0.5)],900)
(fixture/'index.html').write_text('''<!doctype html><meta charset=utf-8><input type=file id=files multiple accept=video/*>
<button id=run>Export</button><button id=cancel>Cancel</button><a id=download hidden>Download</a><script type=module>
import {manualExportSupport,manualDimensions,exportManualVideo} from './export.js';
import {inspectMedia} from './media.js';
window.support=manualExportSupport;window.dimensions=manualDimensions;window.status='idle';
let ctrl=null;let assets=null;
document.querySelector('#files').onchange=async()=>{
 try{
  assets=new Map();
  for(const f of document.querySelector('#files').files){
   const local=await inspectMedia(f,[...assets.values()].map(x=>x.meta));
   assets.set(local.meta.id,local);
  }
  window.status='ready';
 }catch(e){window.status='error';window.error=String(e);console.error(e);}
};
document.querySelector('#run').onclick=async()=>{
 try{
  const [a,b]=[...assets.values()];const project={version:1,name:'Local proof',aspect:'16:9',clips:[
    ...(window.splitProof?[{id:'one-a',assetId:a.meta.id,inMs:500,outMs:1000,speed:1,volume:1},{id:'one-b',assetId:a.meta.id,inMs:1000,outMs:1500,speed:1,volume:1}]:
      [{id:'one',assetId:a.meta.id,inMs:500,outMs:1500,speed:1,volume:1}]),
    {id:'two',assetId:b.meta.id,inMs:500,outMs:1500,speed:1.5,volume:0}],
    captions:[{id:'caption',text:'LOCAL TEST',startMs:220,endMs:780}]};
  ctrl=new AbortController();window.status='running';window.progress=[];window.error=null;
  const result=await exportManualVideo(project,assets,{height:window.heightChoice||360,signal:ctrl.signal,onProgress:x=>window.progress.push(x)});
  window.result={mime:result.mime,extension:result.extension,width:result.width,height:result.height,durationMs:result.durationMs,bytes:result.blob.size};
  const link=document.querySelector('#download');
  if(link.href.startsWith('blob:'))URL.revokeObjectURL(link.href);
  link.href=URL.createObjectURL(result.blob);link.download='local-proof.'+result.extension;link.hidden=false;
  window.status='complete';
 }catch(e){window.status=e?.name==='AbortError'?'cancelled':'error';window.error=String(e);console.error(e);}
};
document.querySelector('#cancel').onclick=()=>ctrl?.abort();
</script>''')
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(fixture)))
thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
evidence={'source_hashes':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (a,b)}}
base=f'http://127.0.0.1:{server.server_port}'
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
  page=browser.new_page(accept_downloads=True)
  external=[]
  def route(r):
   if r.request.url.startswith(base+'/') or r.request.url.startswith('blob:'):r.continue_()
   else:external.append(r.request.url);r.abort()
  page.route('**/*',route)
  page.on('console',lambda m:print('browser',m.type,m.text,flush=True) if m.type=='error' else None)
  page.goto(base+'/index.html');page.wait_for_function("window.support!==undefined")
  support=page.evaluate('window.support()');print('support',support,flush=True);assert support['supported']
  print('dimensions',page.evaluate("window.dimensions('9:16',720)"),flush=True)
  page.locator('#files').set_input_files([str(a),str(b)])
  page.wait_for_function("window.status==='ready'||window.status==='error'",timeout=20000)
  assert page.evaluate('window.status')=='ready',page.evaluate('window.error')
  # Cancel a real mid-export, then re-run successfully.
  page.click('#run');page.wait_for_function("window.status==='running'")
  page.wait_for_timeout(350);page.click('#cancel')
  page.wait_for_function("['cancelled','error','complete'].includes(window.status)",timeout=15000)
  assert page.evaluate('window.status')=='cancelled',page.evaluate('window.error')
  resultfiles=[]
  for variant,height,split in [('normal',360,False),('split',360,True)]:
   page.evaluate('([h,split])=>{window.heightChoice=h;window.splitProof=split}',[height,split]);page.click('#run')
   page.wait_for_function("['complete','error','cancelled'].includes(window.status)",timeout=30000)
   assert page.evaluate('window.status')=='complete',page.evaluate('window.error')
   result=page.evaluate('window.result');print('recorded',result,flush=True)
   progress=page.evaluate('window.progress');assert len(progress)>5 and progress[-1]==1
   assert all(x>=0 and x<=1 for x in progress)
   assert result['height']==height and result['width']==height*16/9
   assert abs(result['durationMs']-1666.67)<=220,result
   assert result['extension'] in ('webm','mp4')
   assert result['mime'].startswith('video/'+result['extension'])
   with page.expect_download() as download:page.click('#download')
   path=out/f"result-{variant}-{height}.{result['extension']}";download.value.save_as(path)
   assert path.stat().st_size==result['bytes']
   resultfiles.append((height,path,result))
  page.evaluate("window.heightChoice=720;window.splitProof=false")
  page.click('#run');page.wait_for_function("['complete','error','cancelled'].includes(window.status)",timeout=30000)
  capability720={'status':page.evaluate('window.status'),'reason':page.evaluate('window.error')}
  print('720 attempt',capability720,flush=True)
  # Higher quality is either explicitly unavailable or guarded, never relabelled as 360.
  if capability720['status']=='complete':
   result=page.evaluate('window.result')
   assert result['height']==720 and result['width']==1280
   with page.expect_download() as download:page.click('#download')
   path=out/f"result-experimental-720.{result['extension']}";download.value.save_as(path)
   resultfiles.append((720,path,result))
  else:assert capability720['status']=='error' and capability720['reason'],capability720
  assert external==[],external
  browser.close()
 evidence['cancelled']=True;evidence['zero_external_requests']=True;evidence['support']=support;evidence['720_attempt']=capability720
 def probe(path):return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(path)]))
 checks=[]
 for height,path,result in resultfiles:
  meta=probe(path);video=next(s for s in meta['streams'] if s['codec_type']=='video');audio=next(s for s in meta['streams'] if s['codec_type']=='audio')
  assert int(video['height'])==height and int(video['width'])==height*16/9
  # Downscale after decode, preserving enough caption pixels and actual frame order.
  framebuf=subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',str(path),'-map','0:v:0','-vsync','0','-vf','scale=320:180','-pix_fmt','rgb24','-f','rawvideo','-'])
  assert len(framebuf)%(320*180*3)==0
  frames=np.frombuffer(framebuf,dtype=np.uint8).reshape((-1,180,320,3))
  pts=np.array([float(x) for x in subprocess.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','frame=best_effort_timestamp_time','-of','csv=p=0',str(path)],text=True).splitlines() if x.strip()])
  assert len(pts)==len(frames) and np.all(np.diff(pts)>0),pts
  assert 1.50<pts[-1]-pts[0]<1.90,pts
  assert np.diff(pts).max()<.26,pts
  print('frames',len(frames),video.get('r_frame_rate'),video.get('avg_frame_rate'),flush=True)
  assert 27<=len(frames)<=52,len(frames)
  center=frames[:,50:80,120:200,:].mean(axis=(1,2))
  red=(center[:,0]>130)&(center[:,1]<70)&(center[:,2]<70)
  yellow=(center[:,0]>130)&(center[:,1]>130)&(center[:,2]<70)
  # Color-coded trim: all substantial footage red then yellow, never other pre/post-trim colors.
  print('red/yellow',red.sum(),yellow.sum(),len(frames),flush=True)
  assert red.sum()>=17 and yellow.sum()>=9
  assert red.sum()+yellow.sum()>=len(frames)-3
  assert np.flatnonzero(red).max()<np.flatnonzero(yellow).min()
  # Caption white pixels are above yellow/red color, restricted to lower safe area.
  white=(frames[:,100:170,15:305,:]>200).all(axis=-1).sum(axis=(1,2))
  assert (white>15).sum()>=5,white.tolist()
  assert white[np.flatnonzero(yellow)].max()<10
  caption_pts=pts[white>15]-pts[0]
  assert .10<caption_pts[0]<.38 and .55<caption_pts[-1]<.95,caption_pts
  assert .82<pts[np.flatnonzero(yellow)[0]]-pts[0]<1.25,pts
  pcm=subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',str(path),'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-'])
  values=np.frombuffer(pcm,dtype='<i2').astype(np.float64)
  seconds=len(values)/48000
  loud=float(np.sqrt(np.mean(values[int(.25*48000):int(.65*48000)]**2)))
  mute=float(np.sqrt(np.mean(values[int(1.22*48000):int(1.52*48000)]**2)))
  print('PCM seconds and RMS',seconds,loud,mute,flush=True)
  assert 1.4<seconds<2.15
  assert loud>200 and mute<max(35,loud*.10)
  checks.append({'file':path.name,'height':height,'width':int(video['width']),'format':result['extension'],'video_codec':video['codec_name'],'audio_codec':audio['codec_name'],'frames':len(frames),'observed_video_span_seconds':float(pts[-1]-pts[0]),'max_interframe_gap_seconds':float(np.diff(pts).max()),'caption_start_seconds':float(caption_pts[0]),'caption_last_seconds':float(caption_pts[-1]),'observed_duration_ms':result['durationMs'],'red_frames':int(red.sum()),'yellow_frames':int(yellow.sum()),'caption_white_frames':int((white>15).sum()),'audio_seconds':seconds,'loud_rms':loud,'muted_rms':mute,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
 evidence['outputs']=checks
 assert evidence['source_hashes']=={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (a,b)}
 (out/'evidence.json').write_text(json.dumps(evidence,indent=2)+'\n')
 print('PASS actual bounded local recording, split, trims, order, caption, mute, cancellation, source unchanged, no external network',flush=True)
finally:
 server.shutdown();server.server_close()
