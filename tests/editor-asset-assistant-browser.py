"""Real Chromium asset-assistant flow. All provider/search/media requests mocked;
the actual browser fetches only synthetic, authorized fixture assets."""
import os,io,json,subprocess,tempfile,pathlib
from PIL import Image
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv('MEGAN_TEST_ORIGIN','http://127.0.0.1:4211')
FIXTURE=os.getenv('MEGAN_ASSET_ASSISTANT_STANDALONE')=='1'
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
ID='f0bab639-c330-46fa-ac87-9a2c1f5a9708'
OTHER='a0bab639-c330-46fa-ac87-9a2c1f5a9708'
AUDIO_URL='https://cdn.freesound.org/previews/1/1234_999-hq.mp3'
IMAGE_URL='https://live.staticflickr.com/2/1234_12345678_o.png'
THUMB='https://api.openverse.org/v1/images/'+OTHER+'/thumb/'
PNG=io.BytesIO();Image.new('RGB',(12,12),(56,100,155)).save(PNG,format='PNG');PNG=PNG.getvalue()
MP3=subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','anoisesrc=color=pink:duration=0.5:sample_rate=44100','-codec:a','libmp3lame','-f','mp3','pipe:1'],check=True,stdout=subprocess.PIPE).stdout
AUDIO={'id':ID,'kind':'audio','title':'Recorded transition whoosh','creator':'Fixture Recordist','source':'freesound','license':'cc0','licenseVersion':'1.0','licenseUrl':'https://creativecommons.org/publicdomain/zero/1.0/','sourceUrl':'https://freesound.org/people/fixture/sounds/1234','openverseUrl':'https://openverse.org/audio/'+ID,'credit':'Recorded transition whoosh by Fixture Recordist · CC0','durationMs':500,'previewUrl':AUDIO_URL,'downloadUrl':AUDIO_URL,'downloadKind':'audio-preview'}
PICTURE={'id':OTHER,'kind':'image','title':'Golden sunrise','creator':'Fixture Photographer','source':'flickr','license':'cc0','licenseVersion':'1.0','licenseUrl':'https://creativecommons.org/publicdomain/zero/1.0/','sourceUrl':'https://www.flickr.com/photos/fixture/1234','openverseUrl':'https://openverse.org/image/'+OTHER,'credit':'Golden sunrise by Fixture Photographer · CC0','thumbnail':THUMB,'downloadUrl':IMAGE_URL,'downloadKind':'image-original'}
MODEL={'id':'google/veo-3.1-lite','name':'Fixture model','durations':[4],'resolutions':['720p'],'ratios':['9:16'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}

with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2'])
 for width in [1440,390]:
  ctx=b.new_context(viewport={'width':width,'height':900},accept_downloads=True,reduced_motion='reduce')
  page=ctx.new_page();chat=[];search=[];media=[];unexpected=[];errors=[];waiting=[]
  page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def routes(r):
   req=r.request;u=req.url
   if u==BASE+'/api/account':return r.fulfill(json={'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':True}})
   if u==BASE+'/api/video/models':return r.fulfill(json={'models':[MODEL]})
   if u==BASE+'/api/chat':
    data=req.post_data_json;chat.append(data)
    assert data['accountId']==ACCOUNT and data['provider']=='openrouter' and data['modelId']=='openrouter/free'
    assert data['routing']=='auto' and data['stream'] is True and data['allowGoogle'] is False and data['allowFallback'] is False and data['autoTools'] is False
    assert len(data['messages'])==1 and not any(k in data for k in ['conversationId','context','apiKey','timeline','assets'])
    description=json.loads(data['messages'][0]['content'])['description']
    if 'cancel this' in description:waiting.append(r);return
    if description=='find me a cinematic smooth transsion sound':return r.fulfill(status=503,json={'error':'Temporarily unavailable'})
    if 'no key' in description:return r.fulfill(status=401,json={'error':'No personal key'})
    events=[{'type':'route','provider':'openrouter','modelId':'fixture/text:free','fallback':False,'reasoning':False},{'type':'delta','content':json.dumps({'kind':'audio','query':'airy transition whoosh'})},{'type':'done','provider':'openrouter','modelId':'fixture/text','truncated':False,'latency':0.1}]
    return r.fulfill(status=200,content_type='application/x-ndjson',body=''.join(json.dumps(e)+'\n' for e in events))
   if u==BASE+'/api/assets/openverse':
    data=req.post_data_json;search.append(data);assert set(data)=={'kind','query','license'}
    return r.fulfill(json={'results':[AUDIO if data['kind']=='audio' else PICTURE],'remaining':'6'})
   if u==AUDIO_URL:media.append(u);return r.fulfill(status=200,body=MP3,headers={'Access-Control-Allow-Origin':'*','Content-Type':'audio/mpeg'})
   if u in [THUMB,IMAGE_URL]:media.append(u);return r.fulfill(status=200,body=PNG,headers={'Access-Control-Allow-Origin':'*','Content-Type':'image/png'})
   if u.startswith(BASE+'/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
   if u.startswith(BASE) or u.startswith('blob:'+BASE):return r.continue_()
   unexpected.append(u);return r.abort()
  page.route('**/*',routes)
  if FIXTURE:
   page.goto(BASE+'/assistant-fixture',wait_until='domcontentloaded',timeout=90000)
  else:
   page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=90000)
   page.wait_for_function("document.querySelector('#vs-model')?.value==='google/veo-3.1-lite'",timeout=60000)
   page.get_by_role('button',name='Manual edit',exact=True).click(timeout=60000)
   page.get_by_role('button',name='New project',exact=True).click(timeout=60000)
   editor=page.get_by_role('region',name='Manual video editor');editor.wait_for(timeout=60000)
   # Real local timeline remains unchanged while the assistant looks up an asset.
   with tempfile.TemporaryDirectory() as temp:
    clip=pathlib.Path(temp)/'local-proof.webm'
    subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=1','-c:v','libvpx','-pix_fmt','yuv420p',str(clip)],check=True)
    editor.get_by_label('Select local videos').set_input_files(str(clip))
    timeline=editor.get_by_role('region',name='Sequence timeline')
    expect(timeline.get_by_role('button',name='Select clip 1 local-proof.webm')).to_be_visible(timeout=60000)
   # Integration may lazy-mount the assistant in its disclosure; open when needed.
   page.get_by_role('button',name='Assets & AI assistant',exact=True).click(timeout=60000)
  assistant=page.get_by_role('region',name='Editor asset assistant');expect(assistant).to_be_visible(timeout=60000)
  assert not chat and not search and not media
  initial_url=page.url
  prompt=assistant.get_by_label('Describe the asset');expect(prompt).to_be_enabled(timeout=60000)
  sizes=prompt.evaluate("(e)=>({prompt:e.getBoundingClientRect().width,form:e.closest('form').getBoundingClientRect().width,labelDisplay:getComputedStyle(e.parentElement).display})")
  assert sizes['prompt']>=0.95*sizes['form'] and sizes['prompt']>=min(250,width-100) and sizes['labelDisplay']=='grid',(width,sizes)
  prompt.fill('Find a deep cinematic whoosh for a fast transition')
  assistant.get_by_role('button',name='Find with free AI').click()
  expect(assistant.get_by_text('Free AI search plan')).to_be_visible(timeout=20000)
  expect(assistant.get_by_role('heading',name='Recorded transition whoosh')).to_be_visible(timeout=20000)
  assert search==[{'kind':'audio','query':'airy transition whoosh','license':'cc0'}]
  assert len(chat)==1 and not media and page.url==initial_url
  assistant.get_by_role('button',name='Load audio preview').click();expect(assistant.locator('audio')).to_be_visible(timeout=20000)
  assert media==[AUDIO_URL]
  assistant.get_by_role('button',name='Download MP3 preview').click()
  with page.expect_download() as downloaded:assistant.get_by_role('button',name='Confirm download').click()
  assert downloaded.value.path().read_bytes()==MP3
  assert media==[AUDIO_URL,AUDIO_URL]
  prompt.fill('Find me a photo of a golden sunrise')
  assistant.get_by_role('button',name='Search directly').click()
  expect(assistant.get_by_role('heading',name='Golden sunrise')).to_be_visible(timeout=20000)
  assert search[-1]=={'kind':'image','query':'golden sunrise','license':'cc0'} and len(chat)==1
  assert page.url==initial_url
  prompt.fill('find me a cinematic smooth transsion sound')
  assistant.get_by_role('button',name='Find with free AI').click()
  expect(assistant.get_by_text('Free AI could not refine this request.',exact=False)).to_be_visible(timeout=20000)
  expect(assistant.get_by_text('temporarily unavailable',exact=False)).to_be_visible()
  expect(assistant.get_by_role('heading',name='Recorded transition whoosh')).to_be_visible(timeout=20000)
  assert len(chat)==2 and len(search)==3 and search[-1]=={'kind':'audio','query':'smooth whoosh','license':'cc0'}
  # The explicit direct button produces the same normalized query without any model.
  with page.expect_request(lambda req:req.url==BASE+'/api/assets/openverse' and req.post_data_json.get('query')=='smooth whoosh'):
   assistant.get_by_role('button',name='Search directly').click()
  expect(assistant.get_by_text('Direct search plan')).to_be_visible(timeout=20000)
  page.wait_for_function("document.body.textContent.includes('Recorded transition whoosh')",timeout=20000)
  assert len(chat)==2 and len(search)==4 and search[-1]=={'kind':'audio','query':'smooth whoosh','license':'cc0'}
  proof=os.getenv('MEGAN_ASSISTANT_PROOF_DIR')
  if proof:
   pathlib.Path(proof).mkdir(parents=True,exist_ok=True);assistant.screenshot(path=str(pathlib.Path(proof)/f'assistant-{width}.png'))
  count=len(search);prompt.fill('Find a song for my edit');assistant.get_by_role('button',name='Find with free AI').click()
  expect(assistant.get_by_role('alert')).to_contain_text('not songs or music tracks')
  assert len(chat)==2 and len(search)==count
  prompt.fill('Find a whoosh sound, cancel this')
  assistant.get_by_role('button',name='Find with free AI').click()
  page.wait_for_function("document.body.textContent.includes('Preparing search')",timeout=5000)
  assistant.get_by_role('button',name='Cancel',exact=True).click()
  for route in waiting:
   try:route.fulfill(status=200,content_type='application/x-ndjson',body=''.join(json.dumps(e)+'\n' for e in [{'type':'route','provider':'openrouter','modelId':'fixture/text:free','fallback':False},{'type':'delta','content':'{"kind":"audio","query":"stale"}'},{'type':'done','provider':'openrouter','modelId':'fixture/text','truncated':False}]))
   except Exception:pass
  page.wait_for_timeout(300);assert len(search)==count
  if not FIXTURE:expect(timeline.get_by_role('button',name='Select clip 1 local-proof.webm')).to_be_visible()
  assert not unexpected and not errors and page.url==initial_url,(unexpected,errors)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
  print(width,'actual asset assistant: full-width prompt',sizes,'verified free alias completion; screenshot fallback and direct smooth whoosh; music rejection, cancellation, preview/download bytes, no navigation or unsolicited calls',flush=True)
  ctx.close()
 b.close()
