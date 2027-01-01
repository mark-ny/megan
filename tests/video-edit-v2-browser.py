"""Safe local Chromium UI fixture for professional edit v2. Synthetic footage/technical audio, mocked worker/model."""
import os,time,tempfile,subprocess,copy
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MEGAN_VIDEO_EDIT_QA_URL','http://127.0.0.1:4147')
TOKEN='fixture-token-not-a-live-secret-v2-xxxxxxxx'
SOURCE='a'*32;REF='b'*32
MODEL={'id':'google/veo-3.1-lite','name':'Veo Lite','durations':[4,6],'resolutions':['720p'],'ratios':['9:16','16:9'],'firstFrame':True,'requiresFrame':False,'audioToggle':True,'microDollarsPerSecond':{'720p':30000}}
HOSTS={'railway':'http://127.0.0.1:43210','render':'http://127.0.0.1:43211','legacy':'http://127.0.0.1:43212'}
def cap(worker,available):
    profiles={'legacy':('legacy','standard',64,3,120000,4096,16777216,120,30000,12,720,86400),'railway':('railway-free','standard',12,2,20000,1280,921600,30,12000,6,720,21600),'render':('render-free-light','quick',4,1,8000,640,230400,24,6000,3,360,600)}
    profile,quality,mb,refs,dur,side,pixels,fps,out,segments,res,ttl=profiles[worker]
    return {'workerId':worker,'profile':profile,'quality':quality,'available':available,'limits':dict(maxAssetBytes=mb*1048576,maxReferences=refs,maxDurationMs=dur,maxWidth=side,maxHeight=side,maxPixels=pixels,maxFps=fps,maxOutputMs=out,maxSegments=segments,maxResolution=res,ttlSeconds=ttl)}
def observation(id,role,duration=4000,width=320,height=180):
    return {'id':id,'role':role,'durationMs':duration,'width':width,'height':height,'fps':24,'hasAudio':True,'shotsMs':[1000] if duration>1000 else [],'beatsMs':[1000,2000,3000] if role=='source' else []}
def make_plan(worker,version):
    p={'version':version,'sourceId':SOURCE,'aspect':'9:16','segments':[{'startMs':900,'endMs':3900,'speed':1,'grade':'neutral','transition':'cut'}],'rationale':'Purposeful source-only pacing.'}
    if version==2:
        p['captions']=[{'startMs':100,'endMs':1000,'text':'First frame','style':'clean'}]
        if worker=='railway':p['segments'][0]['speedRamp']=[.75,1,1.5]
    return p
