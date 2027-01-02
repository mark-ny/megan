"""Actual Next manual editor original grading presets, real WASM and native
Canvas/MediaRecorder pixels. Only generated color fixtures; no model or media upload."""
import os, tempfile, pathlib, hashlib, subprocess, json
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright, expect

BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4223')
WIDTH=int(os.getenv('MEGAN_CREATIVE_WIDTH','1440'))
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
ACCOUNT='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
WASM='/creative-blood-v0.0.30.wasm'
DIGEST='8a11ce928c29e4e266bc13d9c05f426ee6453531675c7e71fc588fa001f48955'

def ff(*args):
    return subprocess.check_output(['ffmpeg','-v','error',*map(str,args)],stderr=subprocess.PIPE)

with tempfile.TemporaryDirectory() as td,sync_playwright() as p:
    root=pathlib.Path(td);video=root/'red.webm';image=root/'green.png'
    ff('-y','-f','lavfi','-i','color=c=red:s=320x180:r=24:d=3','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-pix_fmt','yuv420p',video)
    Image.new('RGB',(128,72),(0,255,0)).save(image)
    source_hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in (video,image)]
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
    ctx=browser.new_context(viewport={'width':WIDTH,'height':900},accept_downloads=True,reduced_motion='reduce')
    unexpected=[];errors=[];wasm=[]
    def routes(r):
        u=urlparse(r.request.url)
        if r.request.url.startswith(('blob:','data:')):return r.continue_()
        if not r.request.url.startswith(BASE):unexpected.append(r.request.url);return r.abort()
        if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':ACCOUNT,'email':'fixture@example.invalid'},'keys':{'openrouter':False}})
        if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
        if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):
            unexpected.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
        if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
        if u.path==WASM:
            response=r.fetch();body=response.body()
            wasm.append(hashlib.sha256(body).hexdigest())
            return r.fulfill(response=response,body=body)
        return r.continue_()
    ctx.route('**/*',routes)
    page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
    page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
    page.get_by_role('button',name='Manual edit',exact=True).click(timeout=60000)
    page.get_by_role('region',name='Manual editor projects').get_by_role('button',name='New project',exact=True).click()
    e=page.get_by_role('region',name='Manual video editor');expect(e).to_be_visible(timeout=60000)
    e.get_by_label('Select local videos').set_input_files(str(video))
    tl=e.get_by_role('region',name='Sequence timeline');expect(tl.get_by_role('button',name='Select clip 1 red.webm')).to_be_visible(timeout=30000)
    e.get_by_label('Canvas aspect').select_option('16:9')
    slider=e.get_by_label('Timeline playhead')
    def seek(t):
        slider.evaluate("(el,value)=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,String(value));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}",t)
        expect(slider).to_have_value(str(t))
    def pixel(kind):
        page.wait_for_function("""kind=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');const v=Array.from(c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data).slice(0,3);return kind==='red'?v[0]>180&&v[1]<80&&v[2]<80:kind==='green'?v[1]>180&&v[0]<80&&v[2]<80:Math.max(...v)-Math.min(...v)<8&&v[0]>20&&v[0]<235}""",arg=kind,timeout=20000)
        return page.evaluate("""()=>{const c=document.querySelector('canvas[aria-label="Composited timeline frame"]');return Array.from(c.getContext('2d').getImageData(c.width/2|0,c.height/2|0,1,1).data).slice(0,3)}""")
    ins=e.get_by_role('region',name='Clip inspector')
    seek(500);red=pixel('red')
    ins.get_by_text('Transform & color',exact=True).click()
    def apply(look):
        ins.get_by_label('Color look',exact=True).select_option(look)
        ins.get_by_role('button',name='Apply color look',exact=True).click(timeout=20000)
        expect(ins.get_by_text('Look applied with Blood creative math.',exact=True)).to_be_visible(timeout=20000)
    apply('mono-detail');base_gray=pixel('gray')
    apply('neutral');pixel('red')
    e.get_by_label('Select local audio or images').set_input_files(str(image))
    expect(e.get_by_role('button',name='Place at playhead green.png')).to_be_enabled(timeout=30000)
    seek(0);e.get_by_role('button',name='Place at playhead green.png').click()
    expect(tl.get_by_role('button',name='Select overlay 1 green.png')).to_be_visible()
    ins.get_by_role('button',name='Fill video duration').click()
    seek(1000);green=pixel('green');apply('mono-detail');overlay_gray=pixel('gray')
    e.get_by_role('button',name='Undo',exact=True).click();pixel('green')
    tl.get_by_role('button',name='Select overlay 1 green.png').click();apply('mono-detail');pixel('gray')
    x=e.get_by_role('region',name='Local export')
    x.get_by_role('button',name='Export local video').click(timeout=30000)
    dl=x.get_by_role('link',name='Download WebM').or_(x.get_by_role('link',name='Download MP4'));expect(dl).to_be_visible(timeout=60000)
    with page.expect_download() as d:dl.click()
    out=root/'look.webm';d.value.save_as(str(out))
    raw=ff('-ss','1','-i',out,'-frames:v','1','-vf','crop=2:2:(iw-2)/2:(ih-2)/2','-pix_fmt','rgb24','-f','rawvideo','-')
    assert len(raw)==12,len(raw)
    final=tuple(round(sum(raw[i::3])/4) for i in range(3))
    assert max(final)-min(final)<15 and 20<final[0]<235,final
    assert wasm and all(h==DIGEST for h in wasm),wasm
    assert not errors and not unexpected,(errors,unexpected)
    assert source_hashes==[hashlib.sha256(f.read_bytes()).hexdigest() for f in (video,image)]
    print(json.dumps({'width':WIDTH,'base_before':red,'base_gray':base_gray,'overlay_before':green,'overlay_gray':overlay_gray,'export_gray':final,'wasm_requests':len(wasm),'sha256':DIGEST,'undo':True,'source_unchanged':True,'no_remote':True}),flush=True)
    ctx.close();browser.close()
