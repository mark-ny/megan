"""Isolated native provider fixture; run only in an exclusive browser QA slot.
Original synthetic local clips, actual Blood/WASM, no public app or export claim."""
import hashlib,http.server,json,os,shutil,subprocess,tempfile,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='megan-boundary-native-') as folder:
    work=Path(folder);sources=[work/'red.webm',work/'blue.webm']
    for color,path in zip(['red','blue'],sources):
        subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d=2','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-pix_fmt','yuv420p',str(path)],check=True)
    hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in sources]
    files=['timeline.ts','media.ts','boundary-edit-document.ts','boundary-offline-adapter.ts','boundary-native-provider.ts','transition-blood.ts']
    entry=work/'entry.ts';entry.write_text('\n'.join('export * from '+json.dumps(str(ROOT/'src/lib/manual-editor'/name))+';' for name in files))
    subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(entry),'--bundle','--format=iife','--global-name=MeganBoundary','--target=chrome120','--outfile='+str(work/'bundle.js')],check=True)
    shutil.copyfile(ROOT/'public/transition-blood-v0.0.30.wasm',work/'transition-blood-v0.0.30.wasm')
    (work/'index.html').write_text('<!doctype html><meta charset=utf-8><input type=file id=a><input type=file id=b><canvas id=target width=640 height=360></canvas><script src="/bundle.js"></script>')
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self,*a,**kw):super().__init__(*a,directory=work,**kw)
        def log_message(self,*args):pass
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_port}/'
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
            page=browser.new_page();outside=[];errors=[]
            page.route('http**/*',lambda r:r.continue_() if r.request.url.startswith(base) else (outside.append(r.request.url),r.abort()))
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(base);page.locator('#a').set_input_files(str(sources[0]));page.locator('#b').set_input_files(str(sources[1]))
            result=page.evaluate('''async()=>{
              const m=MeganBoundary,a=await m.inspectMedia(document.querySelector("#a").files[0],[]),b=await m.inspectMedia(document.querySelector("#b").files[0],[a.meta]),assets=[a.meta,b.meta],local=new Map([[a.meta.id,a],[b.meta.id,b]]);
              let base=m.appendClip(m.createProject('Boundary native test','16:9'),a.meta.id,assets);base=m.appendClip(base,b.meta.id,assets);
              for(const clip of base.clips)base=m.updateClip(base,clip.id,{volume:0},assets);
              const hashes=await m.verifyBoundarySourceDigests(base,local),original=JSON.stringify(base);
              let state=m.createBoundaryState(m.createBoundaryEditDocument(base,assets,hashes),assets,hashes);
              state=m.putBoundaryTransition(state,{outgoingId:base.clips[0].id,incomingId:base.clips[1].id,kind:'crossfade',easing:'linear',durationMs:500},assets,hashes);
              const plan=m.planBoundaryOfflineFrames(state.document,assets,hashes),kernel=await m.loadTransitionBloodKernel(),controller=new AbortController(),provider=await m.createNativeBoundaryFrameProvider(plan.document,local,controller.signal);
              const ctx=document.querySelector('#target').getContext('2d',{alpha:false}),frames=[];
              try{
                for(const time of [0,1000000,1750000,2000000,plan.durationUs]){
                  const f=m.boundaryFrameAt(plan,time),engine=await m.renderBoundaryOfflineFrame(ctx,f,provider,controller.signal,kernel),pixel=Array.from(ctx.getImageData(320,180,1,1).data);
                  frames.push({time,index:f.index,engine,pixel,sources:[f.primary.sourceMs,f.secondary?.sourceMs??null]});
                }
                const all=[];
                for(const f of plan.frames){
                  const engine=await m.renderBoundaryOfflineFrame(ctx,f,provider,controller.signal,kernel);
                  all.push({at:f.timestampUs,duration:f.durationUs,index:f.index,engine,pixel:Array.from(ctx.getImageData(320,180,1,1).data),sources:[f.primary.sourceMs,f.secondary?.sourceMs??null],progress:f.progress??null});
                }
                return {duration:plan.durationUs,frames:plan.frames.length,sourceDigests:state.document.sources.map(s=>s.sha256),baseUnchanged:JSON.stringify(base)===original,pixels:frames,all};
              }finally{provider.dispose();m.disposeMedia(a);m.disposeMedia(b)}
            }''')
            assert result['duration']==3500000 and result['frames']==84,result
            assert result['sourceDigests']==hashes and result['baseUnchanged'],result
            first,second,blend,after,last=[x['pixel'] for x in result['pixels']]
            for r in (first,second):assert r[0]>180 and max(r[1:3])<50,r
            assert 95<blend[0]<160 and blend[1]<40 and 95<blend[2]<160,blend
            for b in (after,last):assert b[2]>180 and max(b[:2])<50,b
            assert result['pixels'][2]['engine']=='blood',result
            actual=result['all'];assert len(actual)==84
            overlap=[];cursor=0
            for i,f in enumerate(actual):
                assert f['index']==i and f['at']==round(i*1000000/24) and f['at']==cursor,f
                cursor+=f['duration'];r,g,b,a=f['pixel'];assert a==255 and g<25,f
                if f['at']<1500000:assert r>=230 and b<25 and f['engine']=='single-source',f
                elif f['at']<2000000:
                    assert f['engine']=='blood' and f['sources'][1] is not None,f
                    expected=(f['at']-1500000)/500000
                    assert abs(f['progress']-expected)<1e-9 and abs(r-255*(1-expected))<=18 and abs(b-255*expected)<=18,f
                    assert abs(f['sources'][0]-f['at']/1000)<1e-6 and abs(f['sources'][1]-(f['at']-1500000)/1000)<1e-6,f
                    overlap.append(f)
                else:assert b>=230 and r<25 and f['engine']=='single-source',f
            assert cursor==3500000 and len(overlap)==12
            result['actualRenderedFrames']=len(actual);result['actualBloodOverlapFrames']=len(overlap);result['allFrameClockAndPixelsVerified']=True
            assert page.locator('video').count()==0
            assert not outside and not errors,(outside,errors)
            browser.close()
        assert hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in sources]
        result.update(noExternalRequests=True,sourceFilesUnchanged=True,nativeDecodersReleased=True)
        print(json.dumps(result,indent=2),flush=True)
    finally:server.shutdown()
