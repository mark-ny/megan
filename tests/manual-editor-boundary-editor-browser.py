"""Actual editor UI, dual source Blood preview, native WebM and reopen proof.
Run only after this exact integrated candidate is built in exclusive QA slot."""
import hashlib,json,os,subprocess,tempfile,pathlib,array
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4223')
WIDTH=int(os.getenv('MEGAN_BOUNDARY_WIDTH','1440'))
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
def ff(*args):return subprocess.check_output(['ffmpeg','-v','error',*map(str,args)],stderr=subprocess.PIPE)
with tempfile.TemporaryDirectory() as td,sync_playwright() as pw:
    root=pathlib.Path(td);red=root/'red.webm';blue=root/'blue.webm'
    for color,source in [('red',red),('blue',blue)]:
        ff('-y','-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d=2','-c:v','libvpx','-cpu-used','8','-deadline','realtime','-threads','1','-pix_fmt','yuv420p',source)
    digests=[hashlib.sha256(x.read_bytes()).hexdigest() for x in [red,blue]]
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
    ctx=browser.new_context(viewport={'width':WIDTH,'height':900},accept_downloads=True,reduced_motion='reduce',is_mobile=WIDTH<500,has_touch=WIDTH<500,device_scale_factor=1)
    remote=[];errors=[];wasm=[]
    def route(r):
        u=urlparse(r.request.url)
        if r.request.url.startswith(('blob:','data:')):return r.continue_()
        if not r.request.url.startswith(BASE):remote.append(r.request.url);return r.abort()
        if u.path=='/api/account':return r.fulfill(json={'configured':True,'user':{'id':'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa','email':'fixture@example.invalid'},'keys':{'openrouter':False}})
        if u.path=='/api/video/models':return r.fulfill(json={'models':[MODEL]})
        if u.path in ['/api/assets/openverse','/api/chat'] or u.path.startswith('/api/video/'):
            remote.append(r.request.url);return r.fulfill(status=403,json={'error':'Remote work forbidden'})
        if u.path.startswith('/api/'):return r.fulfill(json={'items':[],'videos':[],'models':[]})
        if u.path=='/transition-blood-v0.0.30.wasm':
            response=r.fetch();body=response.body();wasm.append(hashlib.sha256(body).hexdigest());return r.fulfill(response=response,body=body)
        return r.continue_()
    ctx.route('**/*',route)
    page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
    page.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=60000)
    page.get_by_role('button',name='Manual edit',exact=True).click(timeout=60000)
    page.get_by_role('region',name='Manual editor projects').get_by_role('button',name='New project',exact=True).click(timeout=60000)
    editor=page.get_by_role('region',name='Manual video editor');expect(editor).to_be_visible(timeout=60000)
    editor.get_by_label('Select local videos').set_input_files([str(red),str(blue)])
    timeline=editor.get_by_role('region',name='Sequence timeline');r=timeline.get_by_role('button',name='Select clip 1 red.webm');b=timeline.get_by_role('button',name='Select clip 2 blue.webm');expect(r).to_be_visible(timeout=30000);expect(b).to_be_visible()
    editor.get_by_label('Canvas aspect').select_option('16:9')
    button=editor.get_by_role('button',name='Boundary transitions',exact=True);expect(button).to_be_disabled()
    inspector=editor.get_by_role('region',name='Clip inspector')
    r.click();inspector.get_by_role('button',name='Mute source',exact=True).click();expect(button).to_be_disabled()
    b.click();inspector.get_by_role('button',name='Mute source',exact=True).click();expect(button).to_be_enabled(timeout=30000)
    button.click();studio=page.get_by_role('region',name='Boundary transition studio');expect(studio).to_be_visible(timeout=60000)
    studio.get_by_label('Transition kind').select_option('crossfade');studio.get_by_label('Transition easing').select_option('linear')
    studio.get_by_label('Transition duration milliseconds').fill('500')
    studio.get_by_role('button',name='Apply transition to draft').click();expect(studio.get_by_text('3.500s',exact=False).first).to_be_visible()
    studio.get_by_role('button',name='Undo transition').click();expect(studio.get_by_role('button',name='Export transition draft')).to_be_disabled()
    studio.get_by_role('button',name='Redo transition').click();expect(studio.get_by_role('button',name='Export transition draft')).to_be_enabled()
    studio.get_by_label('Transition preview frame').fill('42');studio.get_by_role('button',name='Render selected frame').click()
    expect(studio.get_by_text('Actual Blood transition rendered.',exact=True)).to_be_visible(timeout=30000)
    pixel=page.evaluate("""()=>{const c=document.querySelector('canvas[aria-label="Composited boundary frame"]');return Array.from(c.getContext('2d').getImageData(320,180,1,1).data)}""")
    assert 95<pixel[0]<160 and pixel[1]<40 and 95<pixel[2]<160,pixel
    draftpath=root/'draft.json'
    with page.expect_download() as d:studio.get_by_role('button',name='Save draft JSON').click()
    d.value.save_as(str(draftpath));draft=json.loads(draftpath.read_text())
    assert draft['format']=='megan-boundary-edit' and len(draft['base']['clips'])==2 and len(draft['recipe']['transitions'])==1
    assert [s['sha256'] for s in draft['sources']]==digests
    studio.get_by_role('button',name='Return to original edit').click();expect(studio).not_to_be_visible();expect(r).to_be_visible();expect(b).to_be_visible()
    # Original edit remained separate and both source volumes still zero.
    for clip in (r,b):
        clip.click();expect(inspector.get_by_role('button',name='Unmute source')).to_be_visible()
    button.click();studio=page.get_by_role('region',name='Boundary transition studio')
    studio.get_by_label('Open saved transition draft').set_input_files(str(draftpath))
    expect(studio.get_by_text('Saved independent transition draft reopened.',exact=True)).to_be_visible(timeout=30000)
    studio.get_by_role('button',name='Export transition draft').click()
    link=studio.get_by_role('link',name='Download transition WebM');expect(link).to_be_visible(timeout=180000)
    out=root/'boundary.webm'
    with page.expect_download() as d:link.click()
    d.value.save_as(str(out))
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-show_packets','-of','json',str(out)]))
    v=next(x for x in info['streams'] if x['codec_type']=='video')
    packets=[float(x['pts_time']) for x in info['packets'] if x['stream_index']==v['index']]
    assert len(packets)==84 and all(abs(x-i/24)<.0011 for i,x in enumerate(packets)),packets
    assert abs(float(info['format']['duration'])-3.5)<.003,info['format']['duration']
    raw=ff('-i',out,'-map','0:v:0','-vf','crop=2:2:320:180,format=rgb24','-vsync','0','-pix_fmt','rgb24','-f','rawvideo','-threads','1','-')
    assert len(raw)==84*12,len(raw)
    for i in range(84):
        f=raw[i*12:(i+1)*12];r,g,b=[round(sum(f[k::3])/4) for k in range(3)]
        if i<36:assert r>205 and b<50,(i,r,g,b)
        elif i<48:
            p=(i-36)/12;assert abs(r-255*(1-p))<35 and abs(b-255*p)<35 and g<40,(i,r,g,b)
        else:assert b>205 and r<50,(i,r,g,b)
    pcm=array.array('h',ff('-i',out,'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-'))
    assert abs(len(pcm)-168000)<=1 and max(map(abs,pcm))<5,(len(pcm),max(map(abs,pcm)))
    assert wasm and all(x=='693875ff66b0864534fabef0ecc5f9605aaa10eebd296c088558d87eb37b13b8' for x in wasm),wasm
    assert not remote and not errors,(remote,errors)
    assert [hashlib.sha256(x.read_bytes()).hexdigest() for x in [red,blue]]==digests
    print(json.dumps({'width':WIDTH,'previewRGB':pixel,'encodedFrames':len(packets),'duration':info['format']['duration'],'decodedPCMCount':len(pcm),'allRGBFramesVerified':True,'draftReopened':True,'undoRedo':True,'originalUnchanged':True,'wasmRequests':len(wasm),'noRemote':True}),flush=True)
    ctx.close();browser.close()
