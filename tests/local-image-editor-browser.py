"""Test local image editor actual React UI, native Canvas2D, Blob export and
IndexedDB owner scope. Only generated original colored geometry."""
import base64,contextlib,hashlib,http.server,json,os,subprocess,tempfile,threading
from pathlib import Path
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='megan-image-ui-') as folder:
 work=Path(folder);source=work/'source.png'
 card=Image.new('RGB',(320,240),'#28dd40');draw=ImageDraw.Draw(card);draw.rectangle((0,0,105,239),fill='#e82335');draw.rectangle((215,0,319,239),fill='#2649e8');draw.rectangle((120,25,180,42),fill='#ffffff');card.save(source)
 digest=hashlib.sha256(source.read_bytes()).hexdigest()
 entry=ROOT/'tests'/'.local-image-editor-fixture.tsx'
 entry.write_text('''import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
 import LocalImageEditor from '../src/app/image/LocalImageEditor';
 const generated=new Blob([Uint8Array.from(atob('''+json.dumps(base64.b64encode(source.read_bytes()).decode())+'''),c=>c.charCodeAt(0))],{type:'image/png'});
 function App(){const [owner,setOwner]=useState('owner-a');return <><button onClick={()=>setOwner('owner-a')}>Owner A</button><button onClick={()=>setOwner('owner-b')}>Owner B</button><LocalImageEditor key={owner} owner={owner} generated={{blob:generated,name:'Generated card'}} onGenerate={()=>{}}/></>}
 createRoot(document.getElementById('root')!).render(<App/>);''')
 try:
  subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(entry),'--bundle','--jsx=automatic','--format=iife','--target=chrome110','--outfile='+str(work/'bundle.js')],cwd=ROOT,check=True)
 finally:entry.unlink(missing_ok=True)
 (work/'index.html').write_text('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:13px monospace;margin:12px;background:#080808;color:white}</style><link rel="stylesheet" href="/bundle.css"><div id="root"></div><script src="/bundle.js"></script>')
 class Handler(http.server.SimpleHTTPRequestHandler):
  def __init__(self,*a,**k):super().__init__(*a,directory=work,**k)
  def log_message(self,*args):pass
 server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
 threading.Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}/'
 evidence={}
 def pixel(page,x,y):return page.locator('canvas').evaluate('(c,xy)=>[...c.getContext("2d").getImageData(...xy,1,1).data]',[x,y])
 def value(page,label):return float(page.get_by_role('slider',name=label,exact=True).input_value())
 def drag(page,loc,dx,dy):
  b=loc.bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2;page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+dx,y+dy,steps=6);page.mouse.up()
 def slider(page,label,v):
  locator=page.get_by_role('slider',name=label,exact=True)
  locator.evaluate('(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,String(v));el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}',v)
  page.wait_for_function('([label,v])=>Number([...document.querySelectorAll("input[type=range]")].find(x=>x.getAttribute("aria-label")===label).value)===v',arg=[label,v])
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  page=browser.new_page(viewport={'width':1170,'height':940},accept_downloads=True);outside=[];errors=[]
  page.on('pageerror',lambda error:errors.append(str(error)))
  page.route('http**/*',lambda r:r.continue_() if r.request.url.startswith(url) else (outside.append(r.request.url),r.abort()))
  page.goto(url)
  page.get_by_label('Import local image').set_input_files(str(source))
  page.get_by_text('Image ready.',exact=False).wait_for()
  canvas=page.locator('canvas');canvas.wait_for()
  before=pixel(page,160,120);assert before[1]>190,before
  stage=page.get_by_label('Image canvas. Drag to reposition;',exact=False)
  box=stage.bounding_box();drag(page,stage,box['width']*.28,0)
  moved=value(page,'Horizontal position');assert .26<moved<.30,moved
  after=pixel(page,160,120);assert after[0]>190 and after[1]<90,after
  page.get_by_role('button',name='↶ Undo').click();assert value(page,'Horizontal position')==0
  page.get_by_role('button',name='↷ Redo').click();assert abs(value(page,'Horizontal position')-moved)<.011
  resize=page.get_by_role('button',name='Resize image handle');drag(page,resize,30,30);scaled=value(page,'Scale');assert scaled>1,scaled
  rotation=page.get_by_role('button',name='Rotate image handle');drag(page,rotation,42,8);angle=value(page,'Rotation');assert abs(angle)>5,angle;rotation.focus();rotation.press('ArrowRight');assert abs(value(page,'Rotation')-angle-5)<1.1
  # Reset then set output crop and actual color/transparency; export uses same graph.
  page.get_by_role('button',name='Reset adjustments').click()
  page.get_by_label('Custom canvas width').fill('360');page.get_by_label('Custom canvas height').fill('240');page.get_by_role('button',name='Apply size').click()
  page.get_by_label('Framing').select_option('cover')
  slider(page,'Opacity',.5);slider(page,'Brightness',.5)
  page.wait_for_timeout(120)
  sampled=pixel(page,180,120);assert 45<sampled[1]<135 and 115<sampled[3]<140,sampled
  page.get_by_role('button',name='Save device draft').click();page.get_by_text('Draft saved on this browser',exact=False).wait_for()
  with page.expect_download() as d:page.get_by_role('button',name='Download edited image').click()
  png=work/'edited.png';d.value.save_as(png)
  image=Image.open(png).convert('RGBA');assert image.size==(360,240);actual=list(image.getpixel((180,120)));assert all(abs(a-b)<=2 for a,b in zip(actual,sampled)),(actual,sampled)
  page.get_by_label('Format').select_option('image/jpeg')
  with page.expect_download() as d:page.get_by_role('button',name='Download edited image').click()
  jpg=work/'edited.jpg';d.value.save_as(jpg);assert Image.open(jpg).size==(360,240);jpegPixel=Image.open(jpg).convert('RGB').getpixel((180,120));assert jpegPixel[1]>sampled[1]
  page.reload();page.get_by_role('button',name='Open device draft').click();page.get_by_text('Device draft reopened.').wait_for();assert pixel(page,180,120)==sampled
  page.get_by_role('button',name='Owner B').click();page.get_by_role('button',name='Open device draft').click();page.get_by_text('No saved image edit on this device.').wait_for();assert page.locator('canvas').count()==0
  page.get_by_role('button',name='Owner A').click();page.get_by_role('button',name='Open device draft').click();page.get_by_text('Device draft reopened.').wait_for();assert value(page,'Opacity')==.5 and value(page,'Brightness')==.5
  assert pixel(page,180,120)==sampled
  page.get_by_role('button',name='Use current generated image').click();page.get_by_text('Image ready.',exact=False).wait_for();assert value(page,'Opacity')==1
  assert pixel(page,160,120)==before
  evidence['desktop']={'original':before,'dragged':after,'x':moved,'scale':scaled,'rotationDrag':angle,'exportPreview':sampled,'exportPNG':actual,'jpeg':jpegPixel,'ownerIsolation':True,'generatedImageUse':True}
  # Real touch dispatch on mobile viewport in a separate browser context.
  mobile=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1)
  mobile.route('http**/*',lambda r:r.continue_() if r.request.url.startswith(url) else (outside.append(r.request.url),r.abort()))
  mobile.goto(url);mobile.get_by_label('Import local image').set_input_files(str(source));mobile.get_by_text('Image ready.',exact=False).wait_for()
  target=mobile.get_by_label('Image canvas. Drag to reposition;',exact=False);target.scroll_into_view_if_needed();b=target.bounding_box()
  cdp=mobile.context.new_cdp_session(mobile);x=b['x']+b['width']/2;y=b['y']+b['height']/2
  cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
  cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+b['width']*.2,'y':y}]})
  cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
  mobile.wait_for_timeout(180)
  assert .15<value(mobile,'Horizontal position')<.25,value(mobile,'Horizontal position')
  assert mobile.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  evidence['mobile']={'touchX':value(mobile,'Horizontal position'),'noHorizontalPageOverflow':True}
  assert not errors,errors;assert not outside,outside
  browser.close()
 server.shutdown();assert hashlib.sha256(source.read_bytes()).hexdigest()==digest
 evidence.update(zeroExternalRequests=True,sourceUnchanged=True)
 print(json.dumps(evidence,indent=2))
 if os.getenv('MEGAN_IMAGE_PROOF_DIR'):
  out=Path(os.environ['MEGAN_IMAGE_PROOF_DIR']);out.mkdir(parents=True,exist_ok=True);(out/'image-editor-native.json').write_text(json.dumps(evidence,indent=2)+'\n');(out/'edited.png').write_bytes(png.read_bytes());(out/'edited.jpg').write_bytes(jpg.read_bytes())