def frames(plan):
    ticks={.5:60,.75:40,1:30,1.25:24,1.5:20,2:15};count=0
    for s in plan['segments']:
        r=s.get('speedRamp',[s['speed']]);n=len(r);span=s['endMs']-s['startMs']
        for i,speed in enumerate(r):
            units=(span*(i+1)//n-span*i//n)*ticks[speed]*24
            q,rem=divmod(units,30000);count+=q+(rem>15000 or rem==15000 and q%2==1)
    return count
def render_fixture(file,plan,res,td):
    # UI transport fixture only, native worker motion/typography QA is independent.
    count=frames(plan);seconds=count/24;height=1280 if res==720 else 640
    filters=[]
    for i,c in enumerate(plan.get('captions',[])):
        txt=Path(td)/(file.stem+f'-cap{i}.txt');txt.write_text(c['text'])
        filters.append(f"drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:textfile={txt}:expansion=none:fontsize={res//18}:fontcolor=white:box=1:boxcolor=black@0.7:x=(w-tw)/2:y=h*0.7:enable='between(t,{c['startMs']/1000},{c['endMs']/1000})'")
    cmd=['ffmpeg','-v','error','-f','lavfi','-i',f'color=c=navy:size={res}x{height}:rate=24','-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,1)\\,0.03)\\,0.1*sin(2*PI*700*t)\\,0):s=48000','-t',str(seconds),'-frames:v',str(count),'-c:v','libx264','-preset','ultrafast','-threads','1','-c:a','aac','-movflags','+faststart']
    if filters:cmd+=['-vf',','.join(filters)]
    subprocess.run(cmd+[str(file)],check=True)
    return {'width':res,'height':height,'durationMs':round(count*1000/24)}
with tempfile.TemporaryDirectory() as td:
    f=Path(td)/'source.webm'
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=blue:size=320x180:rate=24','-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,1)\\,0.03)\\,0.1*sin(2*PI*700*t)\\,0):s=48000','-t','4','-c:v','libvpx-vp9','-b:v','120k','-deadline','realtime','-c:a','libopus','-threads','1',str(f)],check=True)
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
        for width,scenario in [(1440,'standard'),(390,'quick'),(320,'old')]:
            worker='render' if scenario=='quick' else 'railway';host=HOSTS[worker];capability=cap(worker,True)
            version=1 if scenario=='old' else 2
            pg=b.new_page(viewport={'width':width,'height':900},accept_downloads=True)
            calls=[];renders=[];sessions=[];reviews=[];deleted=[];unexpected=[];errors=[]
            pg.on('pageerror',lambda e:errors.append(str(e)))
            def handle(route):
                req=route.request;url=req.url
                if url==BASE+'/api/account':return route.fulfill(json={'configured':True,'user':{'id':'fixture-account','email':'test@example.invalid'},'keys':{'openrouter':True}})
                if url==BASE+'/api/video/models':return route.fulfill(json={'models':[MODEL]})
                if url==BASE+'/api/video/edit/capabilities':
                    return route.fulfill(json={'configured':True,'workers':[cap(i,i!='legacy') for i in HOSTS],'defaultQuality':'standard'})
                if url==BASE+'/api/video/edit/session':
                    d=req.post_data_json;sessions.append(d);assert d['workerId']==worker and d['quality']==capability['quality']
                    feat={} if scenario=='old' else {'features':{'editPlanVersions':[1,2],'captions':True,'speedRamps':worker=='railway','beatHints':True}}
                    return route.fulfill(json={'configured':True,'workerUrl':host,'token':TOKEN,'expiresAt':int(time.time())+900,**{k:v for k,v in capability.items() if k!='available'},**feat})
                if url==BASE+'/api/video/edit/plan':
                    d=req.post_data_json;assert d['workerId']==worker and d['workerToken']==TOKEN and d['providerConsent'] and d.get('planVersion',1)==version
                    assert [a['id'] for a in d['assets']]==[SOURCE,REF] and not d.get('frames')
                    calls.append(d['mode'])
                    if d['mode']=='plan':return route.fulfill(json={'plan':make_plan(worker,version),'model':'fixture/free-model'})
                    previous=d['previousPlan'];assert previous==renders[-1][1]['plan'];reviews.append(previous)
                    revised=copy.deepcopy(previous)
                    if scenario=='standard' and len(reviews)==1:
                        revised['captions'][0]['text']='Reviewed sharper';return route.fulfill(json={'plan':revised,'model':'fixture/free-reviewer','review':{'verdict':'revise','issues':['Refine opening caption']}})
                    if scenario=='quick' and len(reviews)==1:
                        revised['captions'][0]['text']='Incorrect altered pass';return route.fulfill(json={'plan':revised,'model':'fixture/free-reviewer','review':{'verdict':'pass','issues':[]}})
                    return route.fulfill(json={'plan':previous,'model':'fixture/free-reviewer','review':{'verdict':'pass','issues':[]}})
                if url.startswith(host+'/'):
                    cors={'Access-Control-Allow-Origin':BASE,'Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS'}
                    if req.method=='OPTIONS':return route.fulfill(status=204,headers=cors)
                    assert req.headers.get('authorization')=='Bearer '+TOKEN and 'cookie' not in req.headers and TOKEN not in url
                    path=url[len(host):]
                    if req.method=='DELETE':deleted.append(path);return route.fulfill(status=204,headers=cors)
                    if path.startswith('/v1/assets?'):
                        calls.append(path);role=path.split('=')[-1];return route.fulfill(json={'asset':observation(SOURCE if role=='source' else REF,role)},headers=cors)
                    if path=='/v1/jobs':
                        d=req.post_data_json;assert d['plan']['version']==version and d['plan']['sourceId']==SOURCE
                        if scenario=='quick':assert not any('speedRamp' in s for s in d['plan']['segments'])
                        id=f'{len(renders)+1:032x}';j={'id':id,'status':'queued','mode':d['mode'],'engine':'ffmpeg-v2-fixture' if version==2 else 'ffmpeg-fixture'}
                        res=capability['limits']['maxResolution'] if d['mode']=='final' else 360
                        output=Path(td)/f'{scenario}-{id}.mp4';meta=render_fixture(output,d['plan'],res,td)
                        renders.append((j,d,output,meta));return route.fulfill(json={'job':j},headers=cors)
                    j,d,output,meta=next(x for x in renders if x[0]['id'] in path)
                    if path.endswith('/media'):return route.fulfill(content_type='video/mp4',body=output.read_bytes(),headers=cors)
                    return route.fulfill(json={'job':{**j,'status':'completed','output':observation(j['id'],'preview',meta['durationMs'],meta['width'],meta['height'])}},headers=cors)
                if url.startswith(BASE):return route.continue_()
                unexpected.append(url);return route.abort()
            pg.route('**/*',handle);pg.goto(BASE+'/video',wait_until='domcontentloaded',timeout=120000)
            pg.wait_for_function("document.querySelector('#vs-model')?.value === 'google/veo-3.1-lite'",timeout=45000)
            pg.get_by_label('Describe the shot').fill('Keep paid draft')
            pg.get_by_role('button',name='Edit with references').click();pg.get_by_text('Standard configured',exact=False).wait_for(timeout=45000)
            if scenario=='quick':pg.get_by_role('radio',name='Quick',exact=False).check()
            pg.locator('#edit-source').set_input_files(str(f));pg.locator('#edit-refs').set_input_files(str(f))
            pg.get_by_label('Creative brief').fill('Start with purposeful source cuts')
            pg.get_by_label('I have permission',exact=False).check();pg.get_by_label('Send my brief',exact=False).check()
            if scenario=='standard':pg.get_by_label('Allow one automatic revision',exact=False).check()
            check=pg.get_by_role('button',name='Check professional features');expect(check).to_be_enabled(timeout=12000);check.click()
            toggle=pg.get_by_role('radio',name='Professional timeline',exact=False);toggle.wait_for(timeout=12000)
            assert len(sessions)==1 and not calls and not renders
            if scenario=='old':
                expect(toggle).to_be_disabled();pg.get_by_text('Professional creative features are unavailable',exact=False).wait_for()
                assert pg.get_by_role('radio',name='Basic cut',exact=False).is_checked()
            else:expect(toggle).to_be_enabled();toggle.check()
            pg.get_by_role('button',name='Analyse & plan edit').click();pg.get_by_text('proposed timeline',exact=False).wait_for(timeout=15000)
            assert len(sessions)==1 and len(calls)==3
            preview=pg.get_by_role('button',name='Render 360p preview')
            if version==2:
                expect(pg.get_by_role('region',name='Source audio cues')).to_contain_text('Approximate energy onsets')
                pg.get_by_role('button',name='Snap start · 1.00s').click();expect(pg.get_by_role('spinbutton',name='Start (s)',exact=True)).to_have_value('1')
                pg.get_by_role('textbox',name='Caption 1 text').fill('No markup <bad>');expect(preview).to_be_disabled()
                pg.get_by_role('textbox',name='Caption 1 text').fill('Sharper scene')
                pg.get_by_role('combobox',name='Caption 1 style').select_option('kinetic')
                pg.get_by_role('spinbutton',name='Caption 1 end').fill('1.1')
                if scenario=='standard':
                    motion=pg.get_by_role('combobox',name='Speed motion clip 1');motion.select_option('rise4')
                    pg.get_by_role('combobox',name='Clip 1 ramp step 2').select_option('2');expect(preview).to_be_disabled()
                    pg.get_by_role('combobox',name='Clip 1 ramp step 2').select_option('0.75')
                else:
                    assert not pg.get_by_role('combobox',name='Speed motion clip 1').count()
                    pg.get_by_role('button',name='＋ Add').click()
                    expect(preview).to_be_disabled()
                    pg.get_by_role('textbox',name='Caption 2 text').fill('Next scene')
                    expect(pg.get_by_role('button',name='＋ Add')).to_be_disabled()
            else:
                assert not pg.get_by_role('region',name='Output captions').count()
            expect(preview).to_be_enabled();preview.click()
            if scenario=='quick':
                pg.get_by_role('alert').filter(has_text='Review changed the approved timeline on a PASS').wait_for(timeout=25000)
                assert not pg.get_by_role('button',name='Render 360p final export').count()
                pg.get_by_role('button',name='Retry output / review').click()
            pg.get_by_text('Reviewer: Pass').wait_for(timeout=35000)
            if scenario=='standard':assert len(reviews)==2 and len(renders)==2 and renders[-1][1]['plan']['captions'][0]['text']=='Reviewed sharper'
            if scenario=='quick':assert len(reviews)==2 and len(renders)==1
            verify=pg.get_by_label('Edited video preview')
            expect(verify).to_be_visible();assert verify.get_attribute('src').startswith('blob:')
            res=capability['limits']['maxResolution'];pg.get_by_role('button',name=f'Render {res}p final export').click()
            pg.get_by_role('link',name='Download final MP4').wait_for(timeout=20000)
            with pg.expect_download() as info:pg.get_by_role('link',name='Download final MP4').click()
            assert Path(info.value.path()).read_bytes()==renders[-1][2].read_bytes()
            assert renders[-1][1]['plan']==reviews[-1] and len(sessions)==1
            assert TOKEN not in pg.evaluate('JSON.stringify(localStorage)+JSON.stringify(sessionStorage)')
            assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            pg.on('dialog',lambda dialog:dialog.accept());pg.get_by_role('button',name='Discard private edit').click();expect(pg.get_by_role('button',name='Analyse & plan edit')).to_be_visible()
            assert len(deleted)==len(renders)+2
            pg.get_by_role('button',name='Generate video').focus();pg.keyboard.press('Enter');assert pg.get_by_label('Describe the shot').input_value()=='Keep paid draft'
            assert not errors and not unexpected,(errors,unexpected)
            print(width,scenario,('explicit v2 draft controls and full-plan review' if version==2 else 'unsupported v2; explicit Basic v1 continuation')+', exact pinned MP4 export; paid draft preserved',flush=True)
            pg.close()
        b.close()
