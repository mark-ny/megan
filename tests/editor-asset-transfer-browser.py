"""Actual Video Studio/manual editor in Chromium; only synthetic licensed
fixture noise is supplied. No real asset/model provider or uploads."""
import os,json,subprocess,tempfile,pathlib,hashlib
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4241')
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
MP3=subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','anoisesrc=color=pink:duration=30:sample_rate=44100:seed=714','-codec:a','libmp3lame','-f','mp3','pipe:1'],check=True,stdout=subprocess.PIPE).stdout
def asset(n,title):
 ident=f'f0bab639-c330-46fa-ac87-9a2c1f5a970{n}'
 source_id=1230+n;url=f'https://cdn.freesound.org/previews/1/{source_id}_999-hq.mp3'
 return {'id':ident,'kind':'audio','title':title,'creator':'Fixture Recordist','source':'freesound','license':'cc0','licenseVersion':'1.0','licenseUrl':'https://creativecommons.org/publicdomain/zero/1.0/','sourceUrl':f'https://freesound.org/people/fixture/sounds/{source_id}','openverseUrl':'https://openverse.org/audio/'+ident,'credit':title+' by Fixture Recordist · CC0','durationMs':30000,'previewUrl':url,'downloadUrl':url,'downloadKind':'audio-preview','previewTransferToken':'fixture-token-'+str(n)}
