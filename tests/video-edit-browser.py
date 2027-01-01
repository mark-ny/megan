"""Local reference-led edit UI fixtures. No provider or private media calls."""
import os,time,tempfile,subprocess,base64
from PIL import Image
from pathlib import Path
from playwright.sync_api import sync_playwright
BASE=os.getenv('MEGAN_VIDEO_EDIT_QA_URL','http://127.0.0.1:4147')
WORKER='http://127.0.0.1:43210'
TOKEN='fixture-token-not-a-live-secret-xxxxxxxx'
SOURCE='a'*32
REF='b'*32
ids=['c'*32,'d'*32,'e'*32]
MODEL={'id':'google/veo-3.1-lite','name':'Veo Lite','durations':[4,6,8],'resolutions':['720p','1080p'],'ratios':['9:16','16:9'],'firstFrame':True,'requiresFrame':False,'audioToggle':True,'microDollarsPerSecond':{'720p':30000,'1080p':50000}}
def asset(id,role):
    return {'id':id,'role':role,'durationMs':4000,'width':320,'height':180,'fps':24,'hasAudio':False,'shotsMs':[1000,2000],'beatsMs':[]}
def plan(end=2000):
    return {'version':1,'sourceId':SOURCE,'aspect':'9:16','segments':[{'startMs':0,'endMs':end,'speed':1,'grade':'neutral','transition':'cut'}],'rationale':'Cut on observed changes.'}
