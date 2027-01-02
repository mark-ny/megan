"""Desktop/mobile actual Megan editor workflow. Synthetic calibration tone only."""
import os,tempfile,json,hashlib,subprocess,math
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
import numpy as np
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4198')
DEST=Path(os.getenv('MEGAN_OFFLINE_UI_PROOF_DIR','native-ui-proof'));DEST.mkdir(parents=True,exist_ok=True)
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
with tempfile.TemporaryDirectory(prefix='megan-timing-ui-') as tmp,sync_playwright() as w:
 t=Path(tmp);source=t/'source.webm'
 cmd=['ffmpeg','-v','error','-y']
 for color in ['red','green','blue']:cmd+=['-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d=2']
 cmd+=['-f','lavfi','-i','sine=frequency=420:sample_rate=48000:duration=6','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]','-map','[v]','-map','3:a','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-c:a','libopus','-shortest',str(source)]
 subprocess.run(cmd,check=True);sha=hashlib.sha256(source.read_bytes()).hexdigest()
 browser=w.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);proof={};outside=[];errors=[]
 for width in [int(n) for n in os.getenv('MEGAN_QA_WIDTHS','1440,390').split(',')]:
  ctx=browser.new_context(viewport={'width':width,'height':940},accept_downloads=True,reduced_motion='reduce',is_mobile=width<500,has_touch=width<500,device_scale_factor=1)
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());blood=[]
  def route(r):
   p=urlparse(r.request.url).path
   if not r.request.url.startswith(BASE+'/'):outside.append(r.request.url);return r.abort()
   if p=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False}})
   if p=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if p.startswith('/api/video/') or p.startswith('/api/chat'):outside.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if p.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   if p=='/creative-blood-v0.0.30.wasm':blood.append(p)
   return r.continue_()
  ctx.route('**/*',route)
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click();g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  enter().get_by_role('button',name='New project',exact=True).click()
  editor=page.get_by_role('region',name='Manual video editor');name=editor.get_by_label('Project',exact=True);name.fill('Offline timing proof '+str(width));name.press('Enter')
  tl=editor.get_by_role('region',name='Sequence timeline');ins=editor.get_by_role('region',name='Clip inspector');ex=editor.get_by_role('region',name='Local export');library=editor.get_by_label('Device project library',exact=True)
  editor.get_by_label('Select local videos').set_input_files(str(source));expect(tl.get_by_role('button',name='Select clip 1 source.webm')).to_be_visible(timeout=30000)
  def seek(ms):
   el=editor.get_by_label('Timeline playhead');el.evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",ms);expect(el).to_have_value(str(ms))
  def open_controls():
   d=ins.get_by_text('Advanced timing',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
  def project_json():
   d=editor.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as dl:editor.get_by_role('button',name='Download project JSON').click()
   f=t/'project.json';dl.value.save_as(f);return json.loads(f.read_text())
  def capture(p,kind):
   expect(ex.get_by_text('Deterministic local timing export',exact=True)).to_be_visible();expect(ex.get_by_label('Export quality')).to_be_disabled()
   go=ex.get_by_role('button',name='Export local video')
   if kind=='ramp':
    confirmation=ex.get_by_label('Accept offline source audio pitch changes');expect(confirmation).not_to_be_checked();expect(go).to_be_disabled();confirmation.check()
   expect(go).to_be_enabled(timeout=20000);go.click();link=ex.get_by_role('link',name='Download WEBM',exact=False);expect(link).to_be_visible(timeout=200000)
   with page.expect_download() as dl:link.click()
   out=DEST/(kind+'-'+str(width)+'.webm');dl.value.save_as(out)
   info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-show_streams','-show_packets','-of','json',str(out)]));target=sum((c['outMs']-c['inMs'])/c['speed'] for c in p['clips'])/1000
   actual=float(info['format']['duration']);assert abs(actual-target)<.002
   vp=[float(v['pts_time']) for v in info['packets'] if v['stream_index']==0];assert len(vp)==math.ceil(target*24-1e-6);assert max(abs(v-i/24) for i,v in enumerate(vp))<.0011
   pcm=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-']),dtype='<i2').astype(float);assert abs(len(pcm)-round(target*48000))<=1
   rgb=[]
   for time,ch in ([(.5,0),(2.5,1),(3.5,1),(4.5,1),(5.5,2)] if kind=='freeze' else [(1,0),(4.8,1),(7.2,2)]):
    frame=subprocess.check_output(['ffmpeg','-v','error','-ss',str(time),'-i',str(out),'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-threads','1','-'])
    v=info['streams'][0];i=((v['height']//2)*v['width']+v['width']//2)*3;c=list(frame[i:i+3]);assert len(c)==3 and c[ch]>100 and max(c[j] for j in range(3) if j!=ch)<50,(kind,time,c);rgb.append(c)
   def tone(freq,a,b):
    i=np.arange(round(a*48000),round(b*48000));s=pcm[i];angle=2*np.pi*freq*i/48000;return float(2*np.hypot(np.dot(s,np.sin(angle)),np.dot(s,np.cos(angle)))/len(s))
   if kind=='freeze':
    sound=[tone(420,2.4,2.8),float(np.sqrt(np.mean(pcm[156000:180000]**2))),tone(420,4.2,4.6)];assert sound[0]>500 and sound[1]<50 and sound[2]>500
   else:
    sound=[tone(210,.5,1),tone(420,6.3,6.6),tone(840,7.7,8)];assert min(sound)>300
   return {'sha256':hashlib.sha256(out.read_bytes()).hexdigest(),'target':target,'actual':actual,'frames':len(vp),'pcmSamples':len(pcm),'rgb':rgb,'sound':sound}
  seek(3000);open_controls();ins.get_by_role('button',name='Insert freeze at playhead').click();expect(editor.get_by_text('Freeze inserted as a silent editable clip.',exact=False)).to_be_visible(timeout=45000)
  frozen=project_json();assert frozen['localExportMode']=='offline-timing' and len(frozen['clips'])==3 and frozen['clips'][1]['volume']==0 and frozen['clips'][1]['outMs']==1000
  seek(3500);page.wait_for_function("(()=>{const c=document.querySelector('canvas[aria-label=\\\"Composited timeline frame\\\"]');if(!c)return false;const p=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;return p[1]>100&&p[0]<35&&p[2]<35})()",timeout=9000)
  freeze=capture(frozen,'freeze');expect(library.get_by_text('Draft autosaved on this device.')).to_be_visible(timeout=20000);library.get_by_role('button',name='Save project',exact=True).click();expect(library.get_by_text('Project saved in device library.')).to_be_visible(timeout=15000)
  editor.get_by_role('button',name='Undo',exact=True).click();undone=project_json();assert len(undone['clips'])==1 and 'localExportMode' not in undone
  open_controls();ins.get_by_label('Blood easing preset').select_option('ease-in');ins.get_by_role('button',name='Sample Blood curve').click();expect(ins.get_by_text('Blood curve sampled into native speed steps.',exact=False)).to_be_visible(timeout=20000);assert blood
  assert [float(ins.get_by_label('Ramp speed step '+str(i)).input_value()) for i in range(1,5)]==[.5,.5,1,2]
  ins.get_by_role('button',name='Apply stepped speed ramp').click();ramped=project_json();assert ramped['localExportMode']=='offline-timing' and [c['speed'] for c in ramped['clips']]==[.5,.5,1,2]
  seek(600);assert page.get_by_label('Manual timeline preview').evaluate('v=>v.preservesPitch') is False
  ramp=capture(ramped,'ramp')
  ex.get_by_role('button',name='Export local video').click();ex.get_by_role('button',name='Cancel export').click();expect(editor.get_by_text('Export cancelled. Your timeline is unchanged.',exact=False)).to_be_visible(timeout=12000);expect(ex.get_by_text('Previous export',exact=True)).to_be_visible();assert project_json()==ramped
  expect(library.get_by_role('button',name='Save project',exact=True)).to_be_enabled(timeout=15000);library.get_by_role('button',name='Save project',exact=True).click();expect(library.get_by_text('Project saved in device library.')).to_be_visible(timeout=15000)
  editor.get_by_role('button',name='Undo',exact=True).click();assert 'localExportMode' not in project_json();seek(500);assert page.get_by_label('Manual timeline preview').evaluate('v=>v.preservesPitch') is True
  enter().get_by_role('button',name='Open Offline timing proof '+str(width),exact=True).click();expect(ex.get_by_text('Deterministic local timing export',exact=True)).to_be_visible(timeout=30000);assert project_json()==ramped
  proof[str(width)]={'freeze':freeze,'ramp':ramp,'cancelPreserved':True,'undoAndReload':True,'previewPitchMatchesMode':True,'bloodRequests':len(blood)};print(width,json.dumps(proof[str(width)]),flush=True);ctx.close()
 browser.close();assert not outside,outside;assert not errors,errors;assert hashlib.sha256(source.read_bytes()).hexdigest()==sha
 proof.update(sourceUnchanged=True,externalRequests=[]);(DEST/'proof.json').write_text(json.dumps(proof,indent=2)+'\n')
