"""Real browser MediaRecorder and native MediaStream tracks; synthetic device acquisition only."""
import os, pathlib, tempfile, hashlib, json, subprocess, math, array, base64, struct
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4234')
WIDTHS=[int(x) for x in os.getenv('MEGAN_VOICEOVER_WIDTHS','1440,390').split(',')]
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
DEST=pathlib.Path(os.getenv('MEGAN_VOICEOVER_PROOF_DIR','/tmp/megan-voiceover-proof'));DEST.mkdir(parents=True,exist_ok=True)
proof={}

def rms(path,t,d):
 raw=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t),'-i',str(path),'-t',str(d),'-vn','-ac','1','-ar','24000','-f','s16le','-'])
 samples=array.array('h',raw);assert samples
 return math.sqrt(sum(i*i for i in samples)/len(samples))

with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);video=root/'base.webm';fake=root/'device-noise.wav'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=5','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(video)],check=True)
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','anoisesrc=color=white:duration=15:sample_rate=48000:amplitude=0.12:seed=216','-ac','1','-c:a','pcm_s16le',str(fake)],check=True)
 hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,fake]]
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream',f'--use-file-for-fake-audio-capture={fake}'])
 for width in WIDTHS:
  context=browser.new_context(viewport={'width':width,'height':900},has_touch=width<500,accept_downloads=True,reduced_motion='reduce',permissions=['microphone'])
  errors=[];unexpected=[]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):
    unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  context.route('**/*',routes)
  # The pinned serverless Chromium 158 has no getUserMedia capture backend
  # (NotSupportedError even with fake-device flags; failed logs retained).
  # Provide a SYNTHETIC browser-native MediaStreamDestination from the
  # deterministic noise PCM instead of contacting a real device. Actual
  # MediaRecorder, native track.stop, Blob decode, preview/export are unchanged;
  # permission grant/denial itself is a controlled fixture, not hardware proof.
  pcm_fixture=subprocess.check_output(['ffmpeg','-v','error','-i',str(fake),'-f','s16le','-ac','1','-ar','48000','-'])
  context.add_init_script("""(()=>{
    window.__micTracks=[];window.__micCalls=0;window.__micMode='real';window.__micNativeErrors=[];window.__micContexts=[];
    const pcm=atob("""+json.dumps(base64.b64encode(pcm_fixture).decode('ascii'))+""");
    navigator.mediaDevices.getUserMedia=async constraints=>{
      if(!constraints.audio||constraints.video)throw Error('unexpected capture request');
      window.__micCalls++;
      if(window.__micMode==='denied')throw new DOMException('fixture denied','NotAllowedError');
      if(window.__micMode==='delayed')await new Promise(resolve=>window.__micGrant=resolve);
      const audio=new AudioContext({sampleRate:48000});
      window.__micContexts.push(audio);
      const buffer=audio.createBuffer(1,pcm.length/2,48000),data=buffer.getChannelData(0);
      for(let i=0;i<data.length;i++){const n=pcm.charCodeAt(i*2)|(pcm.charCodeAt(i*2+1)<<8);data[i]=(n>=32768?n-65536:n)/32768}
      const source=audio.createBufferSource(),destination=audio.createMediaStreamDestination();
      source.buffer=buffer;source.loop=true;source.connect(destination);await audio.resume();source.start();
      for(const track of destination.stream.getTracks()){
        const stop=track.stop.bind(track);let closed=false;
        track.stop=()=>{stop();if(!closed){closed=true;source.stop();source.disconnect();void audio.close().catch(()=>{})}};
        window.__micTracks.push(track);
      }
      return destination.stream;
    }
  })()""")
  page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click()
   g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);return g
  def editor():return page.get_by_role('region',name='Manual video editor')
  def voice(e):return e.get_by_role('region',name='Local microphone voiceover')
  def seek(e,t):
   e.get_by_label('Timeline playhead').evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",t)
   expect(e.get_by_label('Timeline playhead')).to_have_value(str(t))
  def project_json(e):
   d=e.get_by_text('Project files & storage',exact=True)
   if not d.locator('..').evaluate('(el)=>el.open'):d.click()
   with page.expect_download() as got:e.get_by_role('button',name='Download project JSON').click()
   f=root/f'edit-{width}.json';got.value.save_as(str(f));return json.loads(f.read_text())
  def all_stopped():
   try:page.wait_for_function('window.__micTracks.length>0&&window.__micTracks.every(t=>t.readyState==="ended")&&window.__micContexts.every(c=>c.state==="closed")',timeout=15000)
   except Exception:
    print(page.evaluate('({calls:window.__micCalls,tracks:window.__micTracks.map(t=>({state:t.readyState,kind:t.kind})),errors:window.__micNativeErrors,permissions:typeof navigator.mediaDevices})'),flush=True)
    raise
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e=editor();v=voice(e)
  expect(v.get_by_role('button',name='Record voiceover')).to_be_disabled()
  assert page.evaluate('window.__micCalls')==0
  name=e.get_by_label('Project',exact=True);name.fill('Native voiceover proof');name.press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(video));expect(e.get_by_role('button',name='Select clip 1 base.webm')).to_be_visible(timeout=30000)
  base=project_json(e);seek(e,2000)
  # Permission denial stays in idle and never touches source or timeline.
  page.evaluate("window.__micMode='denied'")
  v.get_by_role('button',name='Record voiceover').click();expect(v.get_by_role('alert')).to_contain_text('permission was denied')
  assert project_json(e)==base and page.evaluate('window.__micTracks.length')==0
  # Pending permission cancel releases every native track when permission arrives late.
  page.evaluate("window.__micMode='delayed'")
  v.get_by_role('button',name='Record voiceover').click();expect(v.get_by_role('status')).to_contain_text('Waiting for microphone')
  v.get_by_role('button',name='Cancel voiceover').click();page.evaluate('window.__micGrant()');all_stopped();assert project_json(e)==base
  page.evaluate("window.__micMode='real'")
  # A visibility change while the real fake-device capture is live must
  # cancel immediately and relinquish the microphone.
  v.get_by_role('button',name='Record voiceover').click();expect(v.get_by_role('status')).to_contain_text('Recording locally',timeout=20000)
  page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))")
  all_stopped();expect(v.get_by_role('button',name='Record voiceover')).to_be_visible()
  page.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
  assert project_json(e)==base
  # Record, discard, then verify unchanged project.
  v.get_by_role('button',name='Record voiceover').click();expect(v.get_by_role('status')).to_contain_text('Recording locally',timeout=20000)
  page.wait_for_timeout(800);v.get_by_role('button',name='Stop recording').click();expect(v.get_by_label('Voiceover recording preview')).to_be_visible(timeout=20000);all_stopped()
  v.get_by_role('button',name='Discard recording').click();assert project_json(e)==base
  # Near-end max duration auto-stop; no manual Stop. A real native preview
  # must decode and play before explicit timeline placement.
  seek(e,3800);v.get_by_role('button',name='Record voiceover').click();expect(v.get_by_role('status')).to_contain_text('Recording locally',timeout=20000)
  player=v.get_by_label('Voiceover recording preview');expect(player).to_be_visible(timeout=20000);all_stopped()
  page.wait_for_function("document.querySelector('[aria-label=\"Voiceover recording preview\"]').readyState>=2",timeout=15000)
  duration=player.evaluate('(el)=>el.duration');assert .65<=duration<=1.2,(width,duration)
  # Read only the test fixture's local generated WAV from its actual player.
  payload=player.evaluate("""async el=>{const bytes=new Uint8Array(await(await fetch(el.src)).arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}""")
  recorded=base64.b64decode(payload);wav=DEST/f'voiceover-{width}.wav';wav.write_bytes(recorded)
  assert recorded[:4]==b'RIFF' and recorded[8:12]==b'WAVE' and struct.unpack_from('<HHI',recorded,20)==(1,1,48000)
  samples=array.array('h');samples.frombytes(recorded[44:]);assert .65*48000<=len(samples)<=1.2*48000
  actual_rms=math.sqrt(sum(x*x for x in samples)/len(samples));assert actual_rms>150,actual_rms
  wav_hash=hashlib.sha256(recorded).hexdigest()
  player.evaluate('(el)=>el.play()');page.wait_for_function("document.querySelector('[aria-label=\"Voiceover recording preview\"]').currentTime>0.1")
  v.get_by_role('button',name='Place voiceover at playhead').click()
  audio=e.get_by_role('button',name='Select audio 1 Voiceover',exact=False);expect(audio).to_be_visible(timeout=30000)
  placed=project_json(e);t=placed['audioTracks'][0];assert len(placed['audioTracks'])==1 and base['clips']==placed['clips'] and t['startMs']==3800 and 650<=t['outMs']<=1200 and t['outMs']+t['startMs']<=5000,t
  e.get_by_role('button',name='Undo',exact=True).click();assert project_json(e)==base
  e.get_by_role('button',name='Redo',exact=True).click();assert project_json(e)==placed
  e.get_by_label('Device project library').get_by_role('button',name='Save & return').click()
  gallery=page.get_by_role('region',name='Manual editor projects')
  expect(gallery.get_by_role('button',name='Open Native voiceover proof',exact=True)).to_be_visible(timeout=30000)
  # Read the exact test account's named slot, not a legacy copy or guessed
  # filepath. Confirm both native recorded bytes and original video bytes.
  persisted=page.evaluate("""async ({account,id})=>{const req=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)}),db=await req(indexedDB.open('megan-manual-editor-local-v1'));try{const scope='account:'+account,slots=await req(db.transaction('projectSlots','readonly').objectStore('projectSlots').index('scope').getAll(scope)),slot=slots.find(s=>s.kind==='project'&&s.project.name==='Native voiceover proof');if(!slot)throw Error('named account project not persisted');const hash=async pointer=>{const r=await req(db.transaction('sourceBlobs','readonly').objectStore('sourceBlobs').get([scope,pointer.key]));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')};return {wav:await hash(slot.assets.find(a=>a.meta.id===id)),source:await hash(slot.assets.find(a=>a.meta.mime==='video/webm')),assets:slot.assets.length}}finally{db.close()}}""",{'account':ACCOUNT,'id':t['assetId']})
  assert persisted=={'wav':wav_hash,'source':hashes[0],'assets':2},persisted
  g=enter();g.get_by_role('button',name='Open Native voiceover proof',exact=True).click();e=editor();expect(e.get_by_role('button',name='Select audio 1 Voiceover',exact=False)).to_be_visible(timeout=30000)
  assert project_json(e)==placed
  ex=e.get_by_role('region',name='Local export');ex.get_by_role('button',name='Export local video').click()
  dl=ex.get_by_role('link',name='Download WEBM',exact=False).or_(ex.get_by_role('link',name='Download MP4',exact=False));expect(dl).to_be_visible(timeout=90000)
  with page.expect_download() as d:dl.click()
  out=DEST/f'voiceover-{width}.webm';d.value.save_as(str(out))
  info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_packets','-of','json',str(out)]));packet_end=max(float(packet['pts_time'])+float(packet.get('duration_time',0)) for packet in info['packets']);assert abs(packet_end-5)<.35,packet_end
  decoded_pcm=subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-']);assert abs(len(decoded_pcm)/2/48000-5)<.35,len(decoded_pcm)
  pre=rms(out,.5,.5);voice_rms=rms(out,3.98,.5);assert pre<100 and voice_rms>150,(width,pre,voice_rms)
  assert [hashlib.sha256(f.read_bytes()).hexdigest() for f in [video,fake]]==hashes
  assert not errors and not unexpected,(errors,unexpected)
  proof[str(width)]={'width':width,'nativePreviewSeconds':duration,'rawWavSamples':len(samples),'rawWavRms':actual_rms,'wavHash':wav_hash,'persisted':persisted,'placedTrack':t,'preRms':pre,'voiceRms':voice_rms,'sourceHashes':hashes,'outputSha256':hashlib.sha256(out.read_bytes()).hexdigest(),'packetEnd':packet_end,'decodedPCMCount48kHz':len(decoded_pcm)//2,'noRemoteCalls':True,'syntheticNativeMediaStreams':True,'hardwarePermissionVerified':False,'allMicrophoneTracksStopped':True,'denialLatePermissionCancelDiscardVisibilityVerified':True};print(json.dumps(proof[str(width)]),flush=True)
  context.close()
 browser.close()
 (DEST/'proof.json').write_text(json.dumps(proof,indent=2)+'\n')
