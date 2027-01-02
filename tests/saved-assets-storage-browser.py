"""Real Chromium IndexedDB storage test, no provider calls or actual third-party media."""
import os,pathlib,subprocess,tempfile
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 bundle=pathlib.Path(td)/'assets.js'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'src/lib/openverse/saved-assets.ts'),'--bundle','--platform=browser','--format=iife','--global-name=SavedTest',f'--outfile={bundle}'],check=True,cwd=ROOT)
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 page=b.new_page();unexpected=[]
 def route(r):
  if r.request.url=='http://localhost:41235/':r.fulfill(body='<!doctype html><html><body>asset fixture</body></html>',content_type='text/html')
  else:unexpected.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto('http://localhost:41235/');page.add_script_tag(path=str(bundle))
 result=page.evaluate('''async()=>{
 const api=SavedTest, png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]), snd=new Uint8Array([79,103,103,83,0,1,2]), uuid='f0bab639-c330-46fa-ac87-9a2c1f5a9708';
 const photoURL='https://live.staticflickr.com/2/1234_12345678_o.png',soundURL='https://cdn.freesound.org/previews/1/1234_999-hq.ogg';
 const shared={id:uuid,title:'Synthetic fixture',creator:'Authored by fixture',license:'cc0',licenseVersion:'1.0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/',credit:'Fixture source credit'};
 const image={...shared,kind:'image',source:'flickr',sourceUrl:'https://www.flickr.com/photos/fixture/1234',openverseUrl:'https://openverse.org/image/'+uuid,downloadUrl:photoURL,downloadKind:'image-original'};
 const audio={...shared,kind:'audio',source:'freesound',sourceUrl:'https://freesound.org/people/fixture/sounds/1234',openverseUrl:'https://openverse.org/audio/'+uuid,downloadUrl:soundURL,downloadKind:'audio-preview',durationMs:1000};
 const ip={url:photoURL,kind:'image-original',mime:'image/png',extension:'png'},sp={url:soundURL,kind:'audio-preview',mime:'audio/ogg',extension:'ogg'};
 const blob=new Blob([png],{type:'image/png'}),ogg=new Blob([snd],{type:'audio/ogg'});
 let checks=0;function eq(a,b,msg){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(msg+': '+JSON.stringify(a)+' != '+JSON.stringify(b));checks++}
 async function rejects(fn,re,msg){try{await fn();throw Error('unexpected success')}catch(e){if(!re.test(String(e)))throw Error(msg+': '+e);checks++}}
 const first=await api.saveDownloadedAsset('alice',image,ip,blob);eq(first.id,'remote:image:'+uuid,'canonical key');
 const second=await api.saveDownloadedAsset('alice',image,ip,blob);eq(second,first,'source dedup');
 const sound=await api.saveDownloadedAsset('alice',audio,sp,ogg);eq(sound.previewOnly,true,'preview distinction');
 eq((await api.listSavedAssets('alice')).length,2,'type-specific IDs');
 eq((await api.readSavedAsset('alice',first.id)).asset.license,'cc0','license preserved');
 eq(Array.from(new Uint8Array(await (await api.readSavedAsset('alice',first.id)).file.arrayBuffer())),Array.from(png),'exact image bytes');
 eq(Array.from(new Uint8Array(await (await api.readSavedAsset('alice',sound.id)).file.arrayBuffer())),Array.from(snd),'exact SFX bytes');
 eq(await api.readSavedAsset('bob',first.id),null,'other scope denied');
 eq(await api.listSavedAssets(null),[],'guest isolated');
 await api.removeSavedAsset('bob',first.id);eq((await api.listSavedAssets('alice')).length,2,'other account removal isolated');
 await rejects(()=>api.saveDownloadedAsset('alice',{...image,license:'by',licenseVersion:'4.0'},ip,blob),/license metadata/,'license mismatch');
 await rejects(()=>api.saveDownloadedAsset('alice',{...image,sourceUrl:'https://www.flickr.com/photos/fixture/9876'},ip,blob),/license metadata/,'source mismatch');
 await rejects(()=>api.saveDownloadedAsset('alice',image,ip,new Blob(['bogus'],{type:'image/png'})),/bytes do not match/,'signature rejected');
 await rejects(()=>api.saveDownloadedAsset('alice',image,ip,new Blob([png,8],{type:'image/png'})),/source changed/,'changed bytes do not replace');
 const aborted=new AbortController();aborted.abort();
 await rejects(()=>api.saveDownloadedAsset('bob',image,ip,blob,aborted.signal),/cancelled/,'cancelled save not added');
 eq(await api.listSavedAssets('bob'),[],'cancel left no data');
 const local=await api.importSavedAsset(null,new File([png],'my picture.png',{type:'image/png'}));
 const duplicate=await api.importSavedAsset(null,new File([png],'renamed.png',{type:'image/png'}));
 eq(local,duplicate,'local digest dedup');
 eq(local.license,'user-provided','local license attribution');
 await rejects(()=>api.importSavedAsset(null,new File(['bad'],'evil.svg',{type:'image/svg+xml'})),/supported/,'reject SVG');
 await rejects(()=>api.importSavedAsset(null,new File([new Uint8Array(25*1024*1024+1)],'huge.png',{type:'image/png'})),/size/,'file cap before hashing');
 // Abort within the actual IndexedDB write; atomic metadata + bytes rollback.
 const original=IDBObjectStore.prototype.put;
 IDBObjectStore.prototype.put=function(...args){if(this.name==='media')throw new DOMException('Fixture full','QuotaExceededError');return original.apply(this,args)};
 try{await rejects(()=>api.saveDownloadedAsset('bob',image,ip,blob),/storage is full/,'quota message')}finally{IDBObjectStore.prototype.put=original}
 eq(await api.listSavedAssets('bob'),[],'quota rollback no metadata');
 const controller=new AbortController();
 IDBObjectStore.prototype.put=function(...args){const result=original.apply(this,args);if(this.name==='metadata')controller.abort();return result};
 try{await rejects(()=>api.saveDownloadedAsset('bob',image,ip,blob,controller.signal),/cancelled/,'cancellation inside transaction')}finally{IDBObjectStore.prototype.put=original}
 eq(await api.listSavedAssets('bob'),[],'cancel rollback no metadata');
 // Simulate tampering with bytes; retrieval requires the exact stored digest.
 const req=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)});
 const db=await req(indexedDB.open('megan-private-assets-local-v1'));const tx=db.transaction('media','readwrite');
 const done=new Promise((yes,no)=>{tx.oncomplete=yes;tx.onerror=no;tx.onabort=no});tx.objectStore('media').put({scope:'account:alice',id:first.id,blob:new Blob([new Uint8Array([137,80,78,71,13,10,26,10,4,5,6])],{type:'image/png'})});await done;db.close();
 await rejects(()=>api.readSavedAsset('alice',first.id),/bytes changed/,'tampered bytes blocked');
 await api.removeSavedAsset('alice',first.id);eq(await api.readSavedAsset('alice',first.id),null,'remove clears record');
 eq((await api.listSavedAssets('alice')).length,1,'unrelated asset persists');
 return {checks,id:sound.id,local:local.id}
 }''')
 page.reload();page.add_script_tag(path=str(bundle))
 assert page.evaluate('(id)=>SavedTest.readSavedAsset("alice",id).then(x=>x.file.size)',result['id'])==7
 assert page.evaluate('(id)=>SavedTest.readSavedAsset(null,id).then(x=>x.file.size)',result['local'])==11
 assert not unexpected,unexpected
 print(f"{result['checks']+2} real Chromium IndexedDB assertions passed: exact bytes, dedup, attribution, account isolation, cancellation, quota rollback, tamper rejection, delete and reload. No external network.")
 b.close()
