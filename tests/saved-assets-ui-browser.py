"""Real React + Chromium fixture for shared saved-assets UI and external search contract."""
import os,io,pathlib,subprocess,tempfile
from PIL import Image
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
PNG=io.BytesIO();Image.new('RGB',(12,12),(18,64,92)).save(PNG,format='PNG');PNG=PNG.getvalue()
ID='f0bab639-c330-46fa-ac87-9a2c1f5a9708'
URL='https://live.staticflickr.com/2/1234_12345678_o.png'
ASSET={'id':ID,'kind':'image','title':'Fixture road scene','creator':'Fixture artist','source':'flickr','license':'cc0','licenseVersion':'1.0','licenseUrl':'https://creativecommons.org/publicdomain/zero/1.0/','sourceUrl':'https://www.flickr.com/photos/fixture/1234','openverseUrl':'https://openverse.org/image/'+ID,'credit':'Fixture road scene by Fixture artist','downloadUrl':URL,'downloadKind':'image-original'}
BASE='http://localhost:41236/'
with tempfile.TemporaryDirectory(dir=ROOT/'tests') as td,sync_playwright() as p:
 temp=pathlib.Path(td);entry=temp/'fixture.tsx';output=temp/'fixture.js'
 entry.write_text("""import React from 'react';
 import {createRoot} from 'react-dom/client';
 import Finder from '../../src/components/OpenverseAssetFinder';
 import type {ExternalAssetSearch} from '../../src/components/OpenverseAssetFinder';
 const root=createRoot(document.getElementById('root')!);
 (window as any).used=[];
 const onUse=async(file:File,asset:any)=>{(window as any).used.push({name:file.name,size:file.size,id:asset.id,bytes:Array.from(new Uint8Array(await file.arrayBuffer()))})};
 (window as any).mount=(accountId:string|null,request?:ExternalAssetSearch,active=true)=>root.render(<Finder accountId={accountId} initialKind="image" externalSearch={request} active={active} onUseAsset={onUse}/>);
 """)
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(entry),'--bundle','--platform=browser','--format=iife','--jsx=automatic',f'--outfile={output}'],check=True,cwd=ROOT)
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 width=int(os.getenv('MEGAN_FIXTURE_WIDTH','390'));ctx=b.new_context(viewport={'width':width,'height':844},accept_downloads=True)
 page=ctx.new_page();calls=[];external=[];errors=[];failure=[False];consent=[True];page.on('pageerror',lambda e:errors.append(str(e)))
 def dialog(d):d.accept() if consent[0] else d.dismiss()
 page.on('dialog',dialog)
 def route(r):
  if r.request.url==BASE:r.fulfill(body='<!doctype html><html><body style="margin:0;background:black"><div id="root"></div></body></html>',content_type='text/html')
  elif r.request.url==BASE+'api/assets/openverse':
   calls.append(r.request.post_data_json);r.fulfill(json={'results':[ASSET],'remaining':'3'})
  elif r.request.url==URL:
   external.append(URL)
   if failure[0]:r.fulfill(status=403,body='unavailable',headers={'Access-Control-Allow-Origin':'*','Content-Type':'text/plain'})
   else:r.fulfill(body=PNG,headers={'Access-Control-Allow-Origin':'*','Content-Type':'image/png'})
  else:errors.append('Unexpected network '+r.request.url);r.abort()
 page.route('**/*',route)
 def ready():
  page.goto(BASE);page.add_script_tag(path=str(output));page.add_style_tag(path=str(temp/'fixture.css'))
 def mount(account,request=None,active=True):
  page.evaluate('args=>window.mount(...args)',[account,request,active])
 def saved():
  page.get_by_role('button',name='Saved assets',exact=True).click()
  expect(page.get_by_role('heading',name='Saved assets',exact=True)).to_be_visible()
 ready();mount('alice');expect(page.get_by_role('heading',name='Find your next asset.')).to_be_visible()
 assert not calls and not external
 req={'requestId':'assistant-1','kind':'image','query':'road scene','license':'cc0'}
 mount('alice',req);expect(page.get_by_role('heading',name='Fixture road scene')).to_be_visible()
 assert calls==[{'kind':'image','query':'road scene','license':'cc0'}]
 mount('alice',req);expect(page.get_by_role('heading',name='Fixture road scene')).to_be_visible();assert len(calls)==1
 # Dismiss confirmation: no transfer; then simulate denied direct transfer and prove nothing saved.
 page.get_by_role('button',name='Download image PNG').click();page.get_by_role('button',name='Cancel transfer').click();assert not external
 failure[0]=True;page.get_by_role('button',name='Download image PNG').click();page.get_by_role('button',name='Confirm download').click();expect(page.get_by_text('source declined access',exact=False)).to_be_visible()
 saved();expect(page.get_by_text('No saved assets yet.',exact=False)).to_be_visible()
 page.get_by_role('button',name='Find assets',exact=True).click();failure[0]=False
 page.get_by_role('button',name='Download image PNG').click()
 with page.expect_download() as event:page.get_by_role('button',name='Confirm download').click()
 assert event.value.path().read_bytes()==PNG
 expect(page.get_by_text('Download started and saved to your device asset library',exact=False)).to_be_visible()
 saved();expect(page.get_by_role('heading',name='Fixture road scene')).to_be_visible()
 page.get_by_role('button',name='Preview saved file').click()
 image=page.get_by_role('img',name='Fixture road scene');expect(image).to_be_visible();page.wait_for_function("document.querySelector('img[alt=\"Fixture road scene\"]').naturalWidth===12")
 page.get_by_role('button',name='Use saved file').click()
 page.wait_for_function('window.used.length===1');assert page.evaluate('window.used[0].bytes')==list(PNG)
 page.get_by_text('Saved source & credit').click()
 expect(page.get_by_role('link',name='Verify original source')).to_have_attribute('href',ASSET['sourceUrl'])
 with page.expect_download() as again:page.get_by_role('button',name='Download again').click()
 assert again.value.path().read_bytes()==PNG and external==[URL,URL]
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 # Reload without initial external request; stored bytes persist. No re-download and no search.
 ready();mount('alice');saved();expect(page.get_by_role('heading',name='Fixture road scene')).to_be_visible()
 assert len(calls)==1 and external==[URL,URL]
 mount('bob');expect(page.get_by_role('heading',name='Find your next asset.')).to_be_visible()
 saved();expect(page.get_by_text('No saved assets yet.',exact=False)).to_be_visible()
 mount(None);saved();expect(page.get_by_text('separate guest-device library',exact=False)).to_be_visible()
 with page.expect_file_chooser() as chooser:page.get_by_role('button',name='Import local asset').click()
 chooser.value.set_files({'name':'local-fixture.png','mimeType':'image/png','buffer':PNG})
 expect(page.get_by_role('heading',name='local-fixture.png')).to_be_visible()
 mount('alice');saved();expect(page.get_by_role('heading',name='Fixture road scene')).to_be_visible();assert not page.get_by_role('heading',name='local-fixture.png').count()
 page.get_by_role('button',name='Remove saved asset').click();expect(page.get_by_text('No saved assets yet.',exact=False)).to_be_visible()
 assert not errors,errors
 print(f'{width}px real React/Chromium: one-shot assistant search; rights dismissal and denied transfer no save; exact saved preview, reuse, reload, download again, account/guest isolation and deletion passed. No real providers.')
 ctx.close();b.close()
