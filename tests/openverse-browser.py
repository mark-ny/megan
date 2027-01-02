"""Chromium fixture: no real provider calls; synthetic image/audio fixture downloads only."""
import os,io,subprocess
from PIL import Image
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_TEST_ORIGIN','http://127.0.0.1:4152')
PNG=io.BytesIO();Image.new('RGB',(12,12),(56,100,155)).save(PNG,format='PNG');PNG=PNG.getvalue()
# A short nonmusical technical tone for native browser decoding.
MP3=subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=440:duration=1.5','-codec:a','libmp3lame','-f','mp3','pipe:1'],check=True,stdout=subprocess.PIPE).stdout
AUDIO_URL='https://cdn.freesound.org/previews/1/1234_999-hq.mp3'
IMAGE_URL='https://live.staticflickr.com/2/1234_12345678_o.png'
ID='f0bab639-c330-46fa-ac87-9a2c1f5a9708'
AUDIO={'id':ID,'kind':'audio','title':'Recorded engine rev','creator':'Fixture Recordist','source':'freesound','license':'cc0','licenseVersion':'1.0','licenseUrl':'https://creativecommons.org/publicdomain/zero/1.0/','sourceUrl':'https://freesound.org/people/fixture/sounds/1234','openverseUrl':'https://openverse.org/audio/'+ID,'credit':'Recorded engine rev by Fixture Recordist · CC0','durationMs':5100,'previewUrl':AUDIO_URL,'downloadUrl':AUDIO_URL,'downloadKind':'audio-preview'}
IMAGE={**AUDIO,'kind':'image','title':'Mountain landscape','source':'flickr','sourceUrl':'https://www.flickr.com/photos/fixture/1234','openverseUrl':'https://openverse.org/image/'+ID,'thumbnail':'https://api.openverse.org/v1/images/'+ID+'/thumb/','license':'by','licenseVersion':'4.0','licenseUrl':'https://creativecommons.org/licenses/by/4.0/','credit':'Mountain landscape by Fixture Recordist · CC BY 4.0'}
IMAGE.pop('durationMs');IMAGE.pop('previewUrl');IMAGE.update(downloadUrl=IMAGE_URL,downloadKind='image-original')
MODEL={'id':'google/veo-3.1-lite','name':'Veo Lite','durations':[4,6],'resolutions':['720p'],'ratios':['9:16','16:9'],'firstFrame':True,'requiresFrame':False,'audioToggle':True,'microDollarsPerSecond':{'720p':30000}}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 for width,location,signed in [(1440,'video',True),(390,'image',True),(320,'video',False)]:
  page=b.new_page(viewport={'width':width,'height':900});calls=[];external=[];errors=[]
  page.on('dialog',lambda dialog:dialog.accept())
  page.on('pageerror',lambda error:errors.append(str(error)))
  def route(r):
   u=r.request.url
   if u==BASE+'/api/account':r.fulfill(json={'configured':True,'user':{'id':'fixture-user','email':'f@example.invalid'} if signed else None,'keys':{'openrouter':False,'cloudflare':False,'tavily':False}})
   elif u==BASE+'/api/video/models':r.fulfill(json={'models':[MODEL]})
   elif u==BASE+'/api/image/models':r.fulfill(json={'models':[],'freeCount':0,'checkedAt':'2027-01-01T00:00:00Z'})
   elif u==BASE+'/api/assets/openverse':
    payload=r.request.post_data_json;calls.append(payload);assert set(payload)=={'kind','query','license'}
    if payload['query']=='limit test':r.fulfill(status=429,json={'error':'Openverse free search limit reached.'})
    else:r.fulfill(json={'results':[AUDIO if payload['kind']=='audio' else IMAGE],'remaining':'7'})
   elif u.startswith(BASE) or u.startswith('blob:'+BASE):r.continue_()
   elif u==AUDIO_URL:external.append(u);r.fulfill(status=200,body=MP3,headers={'Access-Control-Allow-Origin':'*','Content-Type':'audio/mpeg'})
   elif u in (IMAGE['thumbnail'],IMAGE_URL):external.append(u);r.fulfill(status=200,body=PNG,headers={'Access-Control-Allow-Origin':'*','Content-Type':'image/png'})
   else:external.append(u);r.abort()
  page.route('**/*',route);page.goto(BASE+'/'+location,wait_until='domcontentloaded',timeout=90000)
  if location=='video':
   page.get_by_role('heading',name='Video Studio.').wait_for();page.get_by_label('Describe the shot').fill('Preserve this draft')
   page.get_by_role('button',name='Find assets / SFX').click()
  else:page.get_by_role('button',name='Find free images & sound effects').click()
  page.get_by_role('heading',name='Find your next asset.').wait_for();assert not calls
  if not signed:
   page.get_by_label('Search sound effects').fill('engine');expect(page.get_by_role('button',name='Search assets')).to_be_disabled();expect(page.get_by_text('Sign in to search from Megan.')).to_be_visible();assert not calls
  else:
   if location=='video':
    page.get_by_label('Search sound effects').fill('car engine rev');page.get_by_role('button',name='Search assets').click();expect(page.get_by_role('heading',name='Recorded engine rev')).to_be_visible();expect(page.get_by_role('link',name='Listen at source')).to_have_attribute('href',AUDIO['sourceUrl']);expect(page.get_by_text('5.1s')).to_be_visible();assert len(calls)==1 and calls[0]=={'kind':'audio','query':'car engine rev','license':'cc0'}
    assert not external and not page.locator('audio').count()
    page.get_by_role('button',name='Load audio preview').click();audio=page.locator('audio')
    expect(audio).to_be_visible();assert audio.get_attribute('preload')=='none';assert audio.evaluate('(a)=>a.paused')
    assert external==[AUDIO_URL],external
    # Explicit user interaction begins playback of the synthetic blob.
    page.get_by_role('button',name='Play preview',exact=True).click()
    page.wait_for_timeout(800)
    assert audio.evaluate("(a)=>a.src.startsWith('blob:')")
    page.wait_for_function('document.querySelector("audio").currentTime > 0.1',timeout=5000)
    page.get_by_role('button',name='Generate video').click();expect(audio).to_have_count(0)
    page.get_by_role('button',name='Find assets / SFX').click();expect(page.get_by_role('button',name='Load audio preview')).to_be_visible()
    page.get_by_role('button',name='Download MP3 preview').click()
    with page.expect_download() as event:page.get_by_role('button',name='Confirm download').click()
    d=event.value;assert d.suggested_filename.endswith('-preview.mp3');assert d.path().read_bytes()==MP3
    assert external==[AUDIO_URL,AUDIO_URL]
    expect(page.get_by_text('Download started and saved to your device asset library',exact=False)).to_be_visible()
    page.get_by_role('button',name='Saved assets',exact=True).click()
    expect(page.get_by_role('heading',name='Recorded engine rev')).to_be_visible()
    with page.expect_download() as saved:page.get_by_role('button',name='Download again').click()
    assert saved.value.path().read_bytes()==MP3 and external==[AUDIO_URL,AUDIO_URL]
    page.get_by_role('button',name='Find assets',exact=True).click()
    page.get_by_text('Credit & usage').click();expect(page.get_by_text('Recorded engine rev by Fixture Recordist · CC0')).to_be_visible()
    page.get_by_role('button',name='Generate video').click();expect(page.get_by_label('Describe the shot')).to_have_value('Preserve this draft');page.get_by_role('button',name='Find assets / SFX').click();assert len(calls)==1
   else:
    page.get_by_label('Search images').fill('mountain');page.get_by_label('License filter').select_option('commercial');page.get_by_role('button',name='Search assets').click();expect(page.get_by_role('heading',name='Mountain landscape')).to_be_visible();expect(page.get_by_role('link',name='Open original')).to_have_attribute('href',IMAGE['sourceUrl']);assert calls[0]['license']=='commercial'
    img=page.get_by_role('img',name='Mountain landscape');img.scroll_into_view_if_needed();expect(img).to_be_visible();page.wait_for_function("document.querySelector('img[alt=\"Mountain landscape\"]').naturalWidth===12");assert img.get_attribute('loading')=='lazy'
    assert external==[IMAGE['thumbnail']],external
    page.get_by_role('button',name='Download image PNG').click()
    with page.expect_download() as event:page.get_by_role('button',name='Confirm download').click()
    d=event.value;assert d.suggested_filename.endswith('-image.png');assert d.path().read_bytes()==PNG
    assert external==[IMAGE['thumbnail'],IMAGE_URL],external
    expect(page.get_by_text('Download started and saved to your device asset library',exact=False)).to_be_visible()
    page.get_by_role('button',name='Saved assets',exact=True).click()
    expect(page.get_by_role('heading',name='Mountain landscape')).to_be_visible()
    with page.expect_download() as saved:page.get_by_role('button',name='Download again').click()
    assert saved.value.path().read_bytes()==PNG
    page.get_by_role('button',name='Find assets',exact=True).click()
    page.get_by_text('Credit & usage').click();expect(page.get_by_text('Credit the creator, link the license, and note any changes.')).to_be_visible()
    page.get_by_role('button',name='Real SFX').click();expect(page.get_by_label('Search sound effects')).to_have_value('');assert not page.get_by_role('heading',name='Mountain landscape').count()
   page.get_by_label('Search sound effects').fill('limit test');page.get_by_role('button',name='Search assets').click();expect(page.get_by_text('Openverse free search limit reached.',exact=False)).to_be_visible();assert len(calls)==2
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,'overflow')
  assert all(x in [AUDIO_URL,IMAGE_URL,IMAGE['thumbnail']] for x in external),external;assert not errors,errors
  print(width,location,'search, source attribution, no background requests, route and responsive checks passed',flush=True);page.close()
 b.close()
