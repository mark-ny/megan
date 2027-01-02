"""Real Chromium pixel checks and native MediaRecorder export for the shared render graph.

Run from the repository root with Playwright, Chromium and ffmpeg available.
Only a synthetic local source with a calibration tone is used; no remote requests.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix='megan-visual-') as folder:
    work = Path(folder)
    fixture = work / 'visual.webm'
    subprocess.run([
        'ffmpeg','-v','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=3',
        '-f','lavfi','-i','sine=frequency=523:sample_rate=48000:duration=3','-vf',
        'drawbox=x=160:y=0:w=160:h=90:color=blue:t=fill,drawbox=x=0:y=90:w=160:h=90:color=lime:t=fill,drawbox=x=160:y=90:w=160:h=90:color=yellow:t=fill',
        '-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-b:v','700k','-c:a','libopus','-shortest',str(fixture)
    ], check=True)
    before = hashlib.sha256(fixture.read_bytes()).hexdigest()
    entry = work / 'entry.ts'
    entry.write_text('\n'.join('export * from '+json.dumps(str(REPO/'src/lib/manual-editor'/module))+';' for module in ('timeline.ts','export.ts','media.ts')))
    bundle = work / 'bundle.js'
    subprocess.run([str(REPO/'node_modules/.bin/esbuild'), str(entry), '--bundle','--format=iife','--global-name=MeganVisualQA','--target=chrome110','--outfile='+str(bundle)], check=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
        context=browser.new_context(accept_downloads=True)
        page=context.new_page()
        page.set_content('<video muted playsinline></video><canvas width="360" height="360"></canvas><input type="file"><button>Export fixture</button>')
        remote=[]
        page.on('request', lambda r: remote.append(r.url) if r.url.startswith(('https:','http:')) else None)
        page.route('https://**/*',lambda r:r.abort())
        page.route('http://**/*',lambda r:r.abort())
        page.add_script_tag(path=str(bundle))
        page.locator('input').set_input_files(str(fixture))
        checks=page.evaluate("""async()=>{
          const m=MeganVisualQA, file=document.querySelector('input').files[0],v=document.querySelector('video'),canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false});
          const a=await m.inspectMedia(file,[]);window.localAsset=a;
          v.src=a.url;await new Promise((resolve,reject)=>{v.onloadeddata=resolve;v.onerror=reject;v.load()});
          await v.play();await new Promise(resolve=>v.requestVideoFrameCallback(resolve));v.pause();
          const metadata=[a.meta];let p=m.appendClip(m.createProject('Visual fixture','1:1'),a.meta.id,metadata),id=p.clips[0].id;
          const pixel=(x,y)=>[...ctx.getImageData(x,y,1,1).data].slice(0,3);
          const assert=(ok,message)=>{if(!ok)throw Error(message)};
          const isBlack=p=>p.every(c=>c<8);
          const isRed=p=>p[0]>220&&p[1]<30&&p[2]<30;
          const isBlue=p=>p[2]>220&&p[0]<30&&p[1]<30;
          const colorChecks=m.manualColorAdjustmentsSupported();assert(colorChecks,'Canvas filters unavailable');
          m.drawManualFrame(ctx,v,p,1000);
          const baseline=[...ctx.getImageData(0,0,360,360).data];
          const legacy=document.createElement('canvas');legacy.width=360;legacy.height=360;const lc=legacy.getContext('2d',{alpha:false});
          lc.fillStyle='#000';lc.fillRect(0,0,360,360);const s=Math.min(360/v.videoWidth,360/v.videoHeight);
          lc.drawImage(v,(360-v.videoWidth*s)/2,(360-v.videoHeight*s)/2,v.videoWidth*s,v.videoHeight*s);
          const previous=lc.getImageData(0,0,360,360).data;
          assert(baseline.every((x,i)=>x===previous[i]),'Legacy framing pixel parity failed');
          assert(isBlack(pixel(30,20))&&isRed(pixel(90,120))&&isBlue(pixel(270,120)),'Contain framing mismatch '+[pixel(30,20),pixel(90,120),pixel(270,120)]);
          let q=m.updateClipVisual(p,id,{fit:'cover'},metadata);
          m.drawManualFrame(ctx,v,q,1000);assert(isRed(pixel(30,20))&&isBlue(pixel(330,20)),'Cover framing mismatch '+[pixel(30,20),pixel(330,20)]);
          q=m.updateClipVisual(p,id,{rotation:90},metadata);
          m.drawManualFrame(ctx,v,q,1000);assert(isBlack(pixel(20,180))&&isRed(pixel(250,90)),'Rotation mismatch '+[pixel(20,180),pixel(250,90)]);
          q=m.updateClipVisual(p,id,{x:.25,y:.1,scale:.5},metadata);
          m.drawManualFrame(ctx,v,q,1000);assert(isBlack(pixel(100,180))&&isRed(pixel(240,190)),'Scale/position mismatch '+[pixel(100,180),pixel(240,190)]);
          q=m.updateClipVisual(p,id,{opacity:.5},metadata);
          m.drawManualFrame(ctx,v,q,1000);let opacity=pixel(90,120);assert(opacity[0]>105&&opacity[0]<145,'Opacity mismatch '+opacity);
          q=m.updateClipVisual(p,id,{brightness:.5},metadata);
          m.drawManualFrame(ctx,v,q,1000);let brightness=pixel(90,120);assert(brightness[0]>105&&brightness[0]<145,'Brightness mismatch '+brightness);
          q=m.updateClipVisual(p,id,{contrast:0},metadata);
          m.drawManualFrame(ctx,v,q,1000);let contrast=pixel(90,120);assert(contrast.every(c=>c>115&&c<140),'Contrast mismatch '+contrast);
          q=m.updateClipVisual(p,id,{saturation:0},metadata);
          m.drawManualFrame(ctx,v,q,1000);let saturation=pixel(90,120);assert(Math.max(...saturation)-Math.min(...saturation)<4,'Saturation mismatch '+saturation);
          q=m.upsertCaption(p,{id:'c',text:'STYLE',startMs:100,endMs:2500},metadata);
          q=m.updateCaptionStyle(q,'c',{position:'center',fontScale:1.5,color:'#ffffff',background:'#ff00ff',backgroundOpacity:1},metadata);
          m.drawManualFrame(ctx,v,q,1000);
          const pixels=ctx.getImageData(0,0,360,360).data;let magenta=0,white=0,top=360,bottom=0;
          for(let y=0;y<360;y++)for(let x=0;x<360;x++){const i=(y*360+x)*4;if(pixels[i]>240&&pixels[i+1]<15&&pixels[i+2]>240){magenta++;top=Math.min(top,y);bottom=Math.max(bottom,y)}if(y>130&&y<230&&pixels[i]>240&&pixels[i+1]>240&&pixels[i+2]>240)white++}
          assert(magenta>1800&&white>100&&top>120&&bottom<240,'Caption style/placement mismatch '+[magenta,white,top,bottom]);
          const captionBounds=[top,bottom];
          q=m.updateCaptionStyle(q,'c',{position:'top',backgroundOpacity:.5},metadata);
          q=m.updateClipVisual(q,id,{fit:'cover',rotation:0,opacity:.75,brightness:.8},metadata);
          m.drawManualFrame(ctx,v,q,1000);
          window.exportProject=q;window.previewPixels=[pixel(25,25),pixel(335,25),pixel(25,335),pixel(335,335)];
          return {baselineExact:true,contain:true,cover:true,rotation:true,scaleAndPosition:true,opacity,brightness,contrast,saturation,captionBounds,captionMagenta:magenta,captionWhite:white,previewPixels:window.previewPixels};
        }""")
        page.evaluate("""()=>{
         const b=document.querySelector('button');
         b.onclick=async()=>{try{
           const m=MeganVisualQA,a=window.localAsset;
           const result=await m.exportManualVideo(window.exportProject,new Map([[a.meta.id,a]]),{height:360});
           const video=document.createElement('video');video.muted=true;video.playsInline=true;
           document.body.appendChild(video);const resultUrl=URL.createObjectURL(result.blob);
           video.src=resultUrl;await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=reject;video.load()});
           await video.play();await new Promise(resolve=>video.requestVideoFrameCallback(resolve));video.pause();
           const seeked=new Promise(resolve=>{video.onseeked=resolve});video.currentTime=1;await seeked;
           await video.play();await new Promise(resolve=>video.requestVideoFrameCallback(resolve));video.pause();
           const outCanvas=document.createElement('canvas');outCanvas.width=360;outCanvas.height=360;const outCtx=outCanvas.getContext('2d',{alpha:false});
           outCtx.drawImage(video,0,0);window.nativeExportPixels=[[25,25],[335,25],[25,335],[335,335]].map(([x,y])=>[...outCtx.getImageData(x,y,1,1).data].slice(0,3));
           video.removeAttribute('src');video.load();video.remove();URL.revokeObjectURL(resultUrl);
           window.exportResult={width:result.width,height:result.height,extension:result.extension,mime:result.mime,durationMs:result.durationMs,playback:result.playback};
           const link=document.createElement('a');link.href=URL.createObjectURL(result.blob);link.download='fixture-edit.'+result.extension;link.textContent='Download result';document.body.appendChild(link);
         }catch(e){window.exportError=String(e);}};
        }""")
        page.get_by_role('button',name='Export fixture').click()
        page.wait_for_function('window.exportResult || window.exportError',timeout=55000)
        result=page.evaluate('window.exportResult || null')
        assert result, page.evaluate('window.exportError')
        native_export_pixels=page.evaluate('window.nativeExportPixels')
        with page.expect_download() as d:
            page.get_by_text('Download result').click()
        output=work/d.value.suggested_filename
        d.value.save_as(output)
        assert not remote,remote
        assert hashlib.sha256(fixture.read_bytes()).hexdigest()==before
        browser.close()
    metadata=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(output)]))
    vs=next(s for s in metadata['streams'] if s['codec_type']=='video')
    au=next(s for s in metadata['streams'] if s['codec_type']=='audio')
    assert (vs['width'],vs['height'])==(360,360)
    subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(output),'-f','null','-'],check=True)
    frame=subprocess.check_output(['ffmpeg','-v','error','-ss','1.0','-i',str(output),'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-threads','1','-'])
    def pixel(x,y):
        offset=(y*360+x)*3
        return list(frame[offset:offset+3])
    exported=[pixel(25,25),pixel(335,25),pixel(25,335),pixel(335,335)]
    for expected,actual in zip(checks['previewPixels'],native_export_pixels):
        assert max(abs(x-y) for x,y in zip(expected,actual))<20, (expected,actual,native_export_pixels,exported)
    # External decoder may use a different color matrix; compare dominant colors
    # and a wider tolerance separately from the browser-native comparison.
    for expected,actual in zip(checks['previewPixels'],exported):
        assert max(abs(x-y) for x,y in zip(expected,actual))<45, (expected,actual,exported)
    # Audio fidelity validation: the generated source calibration tone remains non-silent.
    pcm=subprocess.check_output(['ffmpeg','-v','error','-i',str(output),'-map','0:a:0','-f','s16le','-ac','1','-ar','16000','-'])
    import array,math
    samples=array.array('h');samples.frombytes(pcm)
    rms=math.sqrt(sum(v*v for v in samples)/max(1,len(samples)))
    assert rms>500, rms
    print(json.dumps({'checks':checks,'export':result,'container':metadata['format']['format_name'],'videoCodec':vs['codec_name'],'audioCodec':au['codec_name'],'exportedPixels':exported,'browserDecodedPixels':native_export_pixels,'audioRms':round(rms,1),'sourceUnchanged':True,'networkRequests':remote}))
