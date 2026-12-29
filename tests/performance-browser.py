import os,json,statistics,time
from playwright.sync_api import sync_playwright
base=os.environ['MEGAN_PERF_URL'];runs=int(os.environ.get('MEGAN_PERF_RUNS','3'))
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',headless=True,args=['--no-sandbox'])
 for path in ['/', '/workspace']:
  stats=[]
  for i in range(runs):
   ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1)
   page=ctx.new_page();media=[]
   page.add_init_script("""window.__lcp=0;new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true});""")
   def intercept(route):
    u=route.request.url
    if route.request.resource_type=='media' or '.mp4' in u:
     media.append(u);route.abort()
    elif u.startswith(base):route.continue_()
    else:route.abort()
   ctx.route('**/*',intercept)
   cdp=ctx.new_cdp_session(page)
   cdp.send('Network.enable')
   cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':80,'downloadThroughput':200000,'uploadThroughput':100000})
   cdp.send('Emulation.setCPUThrottlingRate',{'rate':4})
   page.goto(base+path,wait_until='domcontentloaded',timeout=60000)
   if path=='/':page.locator('nav').wait_for(state='visible')
   else:page.get_by_role('button',name='Connect API key',exact=True).wait_for()
   page.wait_for_timeout(2500)
   d=page.evaluate("""() => {const resources=performance.getEntriesByType('resource');let scripts=resources.filter(r=>r.name.includes('.js')&&r.name.includes('/_next/'));return {jsKiB:Math.round(scripts.reduce((n,r)=>n+r.decodedBodySize,0)/1024),scripts:scripts.length,dcl:Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),lcp:Math.round(window.__lcp),api:resources.filter(r=>r.name.includes('/api/')).length}}""")
   d['media']=len(set(media));stats.append(d);ctx.close()
  print(path,json.dumps({'median':{k:statistics.median(s[k] for s in stats) for k in stats[0]},'runs':stats}),flush=True)
 browser.close()
