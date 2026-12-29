"""Run against local Next server, using private catalog fixture supplied separately."""
import os, json
from playwright.sync_api import sync_playwright
url=os.getenv('MEGAN_MACRO_QA_URL','http://127.0.0.1:3186')
catalog_path=os.environ['MEGAN_MACRO_QA_CATALOG']
password=os.getenv('MEGAN_MACRO_QA_PASSWORD')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),headless=True,args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':1280,'height':900},**({'http_credentials':{'username':'megan','password':password}} if password else {}))
    attempts=[]
    def request(route):
        if not route.request.url.startswith(url):
            attempts.append(route.request.url);route.abort()
        else:route.continue_()
    context.route('**/*',request)
    page=context.new_page()
    page.goto(url)
    if password:
        direct=context.request.get(url+'/api/macro-skills')
        assert direct.status==200, direct.status
        assert len(direct.json()['catalog']['entries'])==128
        assert context.request.get(url+'/api/macro-skills?inspect=../bad').status==404
        assert context.request.get(url+'/api/macro-skills?inspect=whisper').status==503
        unauth=p.request.new_context()
        assert unauth.get(url+'/api/macro-skills').status==401
        unauth.dispose()
    page.get_by_role('button',name='Artifacts',exact=True).click()
    page.get_by_label('Import Macro catalog').set_input_files(catalog_path)
    page.get_by_text('128 skills',exact=True).wait_for()
    page.get_by_label('Search all 128 skills').fill('whisper')
    options=page.get_by_label('Select catalog skill').locator('option').all_text_contents()
    assert 'whisper' in options and 'whisperx' in options
    page.get_by_label('Select catalog skill').select_option('whisper')
    assert page.get_by_text('No executable adapter for this skill.',exact=False).count()>0
    page.get_by_label('Operation').select_option('shot-list')
    page.get_by_label('Input',exact=True).fill('<script>alert(1)</script>\nSecond shot')
    page.get_by_role('button',name='Run local helper').click()
    assert page.get_by_label('Local helper result').inner_text()=='01 | <script>alert(1)</script>\n02 | Second shot'
    page.get_by_role('button',name='Chat',exact=True).click()
    page.get_by_label('Message Megan').fill('Use whisper for audio transcript')
    page.get_by_label('Automatic Macro skill matches').get_by_text('whisper',exact=False).wait_for()
    assert not attempts, 'Any external browser attempts: '+str(attempts)
    page.get_by_role('button',name='Artifacts',exact=True).click()
    page.get_by_role('button',name='Clear catalog').click()
    page.get_by_text('Local subset',exact=True).wait_for()
    if password:
        page.get_by_role('button',name='Load owner registry').click()
        page.get_by_text('128 skills',exact=True).wait_for()
    else:
        assert context.request.get(url+'/api/macro-skills').status==401
    browser.close()
print('Macro catalog browser + API smoke passed', 'owner' if password else 'guest')
