"""Mocked media credentials across two independent browser contexts; no provider calls."""
import os,base64,json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
BASE=os.environ['MEGAN_MEDIA_URL']
USER='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
CF_ID='b'*32
CF_TOKEN='synthetic_token_'+'X'*20
OR_KEY='sk-or-v1-'+'X'*32
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ8sAAAAASUVORK5CYII=')
MODEL={'id':'google/veo-3.1-lite','name':'Veo Lite','durations':[4,6,8],'resolutions':['720p','1080p'],'ratios':['9:16','16:9'],'firstFrame':True,'requiresFrame':False,'audioToggle':True,'microDollarsPerSecond':{'720p':30000,'1080p':50000}}
saved=False; generated=[]; quotes=[]
def setup(page):
 def route(r):
  global saved
  req=r.request;u=urlparse(req.url)
  if not req.url.startswith(BASE):return r.abort()
  status={'openrouter':saved,'google':False,'tavily':False,'cloudflare':saved}
  if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':USER,'email':'fixture@example.invalid'},'keys':status,'vaultAvailable':True})
  if u.path=='/api/account/connections':
   assert req.post_data_json=={'accountId':USER,'openrouter':OR_KEY,'cloudflare':{'accountId':CF_ID,'apiToken':CF_TOKEN}},req.post_data_json
   saved=True
   return r.fulfill(json={'keys':{'openrouter':True,'google':False,'tavily':False,'cloudflare':True}})
  if u.path=='/api/health':return r.fulfill(json={'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}})
  if u.path.startswith('/api/account/conversations'):return r.fulfill(json={'conversations':[]})
  if u.path=='/api/image/models':return r.fulfill(json={'checkedAt':'2026-12-30T00:00:00Z','freeCount':0,'models':[{'id':'example/image','name':'Example image','freeVariant':False,'ratios':['1:1']}]})
  if u.path=='/api/image/cloudflare':
   payload=req.post_data_json;generated.append(payload)
   assert payload=={'accountId':USER,'useSavedKey':True,'prompt':'A blue dot','confirmFreePlan':True,'confirmRemainingAllowance':True},payload
   return r.fulfill(body=PNG,content_type='image/png')
  if u.path=='/api/image/quote':
   payload=req.post_data_json;quotes.append(payload)
   assert 'apiKey' not in payload and 'accountId' not in payload
   return r.fulfill(json={'quoteId':'mock-hash','modelId':'example/image','ratio':'1:1','providerTag':'mock','providerName':'Mock','estimatedUsd':0.04,'resolution':'1K','free':False,'checkedAt':'2026-12-30T00:00:00Z'})
  if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
  if u.path=='/api/video/quote':
   payload=req.post_data_json;quotes.append(payload)
   assert payload['accountId']==USER and 'apiKey' not in payload
   return r.fulfill(json={'quote':'mock-quote','expiresAt':9999999999999,'model':'Veo Lite','estimatedCostUsd':.12,'duration':4,'resolution':'720p','aspectRatio':'9:16','referenceImage':False})
  if req.method not in ['GET','HEAD']:raise AssertionError('Unexpected mutating call: '+u.path)
  return r.continue_()
 page.route('**/*',route)
def no_secrets(page):
 storage=page.evaluate('JSON.stringify(sessionStorage)+JSON.stringify(localStorage)')
 for secret in [CF_ID,CF_TOKEN,OR_KEY]:assert secret not in storage
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 a=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');setup(a);a.goto(BASE+'/workspace?connections=1',wait_until='networkidle')
 a.get_by_label('OpenRouter',exact=True).fill(OR_KEY)
 a.get_by_label('Cloudflare Workers AI account ID',exact=True).fill(CF_ID)
 a.get_by_label('Cloudflare Workers AI token',exact=True).fill(CF_TOKEN)
 a.get_by_text('Save new keys to my account for all my devices',exact=False).click()
 a.get_by_role('button',name='Apply connections').click()
 a.get_by_text('Keys saved privately',exact=False).wait_for()
 assert saved and not generated and not quotes
 no_secrets(a);a.close()
 m=b.new_page(viewport={'width':390,'height':844},reduced_motion='reduce');setup(m);m.goto(BASE+'/image',wait_until='domcontentloaded')
 m.get_by_label('Use my saved Cloudflare connection').wait_for();assert m.get_by_label('Use my saved Cloudflare connection').is_checked()
 assert m.get_by_label('Workers AI API token').count()==0
 m.get_by_placeholder('A cinematic architectural concept, glass and concrete, soft morning light…').fill('A blue dot')
 assert m.get_by_role('button',name='Generate with FLUX').is_disabled()
 m.get_by_text('I checked that this is a Workers Free account').click()
 assert m.get_by_role('button',name='Generate with FLUX').is_disabled()
 m.get_by_text("I checked today's remaining allowance").click()
 m.get_by_role('button',name='Generate with FLUX').click();m.get_by_alt_text('Generated image preview').wait_for()
 assert len(generated)==1 and m.get_by_role('button',name='Generate with FLUX').is_disabled()
 no_secrets(m);m.get_by_role('button',name='OpenRouter').click()
 m.get_by_label('Use my saved OpenRouter key').wait_for();assert m.get_by_label('Use my saved OpenRouter key').is_checked()
 m.get_by_role('button',name='Show paid models').click();m.get_by_label('Image model').select_option('example/image');m.get_by_role('button',name='Check one-image quote').click()
 m.get_by_role('button',name='Generate one image').wait_for();assert m.get_by_role('button',name='Generate one image').is_disabled()
 m.goto(BASE+'/video',wait_until='domcontentloaded');m.get_by_label('Use my encrypted saved OpenRouter key').wait_for();assert m.get_by_label('Use my encrypted saved OpenRouter key').is_checked()
 m.get_by_label('Describe the shot').fill('A paper boat')
 m.get_by_role('button',name='Review generation cost').click()
 m.get_by_role('button',name='Confirm paid generation').wait_for();assert m.get_by_role('button',name='Confirm paid generation').is_disabled()
 no_secrets(m);assert len(quotes)==2 and len(generated)==1
 b.close()
 print('PASS: Connections saved Cloudflare and OpenRouter once; second device both studios use saved key without returning it, fresh Cloudflare confirmation, paid generation not dispatched.')
