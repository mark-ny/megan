"""Mocked browser smoke: run against an already-started Megan app. No real account or network provider calls."""
import sys, json, base64, os
from playwright.sync_api import sync_playwright
url=sys.argv[1].rstrip('/')+'/intelligence-tools'
fixture='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM","/tmp/chromium"),args=['--no-sandbox'])
    for width in (1440,390,320):
        page=browser.new_page(viewport={'width':width,'height':900},accept_downloads=True)
        page.route('**/api/account',lambda r:r.fulfill(json={'user':{'id':'fixture'},'keys':{'openrouter':True,'tavily':True}}))
        calls=[]
        def vision(route):
            if route.request.method=='GET': route.fulfill(json={'models':[{'id':'vendor/model:free','name':'Fixture Vision'}]});return
            b=route.request.post_data_json; assert b['consent'] is True and b['accountId']=='fixture' and b['image'].startswith('data:image/png;base64,');calls.append('vision');route.fulfill(json={'reply':'Mock image answer','truncated':False})
        def research(route):
            b=route.request.post_data_json;assert b['consent'] is True and b['creditBudget']==2 and len(b['queries'])==2;calls.append('research');events=[{'kind':'result','index':0,'evidence':{'query':b['queries'][0],'checkedAt':'2026-12-30T00:00:00.000Z','sources':[{'id':1,'title':'Example source','url':'https://example.com/','excerpt':'Example evidence'}]}},{'kind':'done','attempted':2,'completed':1}];route.fulfill(content_type='application/x-ndjson',body='\n'.join(map(json.dumps,events))+'\n')
        page.route('**/api/tools/vision',vision);page.route('**/api/tools/research',research)
        page.goto(url);page.get_by_role('heading',name='Analyze. Explore. Verify.').wait_for()
        page.get_by_label('Upload CSV/TSV').set_input_files({'name':'fixture.csv','mimeType':'text/csv','buffer':b'name,amount\nA,2\nB,4'})
        page.get_by_label('Or paste table data').wait_for()
        page.wait_for_function("document.querySelector('textarea').value.includes('B,4')")
        page.get_by_role('button',name='Analyze locally').click();page.get_by_text('2 rows · 2 columns').wait_for()
        with page.expect_download() as d:page.get_by_role('button',name='Download CSV').click()
        assert d.value.suggested_filename=='analysis.csv'
        with page.expect_download() as d: page.get_by_role('button',name='Print-ready HTML').click()
        assert d.value.suggested_filename=='analysis.html'
        page.get_by_role('button',name='Image understanding').click();page.get_by_text('Fixture Vision').wait_for(state='attached');page.get_by_label('Choose image').set_input_files({'name':'pixel.png','mimeType':'image/png','buffer':base64.b64decode(fixture)});page.get_by_alt_text('Selected image preview').wait_for();assert page.get_by_role('button',name='Analyze image').is_disabled();page.get_by_label('I consent to sending this image').check();page.get_by_role('button',name='Analyze image').click();page.get_by_text('Mock image answer').wait_for();assert 'vision' in calls
        page.get_by_role('button',name='Research plan').click();page.get_by_label('Query 1',exact=True).fill('First query');page.get_by_label('Query 2',exact=True).fill('Second query');assert page.get_by_role('button',name='Run research plan').is_disabled();page.get_by_label('These are public queries').check();page.get_by_role('button',name='Run research plan').click();page.get_by_text('Example source').wait_for();assert 'research' in calls
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'horizontal overflow {width}'
        print(f'{width}px: local data/download, consent, mocked vision and research, responsive layout passed')
        page.close()
    browser.close()
