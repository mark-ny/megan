"""Actual /image route manual editing in guest and account flow. Synthetic image only."""
import os,tempfile,pathlib,hashlib
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_TEST_ORIGIN','http://127.0.0.1:4261')
with tempfile.TemporaryDirectory() as folder,sync_playwright() as p:
 root=pathlib.Path(folder);src=root/'source.png'
 im=Image.new('RGB',(320,240),'#36d34b');ImageDraw.Draw(im).rectangle((0,0,105,239),fill='#d42c39');im.save(src)
 original=hashlib.sha256(src.read_bytes()).hexdigest()
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [1440,390]:
  page=browser.new_page(viewport={'width':width,'height':850},accept_downloads=True,reduced_motion='reduce')
  errors=[];external=[];page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   url=r.request.url
   if not url.startswith(BASE):external.append(url);return r.abort()
   if '/api/account' in url:return r.fulfill(json={'configured':True,'user':{'id':'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa','email':'synthetic@example.invalid'},'keys':{'cloudflare':False}})
   if '/api/image/models' in url:return r.fulfill(json={'models':[],'freeCount':0})
   if '/api/' in url:return r.fulfill(json={'items':[],'models':[]})
   return r.continue_()
  page.route('http**/*',route);page.goto(BASE+'/image',wait_until='domcontentloaded')
  expect(page.get_by_role('heading',name='Image Studio.')).to_be_visible()
  page.get_by_role('button',name='Manual edit',exact=True).click()
  page.get_by_label('Import local image').set_input_files(str(src))
  expect(page.get_by_text('Image ready.',exact=False)).to_be_visible(timeout=20000)
  canvas=page.locator('canvas');expect(canvas).to_be_visible()
  pixel=canvas.evaluate('(c)=>[...c.getContext("2d").getImageData(160,120,1,1).data]')
  assert pixel[1]>190,pixel
  position=page.get_by_role('slider',name='Horizontal position',exact=True)
  position.evaluate("(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}",.28)
  expect(position).to_have_value('0.28')
  page.wait_for_function("document.querySelector('canvas').getContext('2d').getImageData(160,120,1,1).data[0]>180")
  page.get_by_role('button',name='Save device draft').click();expect(page.get_by_text('Draft saved on this browser',exact=False)).to_be_visible()
  with page.expect_download() as d:page.get_by_role('button',name='Download edited image').click()
  export=root/f'out-{width}.png';d.value.save_as(export);assert list(Image.open(export).convert('RGBA').getpixel((160,120)))[:2]==[212,44]
  page.reload();page.get_by_role('button',name='Manual edit',exact=True).click();page.get_by_role('button',name='Open device draft').click();expect(page.get_by_text('Device draft reopened.')).to_be_visible()
  expect(page.get_by_role('slider',name='Horizontal position',exact=True)).to_have_value('0.28')
  assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
  assert not errors and not external,(errors,external)
  assert hashlib.sha256(src.read_bytes()).hexdigest()==original
  print(f'{width}: actual Image Studio route, local image, rendered frame, download, account draft reopen, no overflow or external requests PASS')
  page.close()
 browser.close()
