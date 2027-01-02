"""Actual local image/audio import and mixed-media IndexedDB project/recovery
round-trip. All sources synthetic/non-musical; no model calls or network."""
import os,pathlib,subprocess,tempfile,base64
from playwright.sync_api import sync_playwright
from PIL import Image
ROOT=pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 d=pathlib.Path(tmp)
 entry=d/'entry.ts'
 entry.write_text('\n'.join(f'export * from {str(ROOT / "src/lib/manual-editor" / path)!r};' for path in ('timeline.ts','media.ts','storage.ts')))
 bundle=d/'fixture.js'
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(entry),'--bundle','--platform=browser','--format=iife','--global-name=TrackModel',f'--outfile={bundle}'],check=True,cwd=ROOT)
 vp=d/'base.webm'
 subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=blue:s=160x90:r=24:d=2','-c:v','libvpx','-threads','1','-pix_fmt','yuv420p',str(vp)],check=True)
 mp3=d/'sfx.mp3';ogg=d/'sfx.ogg'
 for path,codec in [(mp3,'libmp3lame'),(ogg,'libvorbis')]:
  subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','anoisesrc=color=pink:duration=2:sample_rate=48000','-c:a',codec,str(path)],check=True)
 apng=d/'animated.png';webp=d/'animated.webp'
 frames=[Image.new('RGB',(64,36),'red'),Image.new('RGB',(64,36),'green')]
 frames[0].save(apng,save_all=True,append_images=frames[1:],duration=100,loop=0)
 frames[0].save(webp,save_all=True,append_images=frames[1:],duration=100,loop=0)

 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 ctx=browser.new_context();page=ctx.new_page();unexpected=[]
 base='http://localhost:41236/'
 def route(r):
  if r.request.url==base:r.fulfill(body='<!doctype html><html><body>Local native media fixture</body></html>',content_type='text/html')
  else:unexpected.append(r.request.url);r.abort()
 page.route('**/*',route);page.goto(base);page.add_script_tag(path=str(bundle))
 outcome=page.evaluate('''async input=>{
 const api=window.TrackModel;let assertions=0;
 const ok=(yes,label)=>{if(!yes)throw Error(label);assertions++};
 const eq=(a,b,label)=>ok(JSON.stringify(a)===JSON.stringify(b),label+': '+JSON.stringify(a)+' != '+JSON.stringify(b));
 const rejects=async(fn,re,label)=>{try{await fn();throw Error('unexpected success')}catch(e){ok(re.test(String(e)),label+': '+String(e))}};
 const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
 const frame=document.createElement('canvas');frame.width=72;frame.height=40;const c=frame.getContext('2d');c.fillStyle='#ffeedd';c.fillRect(0,0,72,40);c.fillStyle='#ab2050';c.fillRect(0,0,21,40);
 const raster=async mime=>new Promise(resolve=>frame.toBlob(resolve,mime));
 function makeNoiseWav(){
  const frames=8000*2,buf=new ArrayBuffer(44+frames*2),v=new DataView(buf),bytes=new Uint8Array(buf);
  const text=(p,s)=>Array.from(s).forEach((x,i)=>bytes[p+i]=x.charCodeAt(0));
  text(0,'RIFF');v.setUint32(4,buf.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,frames*2,true);
  let random=1;for(let i=0;i<frames;i++){random=(Math.imul(random,1664525)+1013904223)>>>0;v.setInt16(44+i*2,(random>>20)-2048,true);}
  return new Blob([buf],{type:'audio/x-wav'});
 }
 const from=(encoded,mime)=>new Blob([Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))],{type:mime});
 const vblob=from(input.video,'video/webm');
 const a=await api.inspectMedia(vblob,[],{name:'base.webm'});
 const iblob=await raster('image/png'),ablob=makeNoiseWav();
 const b=await api.inspectTrackMedia(iblob,[a.meta],{name:'painting.png'});
 const d=await api.inspectTrackMedia(ablob,[a.meta,b.meta],{name:'wind-noise.wav'});
 eq(api.assetKind(a.meta),'video','video kind');eq(api.assetKind(b.meta),'image','image kind');eq(api.assetKind(d.meta),'audio','audio kind');
 eq([b.meta.width,b.meta.height,b.meta.durationMs],[72,40,60000],'native png dimensions and virtual still duration');
 eq([d.meta.width,d.meta.height,d.meta.durationMs,d.meta.mime],[1,1,2000,'audio/wav'],'decoded duration and WAV alias normalization');
 eq(await hash(d.blob),await hash(ablob),'normalization retains bytes');
 for(const mime of ['image/jpeg','image/webp']){
  const image=await api.inspectTrackMedia(await raster(mime),[],{name:'still'});
  eq([image.meta.mime,image.meta.width,image.meta.height],[mime,72,40],'native '+mime);api.disposeMedia(image);
 }
 for(const [encoded,mime] of [[input.mp3,'audio/mpeg'],[input.ogg,'audio/ogg']]){
  const source=from(encoded,mime),asset=await api.inspectTrackMedia(source,[],{name:'noise'});
  eq(asset.meta.mime,mime,'native '+mime);ok(asset.meta.durationMs>=1900&&asset.meta.durationMs<=2100,'decoded duration '+mime);
  eq(await hash(asset.blob),await hash(source),'exact '+mime+' bytes');api.disposeMedia(asset);
 }
 for(const [encoded,mime] of [[input.apng,'image/png'],[input.webp,'image/webp']])
  await rejects(()=>api.inspectTrackMedia(from(encoded,mime),[],{name:'animated'}),/non-animated/,'animation denied '+mime);
 const signature=new Uint8Array(await iblob.arrayBuffer()),huge=signature.slice();new DataView(huge.buffer).setUint32(16,4097);
 await rejects(()=>api.inspectTrackMedia(new Blob([huge],{type:'image/png'}),[],{name:'huge.png'}),/4096/,'oversized prefix denied before decode');
 await rejects(()=>api.inspectTrackMedia(new Blob([Uint8Array.of(137,80,78,71,13,10,26,10)],{type:'image/png'}),[],{name:'bad.png'}),/valid/,'malformed still denied');
 await rejects(()=>api.inspectTrackMedia(new Blob(['not audio'],{type:'audio/wav'}),[],{name:'bad.wav'}),/signature/,'spoofed audio denied');
 const ac=new AbortController();ac.abort();await rejects(()=>api.inspectTrackMedia(iblob,[],{signal:ac.signal}),/AbortError/,'pre-aborted import denied');
 const media=[a,b,d],metadata=media.map(m=>m.meta);
 let project=api.appendClip(api.createProject('Mixed proof','16:9'),a.meta.id,metadata);
 project=api.upsertImageOverlay(project,{id:'image',assetId:b.meta.id,startMs:200,endMs:1400,visual:{...api.DEFAULT_CLIP_VISUAL,scale:.5,x:.1,opacity:.8}},metadata);
 project=api.upsertAudioTrack(project,{id:'audio',assetId:d.meta.id,startMs:100,inMs:100,outMs:1500,volume:.5,fadeInMs:100,fadeOutMs:150},metadata);
 const legacyProject=JSON.stringify(project);
 project=api.stretchAudioTrackEdge(project,'audio','end',1700,metadata);
 project=api.moveAudioTrack(project,'audio',350,metadata); // clamps to 2s base
 project=api.upsertAudioTrack(project,{...project.audioTracks[0],volume:1.8},metadata);
 eq(JSON.parse(legacyProject).audioTracks[0].outputDurationMs,undefined,'immutable old unstretched shape');
 eq(project.audioTracks[0].outputDurationMs,1600,'stretched output duration independent of source range');
 eq(project.audioTracks[0].volume,1.8,'gain above 100 percent');
 const expected=JSON.stringify(project),hashes=await Promise.all(media.map(m=>hash(m.blob)));
 const saved=await api.saveLocalProject('account-one',project,media);
 const recovery=await api.saveLocalRecovery('account-one',project,media,null);
 const savedAgain=await api.saveLocalProject('account-one',project,media); // actual content-addressed mixed-media dedup
 const reopened=await api.loadLocalProject('account-one',saved.id);
 eq(JSON.stringify(reopened.project),expected,'project tracks are exact');
 eq(await Promise.all(reopened.assets.map(x=>hash(x.blob))),hashes,'exact source bytes persisted');
 eq(await api.loadLocalProject('account-two',saved.id),null,'account scope isolation');eq(await api.loadLocalRecovery(null),null,'guest scope isolation');
 const recoveredTrack=(await api.loadLocalRecovery('account-one')).project.audioTracks[0];
 eq(recoveredTrack.fadeOutMs,150,'recovery retained independent fade');
 eq([recoveredTrack.outputDurationMs,recoveredTrack.volume],[1600,1.8],'recovery retained stretch and boosted gain');
 const req=x=>new Promise((yes,no)=>{x.onsuccess=()=>yes(x.result);x.onerror=()=>no(x.error)});
 const db=await req(indexedDB.open('megan-manual-editor-local-v1'));
 try{const tx=db.transaction(['sourceRefs','sourceBlobs'],'readonly'),scope='account:account-one';
  const refs=await req(tx.objectStore('sourceRefs').index('scope').getAll(scope));
  const blobs=await req(tx.objectStore('sourceBlobs').index('scope').getAll(scope));
  eq(refs.length,3,'three media refs despite repeated project');eq(blobs.length,3,'three deduplicated source blobs');eq(refs.map(r=>r.count),[3,3,3],'three slots share source media');
 }finally{db.close();}
 await api.deleteLocalProject('account-one',savedAgain.id,savedAgain.revision);
 await api.clearLocalRecovery('account-one',recovery.revision);
 for(const m of media)api.disposeMedia(m);
 return {id:saved.id,expected,hashes,assertions};
 }''',{key:base64.b64encode(path.read_bytes()).decode() for key,path in [('video',vp),('mp3',mp3),('ogg',ogg),('apng',apng),('webp',webp)]})
 page.reload();page.add_script_tag(path=str(bundle))
 actual=page.evaluate('''async id=>{const r=await TrackModel.loadLocalProject('account-one',id);return {project:JSON.stringify(r.project),hashes:await Promise.all(r.assets.map(async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await x.blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')))}}''',outcome['id'])
 assert actual=={'project':outcome['expected'],'hashes':outcome['hashes']},actual
 assert not unexpected,unexpected
 print(f"{outcome['assertions']+2} actual Chromium assertions passed; PNG/JPEG/WebP, WAV/MP3/OGG, animation rejection, mixed-media native storage, reload and account isolation; unchanged source bytes, no external requests.")
 ctx.close();browser.close()
