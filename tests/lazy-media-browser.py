"""Actual local silent clips: poster-first scrub, viewport playback and motion controls."""
import os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_MEDIA_URL','http://127.0.0.1:4122')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 for w,h in [(1440,900),(390,844)]:
  mobile=w<768
  page=browser.new_page(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile)
  requests=[]
  def intercept(route):
   url=route.request.url
   if url.startswith(BASE):
    if '.mp4' in url:requests.append(url)
    route.continue_()
   else:route.abort()
  page.route('**/*',intercept)
  page.goto(BASE+'/')
  page.wait_for_function("document.querySelector('#hero img')?.complete&&document.querySelector('#hero img').naturalWidth>0")
  page.wait_for_timeout(750)
  assert len(requests)==0,requests
  assert page.locator('#hero video').count()==0
  if mobile:
   cdp=page.context.new_cdp_session(page)
   def touch(kind,x=None):
    cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[] if x is None else [{'x':x,'y':h*.45}]})
   touch('touchStart',w*.1);touch('touchMove',w*.25);touch('touchMove',w*.8);touch('touchEnd')
  else:
   page.mouse.move(w*.1,h*.45);page.mouse.move(w*.8,h*.45,steps=8)
  page.wait_for_function("document.querySelector('#hero video')?.readyState>=2&&document.querySelector('#hero video').currentTime>.1")
  assert len(set(requests))==1,requests
  assert ('hero-mobile.mp4' if mobile else '/hero.mp4') in requests[0]
  assert page.locator('#hero video').evaluate('v=>v.paused')
  for scene in ['cine','metrics','tech','footer']:
   node=page.locator('#'+scene) if scene!='footer' else page.locator('footer')
   node.scroll_into_view_if_needed()
   v=page.locator(f'.visual[data-scene="{scene}"] video')
   v.wait_for(state='attached')
   page.wait_for_function("scene=>{const v=document.querySelector('.visual[data-scene='+scene+'] video');return v&&v.readyState>=2&&!v.paused}",arg=scene)
   assert page.locator('#hero video').evaluate('v=>v.paused')
   assert v.evaluate('v=>v.muted')
  assert len(set(requests))==5
  page.close()
  print(f'{w}px: no initial video; pointer/touch activates scrub and all original scenes play on scroll',flush=True)
 page=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce')
 page.goto(BASE+'/')
 page.get_by_role('button',name='Resume motion').wait_for()
 page.wait_for_timeout(500)
 assert page.locator('video').count()==0
 assert page.locator('#hero img').evaluate('n=>n.complete&&n.naturalWidth>0')
 print('Reduced motion: poster only, no video loads',flush=True)
 browser.close()
