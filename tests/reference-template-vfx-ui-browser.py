"""Real Next /video through Blood inference, local mixed replacements and VFX export.
Synthetic photos and footage only; no remote generation, assets, API keys, or uploads.
"""
import os, tempfile, pathlib, json, subprocess, hashlib,re
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4244')
WIDTHS=[int(x) for x in os.getenv('MEGAN_VFX_WIDTHS','1440,390').split(',')]
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
def ff(*args):subprocess.run(['ffmpeg','-v','error','-y',*map(str,args)],check=True)
def color(path,c,d):
 ff('-f','lavfi','-i',f'color=c={c}:s=320x180:r=24:d={d}','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',path)
def decoded_colors(path,times):
 # Real-time capture may encode a sparse identical-frame tail. Decode every
 # actual video frame and sample the last displayed frame at each output time,
 # rather than seeking forward to a nonexistent new still frame.
 frames=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',str(path)]))['frames']
 stamps=[float(x['best_effort_timestamp_time']) for x in frames if 'best_effort_timestamp_time' in x]
 data=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-map','0:v:0','-vf','crop=2:2:(iw-2)/2:(ih-2)/2','-pix_fmt','rgb24','-fps_mode','passthrough','-threads','1','-f','rawvideo','-'])
 assert len(stamps)==len(data)//12 and stamps,(len(stamps),len(data))
 colors=[]
 for t in times:
  i=max((j for j,stamp in enumerate(stamps) if stamp<=t),default=0)
  raw=data[12*i:12*(i+1)];colors.append([round(sum(raw[k::3])/4) for k in range(3)])
 packets=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_packets','-show_entries','packet=pts_time,duration_time','-of','json',str(path)]))['packets']
 packet_end=max(float(p['pts_time'])+float(p.get('duration_time','0')) for p in packets if p.get('pts_time') not in (None,'N/A') and p.get('duration_time','0')!='N/A')
 return colors,{'lastDecodedVideoFrame':stamps[-1],'packetEnd':packet_end,'decodedFrames':len(stamps)}
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);prior=root/'original.webm';ref=root/'reference.webm';blue=root/'blue.webm';green=root/'green.png';yellow=root/'yellow.png'
 color(prior,'purple',2);color(blue,'blue',2)
 ff('-f','lavfi','-i','color=c=red:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=green:s=320x180:r=24:d=1','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=1','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]','-map','[v]','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',ref)
 Image.new('RGB',(160,90),(0,255,0)).save(green);Image.new('RGB',(90,160),(255,255,0)).save(yellow)
 files=[prior,ref,green,blue,yellow];hashes=[hashlib.sha256(x.read_bytes()).hexdigest() for x in files]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in WIDTHS:
  ctx=browser.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce');unexpected=[];errors=[];wasm=[]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   if u.path.endswith('.wasm'):wasm.append(u.path)
   return r.continue_()
  ctx.route('**/*',routes);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000);page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click();g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  def editor():return page.get_by_role('region',name='Manual video editor')
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'project-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def seek(e,t):
   e.get_by_label('Timeline playhead').evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",round(t))
   expect(e.get_by_label('Timeline playhead')).to_have_value(str(round(t)))
  def pixel(which):
   try:page.wait_for_function("""which=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data;return which==='green'?v[1]>180&&v[0]<80:which==='blue'?v[2]>180&&v[0]<80:which==='white'?v[0]>170&&v[1]>170&&v[2]>180:which==='yellow'?v[0]>190&&v[1]>190&&v[2]<80:false}""",arg=which,timeout=20000)
   except Exception:
    print(json.dumps({'expected':which,'diagnostic':page.evaluate("""()=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=document.querySelector('video');return {rgb:[...c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data],videos:[...document.querySelectorAll('video')].map(v=>({src:v.currentSrc,time:v.currentTime,duration:v.duration,ready:v.readyState,seeking:v.seeking,size:[v.videoWidth,v.videoHeight],error:v.error?.message})),playhead:document.querySelector('[aria-label="Timeline playhead"]')?.value,monitor:document.querySelector('[aria-label="Preview monitor"]')?.innerText}}""")}),flush=True);raise
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor()
  e.get_by_label('Project',exact=True).fill('Original prior project');e.get_by_label('Project',exact=True).press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(prior));tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 original.webm')).to_be_visible(timeout=30000)
  before=project_json(e);box=e.locator('details[aria-label="Reference template extractor"]');box.locator('summary').first.click()
  box.get_by_label('Local reference video').set_input_files(str(ref));box.get_by_role('button',name='Extract with Blood').click()
  expect(box.get_by_text('3 shots · 3s target timeline',exact=False)).to_be_visible(timeout=60000)
  assert any('blood' in x for x in wasm),wasm
  box.get_by_label('Import replacement photos or videos').set_input_files([str(green),str(blue),str(yellow)])
  expect(box.get_by_text('3/3 slots filled',exact=True)).to_be_visible(timeout=30000)
  vals=[box.get_by_label(f'shot-{i:02d} replacement footage').locator('option:checked').inner_text() for i in (1,2,3)]
  assert [v.split(' (')[0] for v in vals]==[green.name,blue.name,yellow.name],vals
  assert project_json(e)==before
  # Original preset is editable. Override middle transition to white fade and exact intensity.
  box.get_by_role('button',name='Dynamic zoom & flash').click()
  shot2=box.locator('details').nth(1);shot2.locator('summary').click()
  box.get_by_label('shot-02 transition in').select_option('fade-white');box.get_by_label('shot-02 transition length').fill('400');box.get_by_label('shot-02 effect intensity').fill('1')
  with page.expect_download() as recipe_dl:box.get_by_role('button',name='Download template JSON').click()
  path=root/f'template-{width}.json';recipe_dl.value.save_as(path);recipe=json.loads(path.read_text())
  assert recipe['shots'][1]['style']['transitionIn']=='fade-white' and recipe['shots'][1]['style']['intensity']==1
  assert not any(f.name in path.read_text() for f in files)
  box.get_by_role('button',name='Apply template to timeline').click()
  expect(tl.get_by_role('button',name='Select clip 2 blue.webm')).to_be_visible(timeout=60000)
  after=project_json(e);assert len(after['clips'])==3
  assert after['clips'][1]['templateStyle']['transitionIn']=='fade-white' and all(c['visual']['fit']=='cover' and c['volume']==0 for c in after['clips'])
  d1=recipe['shots'][0]['durationMs'];d2=recipe['shots'][1]['durationMs']
  seek(e,d1*.6);pixel('green');seek(e,d1+40);pixel('white');seek(e,d1+d2*.75);pixel('blue');seek(e,d1+d2+recipe['shots'][2]['durationMs']*.7);pixel('yellow')
  e.get_by_role('button',name='Undo',exact=True).click();expect(tl.get_by_role('button',name='Select clip 1 original.webm')).to_be_visible();assert project_json(e)==before
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)==after
  # Reapplying tweaks can reuse the already prepared local photos instead of exhausting the bin.
  derived=e.get_by_role('button',name=re.compile(r'^Append Still from '));expect(derived).to_have_count(2)
  box.get_by_role('button',name='Apply template to timeline').click();expect(box.get_by_role('button',name='Apply template to timeline')).to_be_enabled(timeout=60000)
  expect(derived).to_have_count(2)
  reapplied=project_json(e);assert [c['assetId'] for c in reapplied['clips']]==[c['assetId'] for c in after['clips']]
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==after
  # A portable template has no attachments; reopening asks for new bindings.
  box.get_by_label('Import reference template JSON').set_input_files(str(path));expect(box.get_by_role('button',name='Apply template to timeline')).to_be_disabled();assert project_json(e)==after
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click();g=enter()
  g.get_by_role('button',name='Open '+after['name'],exact=True).click();e=editor();assert project_json(e)==after
  seek(e,d1*.6);pixel('green')
  ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
  dl=ex.get_by_role('link',name='Download WebM').or_(ex.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=60000)
  out=root/f'export-{width}.webm'
  with page.expect_download() as d:dl.click()
  d.value.save_as(out)
  colors,encoded=decoded_colors(out,[d1*.65/1000,(d1+100)/1000,(d1+d2*.75)/1000,(d1+d2+recipe['shots'][2]['durationMs']*.7)/1000])
  print(json.dumps({'width':width,'encoded_frame_diagnostic':encoded,'samples':colors}),flush=True)
  assert encoded['packetEnd']>=2.75 and encoded['packetEnd']<=3.25 and encoded['lastDecodedVideoFrame']>=d1/1000+d2/1000+.2,encoded
  assert colors[0][1]>170 and colors[0][0]<80 and min(colors[1])>140 and colors[2][2]>170 and colors[2][0]<80 and min(colors[3][:2])>170 and colors[3][2]<80,colors
  assert not errors and not unexpected,(errors,unexpected)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert hashes==[hashlib.sha256(x.read_bytes()).hexdigest() for x in files]
  print(json.dumps({'width':width,'actual_blood':wasm,'ordered_replacements':vals,'shot_styles':recipe['shots'],'native_preview':True,'actual_export_rgb':colors,'prior_project_undo_redo_and_reopen':True,'no_external_or_changed_originals':True}),flush=True)
  ctx.close()
 browser.close()