SAVED=asset(1,'Saved transition')
DIRECT=asset(2,'Direct impact')
PENDING=asset(3,'Pending whoosh')
CANCEL=asset(4,'Cancelled click')
DENIED=asset(5,'Denied crash')
ASSETS={'transition':SAVED,'impact':DIRECT,'whoosh':PENDING,'click':CANCEL,'crash':DENIED}
with tempfile.TemporaryDirectory() as temp,sync_playwright() as p:
 path=pathlib.Path(temp)/'base.webm';subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=10','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',str(path)],check=True)
 original=hashlib.sha256(path.read_bytes()).hexdigest()
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
 for width in [int(x) for x in os.getenv('MEGAN_TRANSFER_WIDTHS','1440,390').split(',')]:
  ctx=b.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce')
  media=[];calls=[];errors=[];unexpected=[];downloads=[];confirm=[True];fallback=[];owner=[ACCOUNT]
  def route(r):
   u=urlparse(r.request.url)
   if r.request.url.startswith(('blob:','data:')):return r.continue_()
   if u.path=='/api/account' and r.request.url.startswith(BASE):return r.fulfill(json={'configured':True,'user':{'id':owner[0],'email':'fixture@example.invalid'},'keys':{'openrouter':False}})
   if u.path=='/api/video/models' and r.request.url.startswith(BASE):return r.fulfill(json={'models':[MODEL]})
   if u.path=='/api/assets/openverse' and r.request.url.startswith(BASE):
    x=r.request.post_data_json
    if x.get('action')=='transfer-preview':
     assert set(x)=={'action','expectedAccountId','token'};assert x['expectedAccountId']==owner[0]
     fallback.append(x)
     if x['token']==DENIED['previewTransferToken']:return r.fulfill(status=403,json={'error':'Provider denied this request.'})
     assert x['token'] in (SAVED['previewTransferToken'],DIRECT['previewTransferToken']);return r.fulfill(status=200,body=MP3,headers={'Content-Type':'audio/mpeg'})
    calls.append(x);assert set(x)=={'kind','license','query'} and x['kind']=='audio'
    key=next((k for k in ASSETS if k in x['query']),None);return r.fulfill(json={'results':[ASSETS[key]] if key else [],'remaining':'4'})
   if r.request.url in [x['downloadUrl'] for x in ASSETS.values()]:
    media.append(r.request.url)
    if r.request.url==DENIED['downloadUrl']:return r.abort()
    # CDP fulfill bypasses real CORS enforcement. Abort the cross-origin
    # URL as the browser-visible equivalent of a rejected CORS fetch;
    # signed same-origin retrieval supplies the synthetic bytes.
    if r.request.url in (SAVED['downloadUrl'],DIRECT['downloadUrl']):return r.abort('failed')
    return r.fulfill(status=200,body=MP3,headers={'Access-Control-Allow-Origin':'*','Content-Type':'audio/mpeg'})
   if r.request.url.startswith(BASE+'/api/'):
    if u.path.startswith('/api/chat') or u.path.startswith('/api/video/'):unexpected.append(r.request.url);return r.abort()
    return r.fulfill(json={'items':[],'videos':[],'models':[]})
   if r.request.url.startswith(BASE):return r.continue_()
   unexpected.append(r.request.url);return r.abort()
  ctx.route('**/*',route);page=ctx.new_page();page.set_default_timeout(30000)
  page.on('pageerror',lambda e:errors.append(str(e)));page.on('download',lambda d:downloads.append(d.suggested_filename))
  page.on('dialog',lambda d:d.accept() if confirm[0] else d.dismiss())
  def studio():
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
  def standalone():
   page.get_by_role('button',name='Find assets / SFX',exact=True).click()
   f=page.get_by_role('region',name='Find your next asset.');expect(f).to_be_visible(timeout=60000);return f
  def search(f,query,title):
   f.get_by_role('button',name='Find assets',exact=True).click()
   f.get_by_label('Search sound effects').fill(query);f.get_by_role('button',name='Search assets').click()
   a=f.get_by_role('article').filter(has_text=title);expect(a.get_by_role('heading',name=title,exact=True)).to_be_visible(timeout=30000);return a
  def seek(e,t):
   slider=e.get_by_label('Timeline playhead')
   slider.evaluate("(el,v)=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",t)
   expect(slider).to_have_value(str(t))
  def editor():
   e=page.get_by_role('region',name='Manual video editor');expect(e).to_be_visible(timeout=60000);return e
  def inline(e):
   e.get_by_role('button',name='Assets & AI assistant').click()
   a=e.get_by_role('region',name='Editor asset assistant');expect(a).to_be_visible(timeout=30000);return a
  def saved(f):
   f.get_by_role('button',name='Saved assets',exact=True).click()
   s=f.get_by_role('region',name='Saved assets');expect(s).to_be_visible();return s
  studio();f=standalone();a=search(f,'transition',SAVED['title'])
  before=len(media);a.get_by_role('button',name='Save for later').click();expect(a.get_by_role('group',name='Confirm asset transfer')).to_be_visible();a.get_by_role('button',name='Cancel transfer').click();expect(a.get_by_text('Asset transfer cancelled.',exact=False)).to_be_visible();assert len(media)==before and not fallback
  a.get_by_role('button',name='Save for later').click();a.get_by_role('button',name='Confirm save for later').click();expect(a.get_by_text('Saved for later in your private device asset library.',exact=False)).to_be_visible()
  assert media==[SAVED['downloadUrl']] and len(fallback)==1 and not downloads,(media,fallback,downloads)
  s=saved(f);expect(s.get_by_role('heading',name=SAVED['title'])).to_be_visible()
  s.get_by_role('button',name='Use saved file').click()
  g=page.get_by_role('region',name='Manual editor projects');expect(g).to_be_visible(timeout=30000);expect(g.get_by_text('Ready to use: '+SAVED['title'])).to_be_visible()
  g.get_by_role('button',name='New project',exact=True).click();e=editor()
  pending=e.get_by_role('region',name='Pending editor asset');expect(pending.get_by_role('button',name='Add at playhead')).to_be_disabled()
  name=e.get_by_label('Project',exact=True);name.fill('Asset transfer proof');name.press('Enter')
  e.get_by_label('Select local videos').set_input_files(str(path))
  tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 base.webm')).to_be_visible(timeout=30000)
  seek(e,500);pending.get_by_role('button',name='Add at playhead').click(timeout=30000)
  first=tl.get_by_role('button',name='Select audio 1 Saved transition.mp3');expect(first).to_be_visible(timeout=30000);expect(pending).to_have_count(0)
  ins=e.get_by_role('region',name='Clip inspector');expect(ins.get_by_label('Audio timeline start seconds')).to_have_value('0.5')
  assert media==[SAVED['downloadUrl']] and len(fallback)==1 and not downloads,(media,fallback,downloads)
  seek(e,1250);ia=inline(e);a=search(ia,'impact',DIRECT['title'])
  a.get_by_role('button',name='Load audio preview').click();expect(ia.locator('audio')).to_be_visible()
  a.get_by_role('button',name='Use in editor').click();a.get_by_role('button',name='Confirm use in editor').click()
  expect(tl.get_by_role('button',name='Select audio 2 Direct impact.mp3')).to_be_visible(timeout=30000)
  expect(ia).not_to_be_visible();expect(ins.get_by_label('Audio timeline start seconds')).to_have_value('1.25')
  assert media==[SAVED['downloadUrl'],DIRECT['downloadUrl']] and len(fallback)==2 and not downloads
  expect(ins.get_by_label('Audio source out seconds')).to_have_value('8.75')
  # Direct-use does not force a separate library save; the project retains credit.
  bin=e.get_by_role('region',name='Media bin')
  credit=bin.get_by_role('article').filter(has_text='Direct impact.mp3')
  credit.get_by_text('Source & credit').click();expect(credit.get_by_text(DIRECT['credit'])).to_be_visible()
  ia=inline(e);s=saved(ia);expect(s.get_by_role('heading',name=SAVED['title'])).to_be_visible()
  expect(s.get_by_role('heading',name=DIRECT['title'])).to_have_count(0)
  e.get_by_role('button',name='Assets & AI assistant').click()
  # Standalone direct-use returns to the already-open edit instead of replacing it.
  f=standalone();a=search(f,'whoosh',PENDING['title']);a.get_by_role('button',name='Use in editor').click();a.get_by_role('button',name='Confirm use in editor').click()
  e=editor();tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 base.webm')).to_be_visible()
  expect(tl.get_by_role('button',name='Select audio 2 Direct impact.mp3')).to_be_visible()
  seek(e,2000);e.get_by_role('region',name='Pending editor asset').get_by_role('button',name='Add at playhead').click(timeout=30000)
  expect(tl.get_by_role('button',name='Select audio 3 Pending whoosh.mp3')).to_be_visible(timeout=30000)
  expect(e.get_by_role('region',name='Clip inspector').get_by_label('Audio timeline start seconds')).to_have_value('2')
  # Cancel pending, no new track, no OS download. Unsupported CORS text not misleading.
  f=standalone();a=search(f,'click',CANCEL['title']);a.get_by_role('button',name='Use in editor').click();a.get_by_role('button',name='Confirm use in editor').click()
  e=editor();e.get_by_role('region',name='Pending editor asset').get_by_role('button',name='Cancel transfer').click()
  expect(e.get_by_role('region',name='Pending editor asset')).to_have_count(0);expect(tl.get_by_role('button',name='Select audio 4 Cancelled click.mp3')).to_have_count(0)
  f=standalone();a=search(f,'crash',DENIED['title']);a.get_by_role('button',name='Save for later').click();a.get_by_role('button',name='Confirm save for later').click();expect(a.get_by_text('source access was denied',exact=False)).to_be_visible()
  # Save/reload real IndexedDB project, then inspect source/credit and all tracks.
  page.get_by_role('button',name='Manual edit',exact=True).click();e=editor()
  e.get_by_label('Device project library',exact=True).get_by_role('button',name='Save & return',exact=True).click(timeout=30000)
  studio();page.get_by_role('button',name='Manual edit',exact=True).click()
  g=page.get_by_role('region',name='Manual editor projects');g.get_by_role('button',name='Open Asset transfer proof',exact=True).click(timeout=30000);e=editor();tl=e.get_by_role('region',name='Sequence timeline')
  for title in ['Select audio 1 Saved transition.mp3','Select audio 2 Direct impact.mp3','Select audio 3 Pending whoosh.mp3']:expect(tl.get_by_role('button',name=title)).to_be_visible()
  a=e.get_by_role('region',name='Media bin').get_by_role('article').filter(has_text='Direct impact.mp3')
  a.get_by_text('Source & credit').click();expect(a.get_by_text(DIRECT['credit'])).to_be_visible()
  assert hashlib.sha256(path.read_bytes()).hexdigest()==original and not downloads and not errors and not unexpected
  # Device asset persistence after reload and isolation in another signed-in account.
  studio();f=standalone();s=saved(f);expect(s.get_by_role('heading',name=SAVED['title'])).to_be_visible()
  owner[0]='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';studio();f=standalone();s=saved(f)
  expect(s.get_by_text('No saved assets yet.',exact=False)).to_be_visible()
  assert len(fallback)==3 and not downloads and not unexpected and not errors,(downloads,unexpected,errors)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
  print(f'{width}px: Save without browser download, saved-use picker, inline preview/use, live-project standalone transfer, precise independent audio placement, cancellation, denied CORS, persisted project and attribution pass; no OS downloads/provider calls',flush=True)
  ctx.close()
 b.close()
