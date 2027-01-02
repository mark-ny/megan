"""Manual workstation and previous-export native regression, generated local media only."""
import hashlib,json,os,pathlib,subprocess,tempfile
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4198')
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 root=pathlib.Path(tmp); sources=[root/'red.webm',root/'blue.webm']
 for source,color,frequency in zip(sources,['red','blue'],[440,880]):
  subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d=1.5','-f','lavfi','-i',f'sine=frequency={frequency}:sample_rate=48000:duration=1.5','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-b:v','400k','-c:a','libopus','-shortest',str(source)],check=True)
 source_hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in sources]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox']);errors=[];unexpected=[]
 def setup(width):
  context=browser.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce');page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def routes(r):
   u=urlparse(r.request.url)
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path.startswith('/api/video/') or u.path.startswith('/api/chat'):unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden by fixture'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  page.route('**/*',routes);page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
  page.get_by_role('button',name='Manual edit',exact=True).click();editor=page.get_by_role('region',name='Manual video editor');expect(editor).to_be_visible()
  return context,page,editor
 context,page,editor=setup(1440)
 timeline=editor.get_by_role('region',name='Sequence timeline');preview=editor.get_by_role('region',name='Preview monitor');export=editor.get_by_role('region',name='Local export')
 editor.get_by_label('Select local videos').set_input_files([str(f) for f in sources]);first=timeline.get_by_role('button',name='Select clip 1 red.webm');second=timeline.get_by_role('button',name='Select clip 2 blue.webm');expect(first).to_be_visible(timeout=30000);expect(second).to_be_visible()
 b=second.bounding_box();assert b and b['width']>8
 first.drag_to(second,target_position={'x':b['width']-4,'y':b['height']/2});expect(timeline.get_by_role('button',name='Select clip 1 blue.webm')).to_be_visible(timeout=5000)
 zoom=timeline.get_by_label('Timeline zoom');zoom.select_option('400');expect(zoom).to_have_value('400');zoom.select_option('0');expect(zoom).to_have_value('0')
 ruler=timeline.locator('[title="Drag ruler to scrub"]');b=ruler.bounding_box();assert b;page.mouse.click(b['x']+b['width']*.25,b['y']+b['height']*.5)
 value=int(preview.get_by_label('Timeline playhead').input_value());assert 650<=value<=850,value
 editor.focus();page.keyboard.press('s');expect(timeline.get_by_role('button',name='Select clip 3 red.webm')).to_be_visible();editor.focus();page.keyboard.press('Control+z');expect(timeline.get_by_role('button',name='Select clip 2 red.webm')).to_be_visible()
 # Local project library and recovery. Keep generated fixture sources and explicit saved slot.
 library=editor.locator('details').filter(has=page.get_by_text('Device project library',exact=False)).first
 library.locator('summary').click()
 expect(library.get_by_text('Draft autosaved on this device.')).to_be_visible(timeout=20000)
 library.get_by_role('button',name='Save new project').click()
 expect(library.get_by_text('Project saved in device library.')).to_be_visible(timeout=15000)
 expect(library.get_by_role('button',name='Open',exact=True)).to_be_visible()
 library.locator('summary').click()
 go=export.get_by_role('button',name='Export local video');link=export.get_by_role('link',name='Download WebM').or_(export.get_by_role('link',name='Download MP4'))
 go.click();expect(link).to_be_visible(timeout=45000);old=link.get_attribute('href');assert old and old.startswith('blob:');expect(export.get_by_text('Current export',exact=True)).to_be_visible()
 with page.expect_download() as d:link.click()
 previous=root/'first-export';d.value.save_as(previous);assert previous.stat().st_size>0
 previous_hash=hashlib.sha256(previous.read_bytes()).hexdigest()
 preview.get_by_label('Canvas aspect').select_option('1:1');expect(export.get_by_text('Previous export',exact=True)).to_be_visible();expect(link).to_have_attribute('href',old)
 go.click();cancel=export.get_by_role('button',name='Cancel export');expect(cancel).to_be_visible();cancel.click();expect(editor.get_by_role('status')).to_contain_text('Export cancelled',timeout=15000);expect(link).to_have_attribute('href',old)
 page.evaluate("()=>{window.nativeStart=MediaRecorder.prototype.start;MediaRecorder.prototype.start=function(){throw Error('fixture recorder failure')}}")
 go.click();expect(editor.get_by_role('status')).to_contain_text('Export failed',timeout=30000);expect(link).to_have_attribute('href',old)
 with page.expect_download() as d:link.click()
 retry=root/'previous-again';d.value.save_as(retry);assert hashlib.sha256(retry.read_bytes()).hexdigest()==previous_hash
 page.evaluate('()=>{MediaRecorder.prototype.start=window.nativeStart}')
 go.click();expect(export.get_by_text('Current export',exact=True)).to_be_visible(timeout=45000);new=link.get_attribute('href');assert new and new!=old
 assert not page.evaluate('async url=>{try{await fetch(url);return true}catch{return false}}',old)
 with page.expect_download() as d:link.click()
 final=root/'replacement-export';d.value.save_as(final)
 info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(final)]));v=next(s for s in info['streams'] if s['codec_type']=='video');a=next(s for s in info['streams'] if s['codec_type']=='audio');assert (v['width'],v['height'])==(360,360)
 subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(final),'-f','null','-'],check=True)
 export.get_by_role('button',name='Discard export').click();expect(link).to_have_count(0);assert not page.evaluate('async url=>{try{await fetch(url);return true}catch{return false}}',new)
 assert [hashlib.sha256(f.read_bytes()).hexdigest() for f in sources]==source_hashes
 assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
 context.close()
 context,page,editor=setup(390);preview=editor.get_by_role('region',name='Preview monitor');timeline=editor.get_by_role('region',name='Sequence timeline');media=editor.get_by_role('region',name='Media bin')
 assert preview.bounding_box()['y'] < timeline.bounding_box()['y'] < media.bounding_box()['y'];assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
 context.close();browser.close();assert not errors and not unexpected,(errors,unexpected)
 print(json.dumps({'drag_reorder':True,'ruler_scrub_and_shortcut_undo':True,'device_library':True,'previous_export_retained_after_edit_cancel_failure':True,'replacement_and_discard_revoke_blob':True,'codec':v['codec_name'],'audio':a['codec_name'],'container':info['format']['format_name'],'no_remote_calls':True,'source_bytes_unchanged':True}))
