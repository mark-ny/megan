"""Mocked Video Studio browser flow. No provider credentials or paid calls."""
import os, json
from pathlib import Path
from playwright.sync_api import sync_playwright
BASE=os.getenv('MEGAN_VIDEO_QA_URL','http://127.0.0.1:4131')
MODEL={'id':'google/veo-3.1-lite','name':'Veo Lite','durations':[4,6,8],'resolutions':['720p','1080p'],'ratios':['9:16','16:9'],'firstFrame':True,'requiresFrame':False,'audioToggle':True,'microDollarsPerSecond':{'720p':30000,'1080p':50000}}
KEY='sk-or-v1-'+'a'*32
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
    for width,account in [(1440,True),(390,False),(320,False)]:
        page=b.new_page(viewport={'width':width,'height':900},accept_downloads=True)
        errors=[];calls=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        def route_it(route):
            url=route.request.url
            if url==BASE+'/api/account':
                route.fulfill(json={'configured':True,'user':{'id':'test-account','email':'test@example.invalid'} if account else None,'keys':{'openrouter':account}})
            elif url==BASE+'/api/video/models':
                route.fulfill(json={'models':[MODEL]})
            elif url.startswith(BASE+'/api/video/'):
                action=url.split('/')[-1];body=route.request.post_data_json;calls.append((action,body))
                assert body['accountId']==('test-account' if account else None)
                assert 'apiKey' not in body if account else body['apiKey']==KEY
                if action=='quote':
                    route.fulfill(json={'quote':'mock-quote','expiresAt':9999999999999,'model':'Veo Lite','estimatedCostUsd':.12,'duration':4,'resolution':'720p','aspectRatio':'9:16','referenceImage':False})
                elif action=='submit':
                    assert body['confirmed'] is True
                    route.fulfill(status=202,json={'job':'mock-job','status':'pending','model':MODEL['id'],'estimatedCostUsd':.12})
                elif action=='status':
                    route.fulfill(json={'status':'completed','stage':None,'progress':100,'finalCostUsd':.12,'downloadable':True,'byok':False,'expiresAt':None})
                elif action=='download':
                    route.fulfill(content_type='video/mp4',body=Path('public/megan-template/optimized/v1/hero-mobile.mp4').read_bytes())
                else: raise ValueError(action)
            elif url.startswith(BASE): route.continue_()
            else: route.abort()
        page.route('**/*',route_it)
        page.goto(BASE+'/video',wait_until='domcontentloaded',timeout=90000)
        page.get_by_role('heading',name='Video Studio.').wait_for()
        page.get_by_label('Model',exact=True).wait_for()
        page.wait_for_function("document.querySelector('#vs-model').value === 'google/veo-3.1-lite'")
        page.get_by_label('Describe the shot').fill('A paper boat moving through a quiet lake')
        if not account: page.get_by_label('OpenRouter key (this tab only)').fill(KEY)
        page.get_by_role('button',name='Review generation cost').click()
        paid=page.get_by_role('button',name='Confirm paid generation')
        paid.wait_for();assert paid.is_disabled();assert not any(c[0]=='submit' for c in calls)
        page.get_by_text('I authorize this one generation',exact=False).click()
        paid.click();page.get_by_role('button',name='Load generated video').wait_for()
        assert len([c for c in calls if c[0]=='submit'])==1
        page.get_by_role('button',name='Load generated video').click()
        page.get_by_role('link',name='Download MP4').wait_for()
        assert page.locator('video[aria-label="Generated video preview"]').count()==1
        storage=page.evaluate('JSON.stringify(sessionStorage)');assert KEY not in storage and 'paper boat' not in storage
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),(width,'overflow')
        assert 'Space Mono' in page.locator('h1').evaluate('n=>getComputedStyle(n).fontFamily')
        page.reload(wait_until='domcontentloaded')
        if not account:
            page.get_by_text('Reconnect the same key to resume polling this receipt.').wait_for()
            page.get_by_label('OpenRouter key (this tab only)').fill(KEY)
        page.get_by_role('button',name='Load generated video').wait_for()
        assert len([c for c in calls if c[0]=='submit'])==1
        assert not errors,errors
        print(width,'px: pricing, explicit consent, one job, verified receipt resume and private credentials passed',flush=True)
        page.close()
    b.close()
