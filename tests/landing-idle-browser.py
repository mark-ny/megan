"""Measure idle animation work and verify visual interactions on the real landing page.
Run against a locally served production build, with no external requests or keys."""
import os, json
from playwright.sync_api import sync_playwright
BASE=os.environ['MEGAN_PERF_URL']
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 results=[]
 for w,h in [(1440,900),(390,844)]:
  ctx=browser.new_context(viewport={'width':w,'height':h})
  page=ctx.new_page()
  ctx.route('**/*',lambda route:route.continue_() if route.request.url.startswith(BASE) else route.abort())
  page.add_init_script("""window.__counts={raf:0,cineReads:0,cineWrites:0};const raf=window.requestAnimationFrame;window.requestAnimationFrame=function(cb){return raf.call(this,(t)=>{window.__counts.raf++;cb(t)})};const rect=Element.prototype.getBoundingClientRect;Element.prototype.getBoundingClientRect=function(){if(this.id==='cine')window.__counts.cineReads++;return rect.call(this)};""")
  page.goto(BASE+'/',wait_until='networkidle')
  page.wait_for_function("document.querySelector('#hero img')?.complete&&document.querySelector('#hero img').naturalWidth>0")
  page.evaluate("""() => { new MutationObserver(m=>{window.__counts.cineWrites+=m.length}).observe(document.querySelector('.cine-t'),{attributes:true,attributeFilter:['style']}) }""")
  def sample():
   page.evaluate("()=>window.__counts={raf:0,cineReads:0,cineWrites:0}")
   page.wait_for_timeout(2000)
   return page.evaluate("()=>({...window.__counts})")
  hero=sample()
  # A horizontal move still scrubs the original video, then becomes idle.
  page.mouse.move(w*.1,h*.5)
  page.mouse.move(w*.8,h*.5,steps=8)
  page.wait_for_function("document.querySelector('#hero video')?.currentTime>0.1")
  position=page.locator('#hero video').evaluate('v=>v.currentTime')
  page.locator('#cine').scroll_into_view_if_needed()
  page.wait_for_function("document.querySelector('#cine video')?.readyState>=2&&!document.querySelector('#cine video').paused")
  page.wait_for_timeout(2200)
  cine=sample()
  before=page.locator('.cine-t').evaluate('e=>e.style.transform')
  page.evaluate("window.scrollBy(0, 160)")
  page.wait_for_timeout(1500)
  after=page.locator('.cine-t').evaluate('e=>e.style.transform')
  assert before!=after,(before,after)
  # Require consecutive actual rendered frames with no writes. A wall-time
  # gap alone can be falsely quiet when a shared test machine stalls frames.
  # Baseline intentionally
  # runs an endless animation loop, so its counter sample uses fixed time.
  if os.getenv('MEGAN_EXPECT_IDLE')=='1':
   page.wait_for_function("()=>{const n=window.__counts.cineWrites;if(window.__lastWriteCount!==n){window.__lastWriteCount=n;window.__quietFrames=0;return false}return ++window.__quietFrames>=24}",polling="raf",timeout=60000)
  else:page.wait_for_timeout(12000)
  settled=sample()
  resources=page.evaluate("""()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/_next/')&&r.name.includes('.js')).map(r=>({size:r.decodedBodySize,url:r.name}))""")
  result={'viewport':w,'heroIdle':hero,'cineSettling':cine,'afterScrollIdle':settled,'heroSeek':position,'scrollTransform':[before,after],'jsBytes':sum(r['size'] for r in resources)}
  print(json.dumps(result),flush=True)
  if os.getenv('MEGAN_EXPECT_IDLE')=='1':
   # Browser/React may schedule a handful of unrelated frames, but the
   # section must no longer read geometry or write its styles while idle.
   assert cine['cineReads']==0,cine
   for counts in [hero,settled]:
    assert counts['raf']<=4 and counts['cineReads']==0 and counts['cineWrites']==0,counts
  results.append(result);ctx.close()
 # Original emergency procedural visual remains usable when the poster fails.
 ctx=browser.new_context(viewport={'width':390,'height':844},reduced_motion='reduce')
 page=ctx.new_page()
 page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(BASE) and '/hero.jpg' not in route.request.url else route.abort())
 page.goto(BASE+'/')
 page.wait_for_function("()=>{const c=document.querySelector('#hero canvas');return c&&c.width>0&&c.height>0&&c.getContext('2d').getImageData(195,400,1,1).data[3]===255}")
 assert page.locator('video').count()==0
 print('Failed hero poster: procedural renderer painted; reduced motion remains video-free.',flush=True)
 ctx.close()
 browser.close()