with tempfile.TemporaryDirectory() as td:
    f=Path(td)/'source.mp4'
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-t','0.5','-an','-c:v','libx264','-threads','1','-movflags','+faststart',str(f)],check=True)
    image=Path(td)/'sheet.jpg';Image.new('RGB',(32,32),'#3e5371').save(image)
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
        for width in (1440,390,320):
            pg=b.new_page(viewport={'width':width,'height':900},accept_downloads=True)
            calls=[]; renders=[]; deleted=[]; errors=[]; reviews=[]; failure=[width==320]; visual=width==390
            pg.on('pageerror',lambda error: errors.append(str(error)))
            def handle(route):
                req=route.request;url=req.url
                if url==BASE+'/api/account':
                    route.fulfill(json={'configured':True,'user':{'id':'fixture-account','email':'test@example.invalid'},'keys':{'openrouter':True}})
                elif url==BASE+'/api/video/models':route.fulfill(json={'models':[MODEL]})
                elif url==BASE+'/api/video/edit/session':
                    assert req.post_data_json=={'accountId':'fixture-account'}
                    calls.append('session')
                    if failure[0]:route.fulfill(status=503,json={'error':'Not configured'})
                    else:route.fulfill(json={'configured':True,'workerUrl':WORKER,'token':TOKEN,'expiresAt':int(time.time())+900,'limits':{'maxAssetBytes':67108864,'maxReferences':3,'maxDurationMs':120000}})
                elif url==BASE+'/api/video/edit/plan':
                    d=req.post_data_json;assert 'apiKey' not in d and d['accountId']=='fixture-account' and d['providerConsent'] is True
                    if visual:
                        assert d['visualConsent'] is True
                        expected=[SOURCE,REF] if d['mode']=='plan' else [d['preview']['id']]
                        assert [f['id'] for f in d['frames']]==expected
                        assert all(base64.b64decode(f['dataUrl'].split(',')[1])==image.read_bytes() for f in d['frames'])
                    else:assert not d.get('frames') and not d.get('visualConsent')
                    assert [a['id'] for a in d['assets']]==[SOURCE,REF]
                    if d['mode']=='plan':
                        calls.append('plan');route.fulfill(json={'plan':plan(),'model':'fixture/free-model'})
                    else:
                        reviews.append(d['preview']['id'])
                        assert d['preview']['role']=='preview'
                        if len(reviews)==1:route.fulfill(json={'plan':plan(3000),'model':'fixture/free-reviewer','review':{'verdict':'revise','issues':['Lengthen the cut']}})
                        else:route.fulfill(json={'plan':plan(3000),'model':'fixture/free-reviewer','review':{'verdict':'pass','issues':[]}})
                elif url.startswith(WORKER+'/'):
                    cors={'Access-Control-Allow-Origin':BASE,'Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS'}
                    if req.method=='OPTIONS':
                        route.fulfill(status=204,headers=cors);return
                    assert req.headers.get('authorization')=='Bearer '+TOKEN and 'cookie' not in req.headers and TOKEN not in url
                    path=url[len(WORKER):]
                    if req.method=='DELETE':
                        deleted.append(path);route.fulfill(status=204,headers=cors);return
                    if path.startswith('/v1/assets?'):
                        calls.append(path);role=path.split('=')[-1]
                        route.fulfill(json={'asset':asset(SOURCE if role=='source' else REF,role)},headers=cors)
                    elif path=='/v1/jobs':
                        d=req.post_data_json;assert d['plan']['sourceId']==SOURCE
                        ix=len(renders);j={'id':ids[ix],'status':'queued','mode':d['mode'],'engine':'ffmpeg-fixture'}
                        renders.append((j,d));route.fulfill(json={'job':j},headers=cors)
                    elif path.endswith('/contact-sheet'):
                        assert visual
                        route.fulfill(content_type='image/jpeg',body=image.read_bytes(),headers=cors)
                    elif path.endswith('/media'):
                        route.fulfill(content_type='video/mp4',body=f.read_bytes(),headers=cors)
                    else:
                        j=next(j for j,d in renders if path=='/v1/jobs/'+j['id'])
                        route.fulfill(json={'job':{**j,'status':'completed','output':asset(j['id'],'preview')}},headers=cors)
                elif url.startswith(BASE):
                    route.continue_()
                else:route.abort()
            pg.route('**/*',handle)
            pg.goto(BASE+'/video',wait_until='domcontentloaded',timeout=90000)
            pg.get_by_role('heading',name='Video Studio.').wait_for()
            pg.wait_for_function("document.querySelector('#vs-model').value === 'google/veo-3.1-lite'", timeout=45000)
            pg.get_by_label('Describe the shot').fill('Preserved paid mode draft')
            pg.get_by_role('button',name='Edit with references').click()
            try:pg.get_by_role('heading',name='Make the cut.').wait_for(timeout=45000)
            except Exception:
                print(pg.locator('body').inner_text()[:2500], errors, flush=True);raise
            assert not pg.get_by_label('Describe the shot').is_visible()
            assert not calls
            pg.locator('#edit-source').set_input_files(str(f));pg.locator('#edit-refs').set_input_files(str(f))
            pg.get_by_label('Creative brief').fill('Purposeful pacing')
            start=pg.get_by_role('button',name='Analyse & plan edit')
            assert start.is_disabled()
            pg.get_by_label('I have permission',exact=False).check()
            pg.get_by_label('Send my brief',exact=False).check()
            pg.get_by_label('Allow one automatic revision',exact=False).check()
            if visual:pg.get_by_label('Optional: also share',exact=False).check()
            assert start.is_enabled()
            start.click()
            if failure[0]:
                pg.get_by_role('alert').filter(has_text='private editing worker is not configured').wait_for()
                assert calls==['session'] and not renders
                print(width,'px: configured-worker fail-closed, no upload',flush=True)
            else:
                pg.get_by_text('2.00s proposed timeline').wait_for(timeout=15000)
                assert len(calls)==4,calls
                pg.get_by_text('Scene-change candidates',exact=True).first.wait_for(state='attached')
                pg.get_by_role('button',name='Render 360p preview').click()
                pg.get_by_text('Reviewer: Pass').wait_for(timeout=20000)
                assert len(renders)==2 and len(reviews)==2
                assert pg.get_by_role('button',name='Render 720p final export').is_enabled()
                assert pg.get_by_label('Edited video preview').is_visible()
                pg.get_by_role('button',name='Render 720p final export').click()
                pg.get_by_role('link',name='Download final MP4').wait_for(timeout=15000)
                assert len(renders)==3 and renders[2][1]['mode']=='final'
                with pg.expect_download() as info:pg.get_by_role('link',name='Download final MP4').click()
                assert Path(info.value.path()).read_bytes()==f.read_bytes()
                pg.on('dialog',lambda dialog:dialog.accept())
                pg.get_by_role('button',name='Discard private edit').click()
                pg.get_by_role('button',name='Analyse & plan edit').wait_for()
                assert len(deleted)==5,deleted
                print(width,'px: reference analysis, free planning, one revision, preview/review, explicit final, exact download, deletes',flush=True)
            assert TOKEN not in pg.evaluate('JSON.stringify(sessionStorage)+JSON.stringify(localStorage)')
            assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth'),(width,'overflow')
            pg.get_by_role('button',name='Generate video').focus();pg.keyboard.press('Enter')
            assert pg.get_by_label('Describe the shot').input_value()=='Preserved paid mode draft'
            assert not errors,errors
            pg.close()
        b.close()
