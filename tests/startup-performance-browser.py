"""Reproducible local production startup/resource observations, not a Lighthouse score.
Run against a local Next production server. No real keys or model calls.
For the candidate build set MEGAN_EXPECT_POSTER_FIRST=1; omit it for baseline."""
import json, os, time
from playwright.sync_api import sync_playwright
BASE=os.environ['MEGAN_PERF_URL'].rstrip('/')
EXPECTED=os.getenv('MEGAN_EXPECT_POSTER_FIRST')=='1'
assert BASE.startswith(('http://127.0.0.1:', 'http://localhost:')), BASE

def timing(page):
 return page.evaluate("""() => {
  const groups={}; const items=performance.getEntriesByType('resource').filter(x=>x.name.startsWith(location.origin));
  for(const r of items){const k=r.name.includes('.mp4')?'video':r.name.includes('.js')?'js':r.name.includes('.css')?'css':r.name.includes('.woff')?'font':r.name.includes('/api/')?'api':'other';const group=groups[k]??={requests:0,transfer:0,decoded:0};group.requests++;group.transfer+=r.transferSize;group.decoded+=r.decodedBodySize;}
  const nav=performance.getEntriesByType('navigation')[0];
  return {groups,api:items.filter(x=>x.name.includes('/api/')).map(x=>new URL(x.name).pathname),video:items.filter(x=>x.name.includes('.mp4')).map(x=>new URL(x.name).pathname),timeOrigin:performance.timeOrigin,dcl:nav?.domContentLoadedEventEnd,paint:performance.getEntriesByType('paint').map(x=>({name:x.name,ms:x.startTime}))}
 }""")

def context(browser,w,h):
 ctx=browser.new_context(viewport={'width':w,'height':h})
 page=ctx.new_page()
 cdp=ctx.new_cdp_session(page);cdp.send('Network.enable');cdp.send('Network.setBlockedURLs',{'urls':['https://*']})
 return ctx,page

def collect(page,width,label,start,errors):
 ready=round((time.monotonic()-start)*1000)
 page.wait_for_timeout(3000)
 result={'width':width,'label':label,'readyMs':ready,**timing(page),'pageErrors':errors[:]}
 print(json.dumps(result),flush=True)
 assert not errors,errors
 return result

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'])
 for w,h in [(1440,900),(390,844)]:
  ctx,page=context(browser,w,h); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
  start=time.monotonic();page.goto(BASE+'/',wait_until='domcontentloaded')
  page.locator('#hero img,#hero video').first.wait_for(state='attached')
  landing=collect(page,w,'landing-cold',start,errors)
  if EXPECTED:
   assert not landing['video'],landing
   assert page.locator('#hero img').evaluate('i=>i.complete&&i.naturalWidth>0')
  initial_origin=landing['timeOrigin']
  page.evaluate('performance.clearResourceTimings()')
  start=time.monotonic();page.get_by_role('link',name='Open Workspace',exact=True).click()
  page.get_by_role('textbox',name='Message Megan').wait_for(state='visible')
  opened=collect(page,w,'landing-to-workspace',start,errors)
  if EXPECTED:assert opened['timeOrigin']==initial_origin,'Expected in-app route transition, not a full document reload'
  ctx.close()
  ctx,page=context(browser,w,h);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  start=time.monotonic();page.goto(BASE+'/workspace',wait_until='domcontentloaded')
  page.get_by_role('textbox',name='Message Megan').wait_for(state='visible')
  cold=collect(page,w,'workspace-direct-cold',start,errors)
  start=time.monotonic();page.reload(wait_until='domcontentloaded')
  page.get_by_role('textbox',name='Message Megan').wait_for(state='visible')
  warm=collect(page,w,'workspace-direct-warm',start,errors)
  assert cold['api'].count('/api/account')==1 and cold['api'].count('/api/health')==1,cold
  ctx.close()
 browser.close()
