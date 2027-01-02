"""Actual reference inference -> replacement preview -> seeded Blood boundary draft.
Run only after this exact integrated candidate is built in exclusive QA slot."""
import hashlib,json,os,subprocess,tempfile,pathlib,array
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_MANUAL_QA_URL','http://127.0.0.1:4223')
WIDTH=int(os.getenv('MEGAN_BOUNDARY_WIDTH','1440'))
MODEL={'id':'google/veo-3.1-lite','name':'Fixture','durations':[4],'resolutions':['720p'],'ratios':['16:9'],'firstFrame':False,'requiresFrame':False,'audioToggle':False,'microDollarsPerSecond':{'720p':30000}}
def ff(*args):return subprocess.check_output(['ffmpeg','-v','error',*map(str,args)],stderr=subprocess.PIPE)
with tempfile.TemporaryDirectory() as td,sync_playwright() as pw:
    root=pathlib.Path(td);red=root/'red.webm';blue=root/'blue.webm';prior=root/'prior.webm';ref=root/'reference.webm'
    for color,source in [('red',red),('blue',blue),('purple',prior)]:
        ff('-y','-f','lavfi','-i',f'color=c={color}:s=320x180:r=24:d=3','-c:v','libvpx','-cpu-used','8','-deadline','realtime','-threads','1','-pix_fmt','yuv420p',source)
    # Independent raw RGB ground truth: 96 frames, known blend 42–54.
    frames=bytearray()
    for i in range(96):
        p=min(1,max(0,(i-42)/12));frames.extend(bytes([round(255*(1-p)),0,round(255*p)])*(320*180))
    subprocess.run(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','320x180','-r','24','-i','-','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1','-pix_fmt','yuv420p',str(ref)],input=frames,check=True)
    files=[red,blue,prior,ref];digests=[hashlib.sha256(x.read_bytes()).hexdigest() for x in files]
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
    editor.get_by_label('Select local videos').set_input_files(str(prior))
    timeline=editor.get_by_role('region',name='Sequence timeline')
    before=timeline.get_by_role('button',name='Select clip 1 prior.webm');expect(before).to_be_visible(timeout=30000)
    box=editor.locator('details[aria-label="Reference template extractor"]');box.locator('summary').first.click()
    box.get_by_label('Local reference video').set_input_files(str(ref));box.get_by_role('button',name='Extract with Blood').click()
    expect(box.get_by_text('2 shots · 4s target timeline',exact=False)).to_be_visible(timeout=90000)
    suggestion=box.get_by_label('shot-02 use inferred overlap')
    expect(suggestion).to_be_visible();expect(suggestion).not_to_be_checked()
    expect(box.get_by_label('shot-02 overlap effect')).to_have_value('crossfade')
    expect(box.get_by_label('shot-02 overlap duration')).to_have_value('500')
    box.get_by_label('Import replacement photos or videos').set_input_files([str(red),str(blue)])
    expect(box.get_by_text('2/2 slots filled',exact=True)).to_be_visible(timeout=30000)
    suggestion.check();apply=box.get_by_role('button',name='Apply template to timeline');expect(apply).to_be_disabled()
    box.get_by_role('button',name='Preview actual edit').click()
    preview=box.get_by_role('region',name='Rendered template preview');expect(preview).to_be_visible(timeout=180000)
    expect(before).to_be_visible();expect(apply).to_be_enabled()
    video=preview.get_by_label('Actual rendered template preview')
    pre=root/'preview.webm';pre.write_bytes(bytes(video.evaluate("""async el=>Array.from(new Uint8Array(await (await fetch(el.src)).arrayBuffer()))""")))
    # 3.5 sec, 84 authored frames, digital silence; selected overlap must be visible.
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-show_packets','-of','json',str(pre)]))
    v=next(x for x in info['streams'] if x['codec_type']=='video')
    stamps=[float(x['pts_time']) for x in info['packets'] if x['stream_index']==v['index']]
    assert len(stamps)==84 and all(abs(x-i/24)<.0011 for i,x in enumerate(stamps)),stamps
    assert abs(float(info['format']['duration'])-3.5)<.003
    pcm=array.array('h',ff('-i',pre,'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-'));assert len(pcm)==168000 and max(map(abs,pcm))<5
    raw=ff('-i',pre,'-map','0:v:0','-vf','crop=2:2:320:180,format=rgb24','-vsync','0','-pix_fmt','rgb24','-f','rawvideo','-threads','1','-')
    assert len(raw)==84*12
    with page.expect_download() as d:box.get_by_role('button',name='Download template JSON').click()
    portable=root/'recipe.json';d.value.save_as(str(portable));recipe=json.loads(portable.read_text());assert recipe['shots'][1]['boundarySuggestion']['selected']
    # Full decoded RGB trajectory (codec tolerance), using the exact selected
    # overlap clock based on original replacement slot, not the reference cut.
    start=recipe['shots'][0]['durationMs']-500
    for i in range(84):
        f=raw[i*12:(i+1)*12];r,g,b=[round(sum(f[k::3])/4) for k in range(3)]
        p=min(1,max(0,(i*1000/24-start)/500))
        assert abs(r-255*(1-p))<38 and abs(b-255*p)<38 and g<40,(i,r,g,b,p,start)
    expect(before).to_be_visible();apply.click()
    studio=page.get_by_role('region',name='Boundary transition studio');expect(studio.get_by_text('Previewed template overlap draft ready. Save its JSON to retain it.',exact=True)).to_be_visible(timeout=60000)
    with page.expect_download() as d:studio.get_by_role('button',name='Save draft JSON').click()
    output=root/'draft.json';d.value.save_as(str(output));draft=json.loads(output.read_text())
    assert draft['recipe']['transitions'][0]['kind']=='crossfade' and draft['recipe']['transitions'][0]['durationMs']==500
    assert [x['sha256'] for x in draft['sources']]==digests[:2]
    studio.get_by_role('button',name='Return to original edit').click();expect(studio).not_to_be_visible()
    editor.get_by_role('button',name='Undo',exact=True).click();expect(before).to_be_visible()
    assert not remote and not errors,(remote,errors)
    assert len(wasm)>=2 and all(x=='693875ff66b0864534fabef0ecc5f9605aaa10eebd296c088558d87eb37b13b8' for x in wasm)
    assert [hashlib.sha256(x.read_bytes()).hexdigest() for x in files]==digests
    print(json.dumps({'width':WIDTH,'inferred':recipe['shots'][1]['boundarySuggestion'],'frames':len(stamps),'allRGBFramesVerified':True,'pcm':len(pcm),'sourceUnchanged':True,'draftSeeded':True,'undoPreserved':True,'remote':remote,'wasmRequests':len(wasm)}),flush=True)
    ctx.close();browser.close()
