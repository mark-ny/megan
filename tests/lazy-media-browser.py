"""Real local silent video playback; confirm viewport-driven loading and pause."""
import os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_MEDIA_URL','http://127.0.0.1:4122')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 for w,h in [(1440,900),(390,844)]:
  page=browser.new_page(viewport={'width':w,'height':h})
  requests=[]
  def intercept(route):
   url=route.request.url
   if url.startswith(BASE):
    if '.mp4' in url:requests.append(url)
    route.continue_()
   else:route.abort()
  page.route('**/*',intercept)
  page.goto(BASE+'/')
  page.wait_for_function("document.querySelector('#hero video')?.readyState>=2")
  assert len(set(requests))==1,requests
  assert ('hero-mobile.mp4' if w==390 else '/hero.mp4') in requests[0]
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
  print(f'{w}px: one initial video; all original scenes load and play on scroll',flush=True)
 page=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce')
 page.goto(BASE+'/')
 page.get_by_role('button',name='Resume motion').wait_for()
 assert page.locator('video').count()==0
 assert page.locator('#hero img').evaluate('n=>n.complete&&n.naturalWidth>0')
 print('Reduced motion: poster only, no video loads',flush=True)
 browser.close()
