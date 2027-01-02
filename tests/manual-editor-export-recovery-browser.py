"""Real 10s 720p source / square 360p timeline, reduced presentation callback regression.
Run against the local production server. No uploaded source, providers or worker.
"""
import os,json,subprocess,tempfile,pathlib,hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4198')
MODEL={'id':'google/veo-3.1-lite','name':'Fixture model','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 source=pathlib.Path(tmp)/'original-test.mp4'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc2=s=1280x720:r=24:d=10.026','-f','lavfi','-i','sine=frequency=540:sample_rate=48000:duration=10.026','-c:v','libx264','-preset','ultrafast','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-shortest',str(source)],check=True)
 source_hash=hashlib.sha256(source.read_bytes()).hexdigest()
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':1440,'height':900},accept_downloads=True)
 page=context.new_page()
 # Emulate compositor callback loss only for hidden verification video.
 # Native recording, decoded video and real end event remain untouched.
 page.add_init_script("""window.sparseCallbacks=0;
 const original=HTMLVideoElement.prototype.requestVideoFrameCallback;
 HTMLVideoElement.prototype.requestVideoFrameCallback=function(cb){
  if(this.getAttribute('aria-hidden')!=='true'||this.style.width!=='1px')return original.call(this,cb);
  const el=this;let n=0;
  function sample(now,m){if(!el.isConnected)return;if(++n===5||el.ended){window.sparseCallbacks++;cb(now,m)}else original.call(el,sample)}
  return original.call(el,sample);
 };""")
 errors=[];unexpected=[];provider=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 def routes(r):
  u=urlparse(r.request.url)
  if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
  if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False}})
  if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
  if u.path.startswith('/api/video/') or u.path.startswith('/api/chat'):
   provider.append(r.request.url);return r.fulfill(status=403,json={'error':'Fixture blocks remote work'})
  if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
  return r.continue_()
 page.route('**/*',routes)
 page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
 page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
 page.get_by_role('button',name='Manual edit',exact=True).click();page.get_by_role('button',name='New project',exact=True).click(timeout=60000)
 editor=page.get_by_role('region',name='Manual video editor');expect(editor).to_be_visible()
 # This cloud Chromium may not advertise AVC decoding. In that case use an
 # equivalent 720p VP8/Opus input; never claim the MP4 path was tested.
 avc=page.evaluate("!!document.createElement('video').canPlayType('video/mp4; codecs=avc1.42E01E,mp4a.40.2')")
 if not avc:
  alternative=source.with_suffix('.webm')
  subprocess.run(['ffmpeg','-v','error','-y','-i',str(source),'-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-b:v','1400k','-c:a','libopus',str(alternative)],check=True)
  source=alternative;source_hash=hashlib.sha256(source.read_bytes()).hexdigest()
 editor.get_by_label('Select local videos').set_input_files(str(source))
 timeline=editor.get_by_role('region',name='Sequence timeline');expect(timeline.get_by_role('button',name='Select clip 1 '+source.name)).to_be_visible(timeout=30000)
 editor.get_by_role('region',name='Preview monitor').get_by_label('Canvas aspect').select_option('1:1')
 captions=editor.get_by_role('region',name='Caption editor')
 captions.get_by_label('Caption text').fill('Visit maks websites')
 captions.get_by_label('Caption start seconds').fill('1')
 captions.get_by_label('Caption end seconds').fill('8')
 captions.get_by_role('button',name='Add caption',exact=True).click()
 export=editor.get_by_role('region',name='Local export')
 export.get_by_label('Export quality').select_option('360')
 export.get_by_role('button',name='Export local video').click()
 link=export.get_by_role('link',name='Download WebM').or_(export.get_by_role('link',name='Download MP4'))
 expect(link).to_be_visible(timeout=65000)
 expect(export.get_by_text('The file played to the end, but this device could not confirm smooth playback.',exact=False)).to_be_visible()
 expect(editor.get_by_role('status')).to_contain_text('Review playback before sharing')
 assert page.evaluate('window.sparseCallbacks')>0
 with page.expect_download() as result:link.click()
 out=pathlib.Path(tmp)/result.value.suggested_filename;result.value.save_as(out)
 probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(out)]))
 vs=next(s for s in probe['streams'] if s['codec_type']=='video');au=next(s for s in probe['streams'] if s['codec_type']=='audio')
 assert (vs['width'],vs['height'])==(360,360)
 subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(out),'-f','null','-'],check=True)
 video_pts=[float(x) for x in subprocess.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','frame=best_effort_timestamp_time','-of','csv=p=0',str(out)],text=True).splitlines() if x.strip()]
 assert len(video_pts)>130 and video_pts[-1]>=9.7,video_pts[-1]
 assert hashlib.sha256(source.read_bytes()).hexdigest()==source_hash
 assert not errors and not provider and not unexpected,(errors,provider,unexpected)
 print(json.dumps({'source':source.suffix,'square':(vs['width'],vs['height']),'actual_decoded_frames':len(video_pts),'last_frame_s':video_pts[-1],'sampled_callbacks':page.evaluate('window.sparseCallbacks'),'audio_codec':au['codec_name'],'download_bytes':out.stat().st_size,'warning_visible':True,'source_unchanged':True,'no_remote_calls':True}))
 browser.close()
