"""Local multi-worker UI fixtures. No real provider, private media, or worker requests."""
import os,time,tempfile,subprocess,base64
from PIL import Image
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_VIDEO_EDIT_QA_URL','http://127.0.0.1:4147')
HOSTS={'railway':'http://127.0.0.1:43210','render':'http://127.0.0.1:43211','legacy':'http://127.0.0.1:43212'}
POISON='http://127.0.0.1:43213'
TOKEN='fixture-token-not-a-live-secret-xxxxxxxx'
SOURCE='a'*32
REF='b'*32
IDS=['c'*32,'d'*32,'e'*32]
MODEL={'id':'google/veo-3.1-lite','name':'Veo Lite','durations':[4,6,8],'resolutions':['720p','1080p'],'ratios':['9:16','16:9'],'firstFrame':True,'requiresFrame':False,'audioToggle':True,'microDollarsPerSecond':{'720p':30000,'1080p':50000}}
def capability(worker,available):
    profiles={'legacy':('legacy','standard',64,3,120000,4096,16777216,120,30000,12,720,86400),'railway':('railway-free','standard',12,2,20000,1280,921600,30,12000,6,720,21600),'render':('render-free-light','quick',4,1,8000,640,230400,24,6000,3,360,600)}
    profile,quality,mb,refs,dur,side,pixels,fps,out,segments,res,ttl=profiles[worker]
    return {'workerId':worker,'profile':profile,'quality':quality,'available':available,'limits':dict(maxAssetBytes=mb*1048576,maxReferences=refs,maxDurationMs=dur,maxWidth=side,maxHeight=side,maxPixels=pixels,maxFps=fps,maxOutputMs=out,maxSegments=segments,maxResolution=res,ttlSeconds=ttl)}
def asset(id,role,duration=4000,width=320,height=180):
    return {'id':id,'role':role,'durationMs':duration,'width':width,'height':height,'fps':24,'hasAudio':False,'shotsMs':[1000] if duration>1000 else [],'beatsMs':[]}
def plan(end=2000):
    return {'version':1,'sourceId':SOURCE,'aspect':'9:16','segments':[{'startMs':0,'endMs':end,'speed':1,'grade':'neutral','transition':'cut'}],'rationale':'Cut on observed changes.'}
