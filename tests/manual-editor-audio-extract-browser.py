"""Actual /video local WAV extraction and detach, source trim/rate, copy mute,
cancel, real browser export (nonmusical seeded noise), and save/reopen."""
import os,tempfile,json,hashlib,subprocess,wave,math
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
import numpy as np

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4198')
DEST=Path(os.getenv('MEGAN_AUDIO_EXTRACT_PROOF_DIR','audio-extract-proof'));DEST.mkdir(parents=True,exist_ok=True)
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
with tempfile.TemporaryDirectory(prefix='megan-audio-extract-') as tmp,sync_playwright() as w:
 t=Path(tmp);silent=t/'silent.webm';source=t/'source.webm';noise=t/'nonmusical.wav'
 rng=np.random.default_rng(421)
 # One second of silence, three varied RMS regions within the selected
 # trim, and two seconds outside the selected trim to catch wrong offsets.
 scales=np.repeat(np.array([[0,0],[.07,.025],[.25,.08],[.045,.016],[.4,.4],[0,0]]),48000,axis=0)
 samples=(rng.uniform(-1,1,size=(6*48000,2))*scales*32767).astype('<i2')
 with wave.open(str(noise),'wb') as f:
  f.setnchannels(2);f.setsampwidth(2);f.setframerate(48000);f.writeframes(samples.tobytes())
 common=['-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-pix_fmt','yuv420p']
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=1',*common,str(silent)],check=True)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=6','-i',str(noise),*common,'-c:a','libopus','-b:a','192k','-shortest',str(source)],check=True)
 hashes={str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in [silent,source,noise]}
 browser=w.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 proof={}
 for width in [int(n) for n in os.getenv('MEGAN_QA_WIDTHS','1440,390').split(',')]:
  ctx=browser.new_context(viewport={'width':width,'height':940},accept_downloads=True,reduced_motion='reduce',is_mobile=width<500,has_touch=width<500,device_scale_factor=1)
  page=ctx.new_page();outside=[];errors=[];dialogs=[];page.on('pageerror',lambda e:errors.append(str(e)))
  def accept_expected_save(dialog):
   dialogs.append(dialog.message)
   if dialog.message.startswith('Save or replace the separate earlier-format device copy?'):dialog.accept()
   else:dialog.dismiss()
  page.on('dialog',accept_expected_save)
  # Hold the actual native decoder completion once to make cancellation
  # deterministic. Real native bytes and decoder result are never replaced.
  page.add_init_script("""(()=>{const p=BaseAudioContext.prototype,original=p.decodeAudioData;p.decodeAudioData=function(...args){const result=original.apply(this,args);if(!window.__delayLocalAudioExtract)return result;window.__delayLocalAudioExtract=false;window.__localAudioExtractStarted=true;return result.then(async b=>{await new Promise(r=>setTimeout(r,700));return b;})}})()""")
  def route(r):
   p=urlparse(r.request.url).path
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE+'/'):outside.append(r.request.url);return r.abort()
   if p=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False}})
   if p=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if p.startswith('/api/video/') or p.startswith('/api/chat'):outside.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if p.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',route)
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click();g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  enter().get_by_role('button',name='New project',exact=True).click()
  e=page.get_by_role('region',name='Manual video editor');name=e.get_by_label('Project',exact=True);name.fill('Extract proof '+str(width));name.press('Enter')
  ins=e.get_by_role('region',name='Clip inspector');tl=e.get_by_role('region',name='Sequence timeline');ex=e.get_by_role('region',name='Local export');library=e.get_by_label('Device project library',exact=True)
  def controls():
   d=ins.get_by_text('Extract source audio',exact=True)
   if not d.locator('..').evaluate('el=>el.open'):d.click()
  def project_json():
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('el=>el.open'):d.click()
   with page.expect_download() as dl:e.get_by_role('button',name='Download project JSON').click()
   p=t/'project.json';dl.value.save_as(p);return json.loads(p.read_text())
  e.get_by_label('Select local videos').set_input_files(str(silent))
  first=tl.get_by_role('button',name='Select clip 1 silent.webm')
  expect(first).to_be_visible(timeout=30000);controls()
  silent_p=project_json();ins.get_by_role('button',name='Detach audio and mute video').click()
  expect(e.get_by_text('This video has no audio track. Nothing was changed.')).to_be_visible(timeout=15000)
  assert project_json()==silent_p
  e.get_by_label('Select local videos').set_input_files(str(source));second=tl.get_by_role('button',name='Select clip 2 source.webm');expect(second).to_be_visible(timeout=30000)
  # Exactly 1 s intro (containers sometimes have sub-ms rounding), 3 s
  # source trim at 1.5x speed -> 2 s independent output span.
  first.click();ins.get_by_label('Trim end seconds').fill('1');ins.get_by_role('button',name='Apply trim').click()
  second.click();ins.get_by_label('Trim start seconds').fill('1');ins.get_by_label('Trim end seconds').fill('4');ins.get_by_role('button',name='Apply trim').click()
  ins.get_by_label('Clip speed').select_option('1.5');ins.get_by_label('Clip volume').fill('0.7')
  controls();before=project_json()
  page.evaluate('window.__delayLocalAudioExtract=true')
  ins.get_by_role('button',name='Detach audio and mute video').click();page.wait_for_function('window.__localAudioExtractStarted===true')
  ins.get_by_role('button',name='Cancel audio extraction').click()
  expect(e.get_by_text('Audio extraction cancelled. Your timeline is unchanged.')).to_be_visible(timeout=15000);assert project_json()==before
  ins.get_by_role('button',name='Copy audio to muted layer').click()
  expect(e.get_by_text('Audio WAV copied to a muted independent layer.',exact=False)).to_be_visible(timeout=30000)
  copy=project_json();c=copy['audioTracks'][0];assert copy['clips']==before['clips'];assert c['muted'] and c['volume']==.7 and c['startMs']==1000 and c['outMs']==3000 and c['outputDurationMs']==2000
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json()==before
  second.click();controls();ins.get_by_role('button',name='Detach audio and mute video').click()
  expect(e.get_by_text('Audio WAV detached to an independent layer.',exact=False)).to_be_visible(timeout=30000)
  after=project_json();a=after['audioTracks'][0];assert a.get('muted') is None and a['volume']==.7 and a['startMs']==1000 and a['inMs']==0 and a['outMs']==3000 and a['outputDurationMs']==2000
  assert after['clips']==[before['clips'][0],{**before['clips'][1],'volume':0}]
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json()==before
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json()==after
  # The actual WAV is persisted in the normal project store, not a fake
  # media-bin record. Read only this synthetic guest fixture's exact bytes.
  d=e.get_by_text('Project files & storage',exact=True)
  if not d.locator('..').evaluate('el=>el.open'):d.click()
  e.get_by_role('button',name='Save legacy device copy').click()
  expect(e.get_by_text('Project and source media saved on this device only.')).to_be_visible(timeout=15000)
  result=page.evaluate("""async id=>{const req=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)}),db=await req(indexedDB.open('megan-manual-editor-local-v1'));try{const r=await req(db.transaction('projects','readonly').objectStore('projects').get('guest')),asset=r.assets.find(a=>a.meta.id===id),bytes=await asset.blob.arrayBuffer(),d=new DataView(bytes),rms=[];for(let sec=0;sec<3;sec++){let l=0,r=0,n=0;for(let i=(sec*48000)+4800;i<((sec+1)*48000)-4800;i++){l+=d.getInt16(44+i*4,true)**2;r+=d.getInt16(46+i*4,true)**2;n++;}rms.push([Math.sqrt(l/n),Math.sqrt(r/n)])} const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');return {size:bytes.byteLength,channels:d.getUint16(22,true),rate:d.getUint32(24,true),duration:asset.meta.durationMs,rms,sourceHashes:await Promise.all(r.assets.filter(a=>a.meta.mime==='video/webm').map(a=>hash(a.blob))),wavHash:await hash(asset.blob)}}finally{db.close()}}""",a['assetId'])
  assert result['channels']==2 and result['rate']==48000 and result['size']==44+3*48000*4 and result['duration']==3000,result
  assert sorted(result['sourceHashes'])==sorted([hashes[str(silent)],hashes[str(source)]])
  wav_rms=result['rms'];assert wav_rms[1][0]>wav_rms[0][0]*2 and wav_rms[0][0]>wav_rms[2][0]*1.2 and all(l>r*1.7 for l,r in wav_rms),wav_rms
  print(width,'native detached WAV and source hashes verified',flush=True)
  library.get_by_role('button',name='Save & return').click()
  gallery=page.get_by_role('region',name='Manual editor projects')
  expect(gallery.get_by_role('button',name='Open Extract proof '+str(width),exact=True)).to_be_visible(timeout=30000)
  enter().get_by_role('button',name='Open Extract proof '+str(width),exact=True).click()
  expect(tl.get_by_role('button',name='Select audio 1 source – extracted.wav')).to_be_visible(timeout=30000)
  assert project_json()==after
  print(width,'actual project save/refresh/reopen verified',flush=True)
  # Real video output must have aligned nonmusical audio (not just a WAV
  # stored in the bin). Native realtime export permits bounded jitter;
  # sample away from boundaries and preserve the intended amplitude order.
  ex.get_by_role('button',name='Export local video').click()
  link=ex.get_by_role('link',name='Download WEBM',exact=False).or_(ex.get_by_role('link',name='Download MP4',exact=False));expect(link).to_be_visible(timeout=120000)
  with page.expect_download() as dl:link.click()
  out=DEST/('extract-'+str(width)+('.mp4' if 'mp4' in dl.value.suggested_filename.lower() else '.webm'));dl.value.save_as(out)
  info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-show_streams','-show_packets','-of','json',str(out)]))
  # Native MediaRecorder WebM can omit its duration header. Verify the
  # actual packet endpoint (and decoded PCM) rather than assume the tag.
  packet_end=max(float(packet['pts_time'])+float(packet.get('duration_time',0)) for packet in info['packets'])
  assert abs(packet_end-3)<.35,packet_end
  pcm=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-']),dtype='<i2')
  assert abs(len(pcm)/48000-3)<.35,len(pcm)
  rms=lambda l,r:math.sqrt(np.mean(pcm[round(l*48000):round(r*48000)].astype(float)**2))
  actual=[rms(.2,.7),rms(1.15,1.45),rms(1.85,2.15),rms(2.5,2.8)]
  assert actual[0]<100 and actual[1]>150 and actual[2]>actual[1]*1.6 and actual[1]>actual[3]*1.1,actual
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  # Source frames remain picture-bearing and ordered in the actual export.
  def center_rgb(at):
   raw=subprocess.check_output(['ffmpeg','-v','error','-ss',str(at),'-i',str(out),'-frames:v','1','-vf','crop=2:2:(in_w-2)/2:(in_h-2)/2','-pix_fmt','rgb24','-f','rawvideo','-threads','1','-'])
   return np.frombuffer(raw,dtype=np.uint8).reshape(-1,3).mean(axis=0).tolist()
  rgb=[center_rgb(.4),center_rgb(2)]
  assert rgb[0][0]>170 and max(rgb[0][1:])<70 and rgb[1][2]>170 and max(rgb[1][:2])<70,rgb
  assert not outside and not errors,(outside,errors)
  assert len(dialogs)==1 and dialogs[0].startswith('Save or replace the separate earlier-format device copy?'),dialogs
  proof[str(width)]={'noAudioRejected':True,'cancelPreserved':True,'mutedCopy':True,'detached':a,'oneUndoRedo':True,'persistedWav':result,'renderedRMS':actual,'renderedRGB':rgb,'renderedDuration':packet_end,'decodedPCMCount48kHz':len(pcm),'renderedSha256':hashlib.sha256(out.read_bytes()).hexdigest(),'sourceUnchanged':True,'noNetwork':True}
  print(width,json.dumps(proof[str(width)]),flush=True);ctx.close()
 browser.close();assert hashes=={str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in [silent,source,noise]}
 (DEST/'proof.json').write_text(json.dumps(proof,indent=2)+'\n')
