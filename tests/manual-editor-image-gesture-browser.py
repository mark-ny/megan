"""Real desktop pointer and narrow touch overlay gestures in React/CSS. No network."""
import os,pathlib,subprocess,tempfile,json
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 d=pathlib.Path(td);bundle=d/'fixture.js'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'tests/manual-editor-image-gesture-fixture.tsx'),'--bundle','--platform=browser','--format=iife',f'--outfile={bundle}'],check=True,cwd=ROOT)
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [1440,390]:
  touch=width<500;ctx=browser.new_context(viewport={'width':width,'height':760},has_touch=touch)
  page=ctx.new_page();cdp=ctx.new_cdp_session(page);errors=[];unexpected=[];page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   if r.request.url=='http://127.0.0.1:41329/':r.fulfill(body='<!doctype html><meta charset=utf-8><style>body{margin:0;background:#111;color:white}*{box-sizing:border-box}output{display:block;overflow-wrap:anywhere}</style><body><div id="fixture"></div></body>',content_type='text/html')
   else:unexpected.append(r.request.url);r.abort()
  page.route('**/*',route);page.goto('http://127.0.0.1:41329/');page.add_script_tag(path=str(bundle));page.add_style_tag(path=str(d/'fixture.css'))
  first=page.get_by_role('button',name='Select overlay 1 blue.png');expect(first).to_be_visible()
  def model():return json.loads(page.locator('#model').inner_text())
  def count():return int(page.locator('#history').inner_text())
  before=model()
  def drag(loc,ms,cancel=False):
   loc.scroll_into_view_if_needed();b=loc.bounding_box();row=loc.locator('..').bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2;delta=row['width']*ms/6000
   assert 0<x<width and 0<x+delta<width,(x,delta)
   if touch:
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    for q in range(1,7):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+delta*q/6,'y':y}]})
    cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel' if cancel else 'touchEnd','touchPoints':[]})
   else:
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+delta,y,steps=6)
    if cancel:page.keyboard.press('Escape')
    page.mouse.up()
   page.wait_for_timeout(100)
  def near(v,t):assert abs(v-t)<=45,(v,t)
  drag(first,500);after=model();near(after['overlays'][0]['startMs'],1500);near(after['overlays'][0]['endMs'],2500);assert count()==1
  drag(first,300,True);assert model()==after and count()==1
  end=page.get_by_role('button',name='Resize image end handle');drag(end,500);near(model()['overlays'][0]['endMs'],3000);assert count()==2
  start=page.get_by_role('button',name='Resize image start handle');drag(start,-300);near(model()['overlays'][0]['startMs'],1200);assert count()==3
  page.get_by_role('button',name='Undo',exact=True).click();near(model()['overlays'][0]['startMs'],1500);assert count()==2
  first.press('ArrowRight');near(model()['overlays'][0]['startMs'],1550)
  first.press('Shift+ArrowLeft');near(model()['overlays'][0]['startMs'],1050)
  first.press('Home');assert model()['overlays'][0]['startMs']==0
  first.press('End');assert model()['overlays'][0]['endMs']==6000
  start.press('End');assert model()['overlays'][0]['startMs']==5900
  end.press('Home');assert model()['overlays'][0]['endMs']==6000
  page.get_by_role('button',name='Fill video duration').click();o=model()['overlays'][0];assert o['startMs']==0 and o['endMs']==6000
  assert o['visual']==before['overlays'][0]['visual'] and o['assetId']==before['overlays'][0]['assetId']
  assert model()['overlays'][1]==before['overlays'][1] and model()['clips']==before['clips']
  page.get_by_role('button',name='Reset overlay transform').click();assert model()['overlays'][0]['visual']['rotation']==0
  page.get_by_role('button',name='Undo',exact=True).click();assert model()['overlays'][0]==o
  assert not errors and not unexpected and not page.locator('#error').inner_text(),(errors,unexpected)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),page.evaluate("[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth).map(e=>[e.tagName,e.className,e.getBoundingClientRect().right]).slice(0,20)")
  print(json.dumps({'width':width,'touch':touch,'move_resize_cancel_undo_keyboard_fill_reset':True,'source_visual_stack_preserved':True,'no_network_or_overflow':True}))
  ctx.close()
 browser.close()