def create(f,seconds,w,h,webm=False):
    codec=['-c:v','libvpx-vp9','-b:v','120k','-deadline','realtime'] if webm else ['-c:v','libx264','-preset','ultrafast','-movflags','+faststart']
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',f'color=c=blue:size={w}x{h}:rate=24','-t',str(seconds),'-an','-threads','1',*codec,str(f)],check=True)
with tempfile.TemporaryDirectory() as td:
    f=Path(td)/'source.webm';create(f,4,320,180,True)
    long=Path(td)/'long.webm';create(long,9,320,180,True)
    clips={}
    for res,duration in [(360,2),(360,3),(720,3)]:
        clips[(res,duration)]=Path(td)/f'output-{res}-{duration}.mp4'
        create(clips[(res,duration)],duration,res,640 if res==360 else 1280)
    image=Path(td)/'sheet.jpg';Image.new('RGB',(32,32),'#3e5371').save(image)
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
        scenarios=[(1440,'railway'),(390,'render'),(320,'legacy'),(320,'unconfigured'),(390,'wrong-origin'),(390,'wrong-worker')]
        for width,scenario in scenarios:
            worker='render' if scenario=='render' else 'legacy' if scenario=='legacy' else 'railway'
            pg=b.new_page(viewport={'width':width,'height':900},accept_downloads=True)
            calls=[];renders=[];deleted=[];errors=[];reviews=[];sessions=[];unexpected=[];visual=scenario=='render'
            cap=capability(worker,True);host=HOSTS[worker];poison=scenario.startswith('wrong-')
            available=['railway','render'] if worker!='legacy' and scenario!='unconfigured' else ['legacy'] if worker=='legacy' else []
            pg.on('pageerror',lambda error:errors.append(str(error)))
            def handle(route):
                req=route.request;url=req.url
                if url==BASE+'/api/account':
                    route.fulfill(json={'configured':True,'user':{'id':'fixture-account','email':'test@example.invalid'},'keys':{'openrouter':True}})
                elif url==BASE+'/api/video/models':route.fulfill(json={'models':[MODEL]})
                elif url==BASE+'/api/video/edit/capabilities':
                    assert req.post_data_json=={'accountId':'fixture-account'}
                    route.fulfill(json={'configured':bool(available),'workers':[capability(i,i in available) for i in HOSTS],'defaultQuality':'standard'})
                elif url==BASE+'/api/video/edit/session':
                    d=req.post_data_json;sessions.append(d)
                    assert d['accountId']=='fixture-account' and d['workerId']==worker and d['quality']==cap['quality']
                    if len(sessions)==1:
                        assert 'workerToken' not in d
                        assert [a['role'] for a in d['assets']]==['source','reference']
                        assert all(a['width']==320 and a['height']==180 and a['durationMs']==4000 and a['bytes']==f.stat().st_size for a in d['assets'])
                    else:assert d.get('workerToken')==TOKEN and 'assets' not in d
                    use_cap=capability('render',True) if scenario=='wrong-worker' and len(sessions)>1 else cap
                    use_host=POISON if poison and len(sessions)>1 else host
                    route.fulfill(json={'configured':True,'workerUrl':use_host,'token':TOKEN,'expiresAt':int(time.time())+(60 if poison and len(sessions)==1 else 900),**{k:v for k,v in use_cap.items() if k!='available'}})
                elif url==BASE+'/api/video/edit/plan':
                    d=req.post_data_json;assert 'apiKey' not in d and d['accountId']=='fixture-account' and d['providerConsent'] is True and d['workerId']==worker
                    assert d.get('workerToken')==(None if worker=='legacy' else TOKEN)
                    if visual:
                        assert d['visualConsent'] is True
                        expected=[SOURCE,REF] if d['mode']=='plan' else [d['preview']['id']]
                        assert [f['id'] for f in d['frames']]==expected and all(base64.b64decode(f['dataUrl'].split(',')[1])==image.read_bytes() for f in d['frames'])
                    else:assert not d.get('frames') and not d.get('visualConsent')
                    assert [a['id'] for a in d['assets']]==[SOURCE,REF]
                    if d['mode']=='plan':
                        calls.append('plan')
                        if scenario=='railway' and calls.count('plan')==1:
                            route.fulfill(status=503,json={'error':'Verified free editing models are temporarily unavailable.'})
                        else:route.fulfill(json={'plan':plan(),'model':'fixture/free-model'})
                    else:
                        reviews.append(d['preview']['id']);assert d['preview']['role']=='preview'
                        route.fulfill(json={'plan':plan(3000),'model':'fixture/free-reviewer','review':{'verdict':'revise' if len(reviews)==1 else 'pass','issues':['Lengthen'] if len(reviews)==1 else []}})
                elif url.startswith(host+'/'):
                    cors={'Access-Control-Allow-Origin':BASE,'Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS'}
                    if req.method=='OPTIONS':route.fulfill(status=204,headers=cors);return
                    assert req.headers.get('authorization')=='Bearer '+TOKEN and 'cookie' not in req.headers and TOKEN not in url
                    path=url[len(host):]
                    if req.method=='DELETE':deleted.append(path);route.fulfill(status=204,headers=cors);return
                    if path.startswith('/v1/assets?'):
                        calls.append(path);role=path.split('=')[-1]
                        route.fulfill(json={'asset':asset(SOURCE if role=='source' else REF,role)},headers=cors)
                    elif path=='/v1/jobs':
                        d=req.post_data_json;assert d['plan']['sourceId']==SOURCE
                        ix=len(renders);j={'id':IDS[ix],'status':'queued','mode':d['mode'],'engine':'ffmpeg-fixture'}
                        renders.append((j,d));route.fulfill(json={'job':j},headers=cors)
                    elif path.endswith('/contact-sheet'):assert visual;route.fulfill(content_type='image/jpeg',body=image.read_bytes(),headers=cors)
                    else:
                        j,d=next((j,d) for j,d in renders if j['id'] in path)
                        res=cap['limits']['maxResolution'] if j['mode']=='final' else 360
                        dur=d['plan']['segments'][0]['endMs']//1000
                        if path.endswith('/media'):route.fulfill(content_type='video/mp4',body=clips[(res,dur)].read_bytes(),headers=cors)
                        else:route.fulfill(json={'job':{**j,'status':'completed','output':asset(j['id'],'preview',dur*1000,res,640 if res==360 else 1280)}},headers=cors)
                elif url.startswith(BASE):route.continue_()
                else:unexpected.append(url);route.abort()
            pg.route('**/*',handle)
            pg.goto(BASE+'/video',wait_until='domcontentloaded',timeout=90000)
            pg.get_by_role('heading',name='Video Studio.').wait_for()
            pg.wait_for_function("document.querySelector('#vs-model').value === 'google/veo-3.1-lite'",timeout=45000)
            pg.get_by_label('Describe the shot').fill('Preserved paid mode draft')
            pg.get_by_role('button',name='Edit with references').click()
            pg.get_by_role('heading',name='Make the cut.').wait_for(timeout=45000)
            assert not pg.get_by_label('Describe the shot').is_visible() and not sessions
            if scenario=='unconfigured':
                pg.get_by_text('Standard unavailable · Quick unavailable.',exact=False).wait_for()
                assert pg.get_by_role('button',name='Analyse & plan edit').is_disabled()
                assert pg.get_by_role('radio',name='Quick',exact=False).is_disabled() and not sessions and not calls
                print(width,scenario,'no configured worker, no upload',flush=True)
                pg.close();continue
            pg.get_by_text('Standard configured',exact=False).wait_for()
            assert pg.get_by_role('radio',name='Standard',exact=False).is_checked()
            if scenario=='render':
                pg.get_by_role('radio',name='Quick',exact=False).check()
                pg.locator('#edit-source').set_input_files(str(long))
                pg.get_by_role('alert').filter(has_text='Duration exceeds').wait_for(timeout=10000)
                assert not sessions and not calls
            pg.locator('#edit-source').set_input_files(str(f));pg.locator('#edit-refs').set_input_files(str(f))
            pg.get_by_label('Creative brief').fill('Purposeful pacing')
            start=pg.get_by_role('button',name='Analyse & plan edit');assert start.is_disabled()
            pg.get_by_label('I have permission',exact=False).check();pg.get_by_label('Send my brief',exact=False).check()
            pg.get_by_label('Allow one automatic revision',exact=False).check()
            if visual:pg.get_by_label('Optional: also share',exact=False).check()
            expect(start).to_be_enabled(timeout=12000);start.click()
            if scenario=='railway':
                pg.get_by_role('alert').filter(has_text='Verified free editing models are temporarily unavailable').wait_for(timeout=20000)
                assert len(calls)==3 and len(sessions)==1,(calls,sessions)
                # Retrying the already analyzed source/reference must not reupload.
                retry=pg.get_by_role('button',name='Retry free edit plan (no upload)')
                expect(retry).to_be_enabled();retry.click()
            pg.get_by_text('2.00s proposed timeline').wait_for(timeout=20000)
            assert len(calls)==(4 if scenario=='railway' else 3) and len(sessions)==1,(calls,sessions)
            assert pg.get_by_role('radio',name='Standard',exact=False).is_disabled()
            if poison:pg.evaluate("const original=Date.now; Date.now=()=>original()+61000")
            pg.get_by_role('button',name='Render 360p preview').click()
            if poison:
                pg.get_by_role('alert').filter(has_text='Worker identity, origin or limits changed').wait_for(timeout=15000)
                assert len(sessions)==2 and len(calls)==3 and not renders and not unexpected
                assert pg.get_by_role('button',name='Clear local receipt',exact=False).is_enabled()
                print(width,scenario,'renewal rejected before bearer upload to alternate host',flush=True)
            else:
                pg.get_by_text('Reviewer: Pass').wait_for(timeout=25000)
                assert len(renders)==2 and len(reviews)==2
                final=pg.get_by_role('button',name=f"Render {cap['limits']['maxResolution']}p final export")
                expect(final).to_be_enabled();final.click()
                pg.get_by_role('link',name='Download final MP4').wait_for(timeout=15000)
                assert len(renders)==3 and renders[2][1]['mode']=='final'
                with pg.expect_download() as info:pg.get_by_role('link',name='Download final MP4').click()
                assert Path(info.value.path()).read_bytes()==clips[(cap['limits']['maxResolution'],3)].read_bytes()
                pg.on('dialog',lambda dialog:dialog.accept());pg.get_by_role('button',name='Discard private edit').click()
                pg.get_by_role('button',name='Analyse & plan edit').wait_for()
                assert len(deleted)==5,deleted
                print(width,scenario,'local preflight, source-only plan/review, exact named worker, explicit quality export and deletion',flush=True)
            assert TOKEN not in pg.evaluate('JSON.stringify(sessionStorage)+JSON.stringify(localStorage)')
            assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth'),(width,'overflow')
            pg.get_by_role('button',name='Generate video').focus();pg.keyboard.press('Enter')
            assert pg.get_by_label('Describe the shot').input_value()=='Preserved paid mode draft'
            assert not errors and not unexpected,(errors,unexpected)
            pg.close()
        b.close()
