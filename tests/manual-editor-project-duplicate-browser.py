"""Native Chromium IndexedDB duplicate transaction regression. Generated media only.
Run only in granted browser QA slot: python tests/manual-editor-project-duplicate-browser.py.
"""
import os,pathlib,subprocess,tempfile
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
 bundle=pathlib.Path(td)/'storage.js'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(ROOT/'src/lib/manual-editor/storage.ts'),'--bundle','--platform=browser','--format=iife','--global-name=LocalStorageTest',f'--outfile={bundle}'],check=True,cwd=ROOT)
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 context=browser.new_context();page=context.new_page();unexpected=[]
 def route(r):
  if r.request.url=='http://localhost:41235/':r.fulfill(body='<html><body>device duplicate fixture</body></html>',content_type='text/html')
  else:unexpected.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto('http://localhost:41235/');page.add_script_tag(path=str(bundle))
 result=page.evaluate('''async ()=>{
 const api=window.LocalStorageTest, dbName='megan-manual-editor-local-v1';let tests=0;
 const req=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)});
 const complete=tx=>new Promise((yes,no)=>{tx.oncomplete=yes;tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error)});
 function eq(actual,expected,label){if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(label+': '+JSON.stringify(actual)+' != '+JSON.stringify(expected));tests++}
 async function rejects(fn,re,label){try{await fn();throw Error('Unexpected success')}catch(e){if(!re.test(String(e)))throw Error(label+': '+e);tests++}}
 const blob=new Blob([new Uint8Array([1,12,24,42])],{type:'video/mp4'});
 const media=['red','duplicateBytes'].map(id=>({meta:{id,name:id+'.mp4',durationMs:1500,width:320,height:180,mime:'video/mp4',size:blob.size},blob}));
 const project={version:1,name:'Named project',aspect:'1:1',clips:media.map((a,i)=>({id:'clip'+i,assetId:a.meta.id,inMs:100,outMs:1400,speed:1,volume:0.7})),captions:[{id:'text',text:'Independent title',startMs:0,endMs:1000}]};
 const initial=await api.saveLocalProject(null,project,media);
 const draft=await api.saveLocalRecovery(null,{...project,name:'Recovery guard'},media,null);
 const original=await api.loadLocalProject(null,initial.id);
 async function inspect(scope='guest'){
  const db=await req(indexedDB.open(dbName));try{
   const tx=db.transaction(['projectSlots','sourceRefs','sourceBlobs'],'readonly'),done=complete(tx);
   const [slots,refs,blobs]=await Promise.all(['projectSlots','sourceRefs','sourceBlobs'].map(x=>req(tx.objectStore(x).index('scope').getAll(scope))));await done;
   return {slots:slots.length,refs:refs.map(x=>x.count),blobs:blobs.length,bytes:blobs.reduce((n,x)=>n+x.blob.size,0)};
  }finally{db.close()}}
 eq(await inspect(),{slots:2,refs:[2],blobs:1,bytes:4},'duplicate content pointers dedup per slot');
 let reads=0,byteWrites=0;
 const arr=Blob.prototype.arrayBuffer,add=IDBObjectStore.prototype.add,put=IDBObjectStore.prototype.put;
 Blob.prototype.arrayBuffer=function(){reads++;return arr.call(this)};
 IDBObjectStore.prototype.add=function(...args){if(this.name==='sourceBlobs')byteWrites++;return add.apply(this,args)};
 IDBObjectStore.prototype.put=function(...args){if(this.name==='sourceBlobs')byteWrites++;return put.apply(this,args)};
 let copy;try{copy=await api.duplicateLocalProject(null,initial.id,initial.revision)}finally{Blob.prototype.arrayBuffer=arr;IDBObjectStore.prototype.add=add;IDBObjectStore.prototype.put=put}
 eq(reads,0,'no rehash or byte copying');eq(byteWrites,0,'no media byte writes');
 eq(copy.name,'Named project (copy)','copy name');eq(copy.revision,1,'independent initial revision');eq(copy.id!==initial.id,true,'independent ID');
 eq(await inspect(),{slots:3,refs:[3],blobs:1,bytes:4},'atomic reference increment once per unique byte blob');
 const copied=await api.loadLocalProject(null,copy.id);
 eq(copied.project,{...original.project,name:copy.name},'all saved timeline metadata copied');
 eq(copied.assets.map(x=>x.meta),original.assets.map(x=>x.meta),'asset metadata preserved');
 eq(await Promise.all(copied.assets.map(async a=>Array.from(new Uint8Array(await a.blob.arrayBuffer())))),[[1,12,24,42],[1,12,24,42]],'exact immutable bytes shared');
 eq((await api.loadLocalProject(null,initial.id)).summary,original.summary,'original metadata and revision unchanged');
 eq(await api.getLocalRecovery(null),draft,'recovery unaffected');
 await rejects(()=>api.duplicateLocalProject('other-account',initial.id,initial.revision),/changed in another/,'cross-scope duplicate blocked');
 await rejects(()=>api.duplicateLocalProject(null,initial.id,initial.revision+1),/changed in another/,'stale revision blocked');
 const beforeQuota=await inspect();
 IDBObjectStore.prototype.add=function(...args){if(this.name==='projectSlots')throw new DOMException('fixture full','QuotaExceededError');return add.apply(this,args)};
 try{await rejects(()=>api.duplicateLocalProject(null,initial.id,initial.revision),/quota is full/i,'quota failure surfaced')}finally{IDBObjectStore.prototype.add=add}
 eq(await inspect(),beforeQuota,'slot failure rolls back reference increments');
 const renamed=await api.saveLocalProject(null,{...copied.project,name:'Edited copy'},copied.assets,{id:copy.id,expectedRevision:copy.revision});
 eq(renamed.revision,2,'copy freely editable');eq((await api.loadLocalProject(null,initial.id)).project.name,'Named project','original independence');
 const [c1,c2,newDraft]=await Promise.all([api.duplicateLocalProject(null,initial.id,initial.revision),api.duplicateLocalProject(null,initial.id,initial.revision),api.saveLocalRecovery(null,{...project,name:'New recovery guard'},media,draft.revision)]);
 eq([c1.name,c2.name].sort(),['Named project (copy)','Named project (copy 2)'].sort(),'concurrent copies get unique names');
 eq(await api.getLocalRecovery(null),newDraft,'concurrent recovery write is preserved');
 eq((await api.loadLocalProject(null,c1.id)).project.name,c1.name,'copy derived from saved project not pending recovery');
 const fill1=await api.duplicateLocalProject(null,initial.id,initial.revision),fill2=await api.duplicateLocalProject(null,initial.id,initial.revision);
 eq((await api.listLocalProjects(null)).length,6,'six independent named slots');
 const beforeFull=await inspect();await rejects(()=>api.duplicateLocalProject(null,initial.id,initial.revision),/six saved projects/,'full library rejects copy');eq(await inspect(),beforeFull,'full library atomic');
 await api.deleteLocalProject(null,initial.id,initial.revision);
 eq((await api.loadLocalProject(null,copy.id)).project.name,'Edited copy','copy survives source project deletion');
 eq(await inspect(),{slots:6,refs:[6],blobs:1,bytes:4},'deletion retains shared bytes while any reference exists');
 eq(await api.getLocalRecovery(null),newDraft,'source deletion also preserves latest recovery');
 return {tests,copyId:copy.id,sourceId:initial.id};
 }''')
 page.reload();page.add_script_tag(path=str(bundle))
 assert page.evaluate('(id)=>LocalStorageTest.loadLocalProject(null,id).then(x=>x.project.name)',result['copyId'])=='Edited copy'
 assert page.evaluate('(id)=>LocalStorageTest.loadLocalProject(null,id)',result['sourceId']) is None
 assert not unexpected,unexpected
 print(f"{result['tests']+2} native IndexedDB assertions passed: atomic same-scope duplicate, exact bytes, no media rewrites, CAS, concurrent names, quota rollback, recovery, deletion and reopen.")
 context.close();browser.close()
