"""Real /video Manual edit media organization and duplicate project UI.
Uses generated silent VP8 / raster / non-musical PCM, mocks all account APIs.
Run against local Megan server with MEGAN_MANUAL_QA_URL; no external traffic.
"""
import hashlib,math,os,pathlib,re,struct,subprocess,tempfile,wave
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4187')
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 root=pathlib.Path(td);videos=[root/'Zulu10.webm',root/'Alpha2.webm'];photo=root/'Photo.png';audio=root/'Voice.wav'
 for f,c in zip(videos,['red','blue']):
  subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i',f'color=c={c}:s=320x180:r=24:d=2','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(f)],check=True)
 Image.new('RGB',(64,64),'green').save(photo)
 with wave.open(str(audio),'wb') as w:
  w.setnchannels(1);w.setsampwidth(2);w.setframerate(16000)
  w.writeframes(b''.join(struct.pack('<h',int(2000*math.sin(i*.04))) for i in range(8000)))
 sources=[*videos,photo,audio];source_hashes=sorted(hashlib.sha256(f.read_bytes()).hexdigest() for f in sources)
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2'])
 for width in [int(x) for x in os.getenv('MEGAN_ORGANIZE_WIDTHS','1440,390').split(',')]:
  ctx=browser.new_context(viewport={'width':width,'height':900},reduced_motion='reduce')
  unexpected=[];errors=[]
  def routes(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False}})
   if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u.path.startswith('/api/video/') or u.path.startswith('/api/chat'):unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden by fixture'})
   if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   return r.continue_()
  ctx.route('**/*',routes);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def enter():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click()
   return gallery()
  def gallery():
   g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=60000);expect(g.get_by_role('button',name='New project',exact=True)).to_be_enabled(timeout=20000);return g
  def edit():
   e=page.get_by_role('region',name='Manual video editor');expect(e).to_be_visible();return e,e.get_by_label('Device project library',exact=True)
  def rename(e,n):
   inp=e.get_by_label('Project',exact=True);inp.fill(n);inp.press('Enter');expect(inp).to_have_value(n)
  g=enter();g.get_by_role('button',name='New project',exact=True).click();e,lib=edit();rename(e,'Original')
  e.get_by_label('Select local videos').set_input_files([str(f) for f in videos])
  timeline=e.get_by_role('region',name='Sequence timeline')
  expect(timeline.get_by_role('button',name='Select clip 1 Zulu10.webm')).to_be_visible(timeout=30000)
  expect(timeline.get_by_role('button',name='Select clip 2 Alpha2.webm')).to_be_visible(timeout=30000)
  bin=e.get_by_role('region',name='Media bin')
  e.get_by_label('Select local audio or images').set_input_files([str(photo),str(audio)])
  expect(bin.get_by_text('4 of 4 media files')).to_be_visible(timeout=30000)
  search=bin.get_by_label('Search media by name');types=bin.get_by_label('Filter media type');sort=bin.get_by_label('Sort media')
  search.fill('ALPHA');expect(bin.get_by_text('1 of 4 media files')).to_be_visible();expect(bin.get_by_role('button',name='Append Alpha2.webm')).to_be_visible();expect(bin.get_by_role('button',name='Append Zulu10.webm')).to_have_count(0)
  types.select_option('audio');expect(bin.get_by_text('No matching media.',exact=False)).to_be_visible();expect(bin.get_by_text('0 of 4 media files')).to_be_visible()
  search.fill('');expect(bin.get_by_role('button',name='Place at playhead Voice.wav')).to_be_visible();expect(bin.get_by_text('1 of 4 media files')).to_be_visible()
  types.select_option('image');expect(bin.get_by_role('button',name='Place at playhead Photo.png')).to_be_visible();expect(bin.get_by_text('1 of 4 media files')).to_be_visible()
  types.select_option('video');sort.select_option('name-asc')
  def video_buttons():
   return bin.get_by_role('button',name=re.compile('^Append ')).evaluate_all("(els)=>els.map(x=>x.getAttribute('aria-label'))")
  assert video_buttons()==['Append Alpha2.webm','Append Zulu10.webm']
  sort.select_option('name-desc');assert video_buttons()==['Append Zulu10.webm','Append Alpha2.webm']
  # Timeline remains in original order and is not filtered.
  expect(timeline.get_by_role('button',name='Select clip 1 Zulu10.webm')).to_be_visible();expect(timeline.get_by_role('button',name='Select clip 2 Alpha2.webm')).to_be_visible()
  bin.get_by_role('button',name='Reset',exact=True).click();expect(bin.get_by_text('4 of 4 media files')).to_be_visible();expect(types).to_have_value('all');expect(sort).to_have_value('imported')
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'{width}px overflow after organization'
  # Real edit includes visual and audio layers, not only imported media.
  e.get_by_role('region',name='Preview monitor').get_by_role('button',name='Jump to start').click()
  expect(bin.get_by_role('button',name='Place at playhead Photo.png')).to_be_enabled()
  bin.get_by_role('button',name='Place at playhead Photo.png').click();expect(timeline.get_by_role('button',name='Select overlay 1 Photo.png',exact=True)).to_be_visible()
  bin.get_by_role('button',name='Place at playhead Voice.wav').click();expect(timeline.get_by_role('button',name='Select audio 1 Voice.wav',exact=True)).to_be_visible()
  lib.get_by_role('button',name='Save & return',exact=True).click();g=gallery();expect(g.get_by_role('button',name='Open Original',exact=True)).to_be_visible()
  g.get_by_role('button',name='Duplicate project Original',exact=True).click();copy=g.get_by_role('button',name='Open Original (copy)',exact=True);expect(copy).to_be_visible(timeout=20000)
  expect(g.get_by_role('button',name='Open Original',exact=True)).to_be_visible()
  async_inspect="""async ()=>{
   const req=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)});
   const db=await req(indexedDB.open('megan-manual-editor-local-v1'));
   let data;try{const tx=db.transaction(['projectSlots','sourceRefs','sourceBlobs'],'readonly');
    data=await Promise.all(['projectSlots','sourceRefs','sourceBlobs'].map(x=>req(tx.objectStore(x).index('scope').getAll('guest'))));
   }finally{db.close()}
   const [slots,refs,blobs]=data;const hashes=await Promise.all(blobs.map(async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')));
   return {slots:slots.filter(s=>s.kind==='project'),refs:refs.map(x=>x.count),hashes:hashes.sort()};
  }"""
  data=page.evaluate(async_inspect);assert sorted(data['hashes'])==source_hashes
  original=next(s for s in data['slots'] if s['project']['name']=='Original');clone=next(s for s in data['slots'] if s['project']['name']=='Original (copy)')
  assert original['id']!=clone['id'] and clone['revision']==1 and original['revision']==1
  assert clone['project']==dict(original['project'],name='Original (copy)') and clone['assets']==original['assets']
  assert data['refs']==[2,2,2,2],data['refs']
  # Reopen actual gallery from tab refresh, edit the duplicate, prove sibling unchanged.
  g=enter();g.get_by_role('button',name='Open Original (copy)',exact=True).click();e,lib=edit()
  expect(e.get_by_role('region',name='Sequence timeline').get_by_role('button',name='Select clip 1 Zulu10.webm')).to_be_visible()
  expect(e.get_by_role('region',name='Media bin').get_by_text('4 of 4 media files')).to_be_visible(timeout=20000)
  rename(e,'Edited copy');lib.get_by_role('button',name='Save & return',exact=True).click();g=gallery()
  expect(g.get_by_role('button',name='Open Edited copy',exact=True)).to_be_visible();expect(g.get_by_role('button',name='Open Original',exact=True)).to_be_visible()
  g.get_by_role('button',name='Delete project Original',exact=True).click();expect(g.get_by_role('button',name='Open Original',exact=True)).to_have_count(0)
  data=page.evaluate(async_inspect);assert data['hashes']==source_hashes and data['refs']==[1,1,1,1],data
  g.get_by_role('button',name='Open Edited copy',exact=True).click();e,lib=edit()
  expect(e.get_by_role('region',name='Sequence timeline').get_by_role('button',name='Select clip 2 Alpha2.webm')).to_be_visible()
  expect(e.get_by_role('region',name='Media bin').get_by_text('4 of 4 media files')).to_be_visible()
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  assert not errors and not unexpected,(errors,unexpected)
  assert sorted(hashlib.sha256(f.read_bytes()).hexdigest() for f in sources)==source_hashes
  print(f'{width}px: search/type/sort/reset nonmutating; native source asset hashes preserved across duplicate/reopen/edit/delete; no external requests',flush=True)
  ctx.close()
 browser.close()
