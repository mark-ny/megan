"""Run against local Next server, using private catalog fixture supplied separately."""
import os, json
from playwright.sync_api import sync_playwright
url=os.getenv('MEGAN_MACRO_QA_URL','http://127.0.0.1:3186')
catalog_path=os.environ['MEGAN_MACRO_QA_CATALOG']
password=os.getenv('MEGAN_MACRO_QA_PASSWORD')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),headless=True,args=['--no-sandbox'])
    mobile=os.getenv('MEGAN_MACRO_QA_MOBILE')=='1'
    context=browser.new_context(viewport={'width':390,'height':844} if mobile else {'width':1280,'height':900},is_mobile=mobile,has_touch=mobile,**({'http_credentials':{'username':'megan','password':password}} if password else {}))
    attempts=[]
    def request(route):
        if not route.request.url.startswith(url):
            attempts.append(route.request.url);route.abort()
        else:route.continue_()
    context.route('**/*',request)
    page=context.new_page()
    if mobile:
        page.add_init_script("File.prototype.text = function(){ return Promise.reject(new Error('simulated mobile read failure')) }")
    page.goto(url.rstrip('/')+'/workspace')
    if password:
        direct=context.request.get(url+'/api/macro-skills')
        assert direct.status==200, direct.status
        assert len(direct.json()['catalog']['entries'])==128
        assert context.request.get(url+'/api/macro-skills?inspect=../bad').status==404
        assert context.request.get(url+'/api/macro-skills?inspect=whisper').status==503
        unauth=p.request.new_context()
        assert unauth.get(url+'/api/macro-skills').status==401
        unauth.dispose()
    if mobile:page.get_by_role('button',name='Open navigation').click()
    page.get_by_role('button',name='Artifacts',exact=True).click()
    if mobile:
        raw=open(catalog_path,'rb').read()
        page.get_by_label('Import Macro catalog').set_input_files({'name':'broken.json','mimeType':'application/json','buffer':b'{broken'})
        page.get_by_text('The file is not complete JSON.',exact=False).wait_for()
        page.get_by_label('Import Macro catalog').set_input_files({'name':'catalog','mimeType':'application/octet-stream','buffer':raw})
    else:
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
    if mobile:page.get_by_role('button',name='Open navigation').click()
    page.get_by_role('button',name='Chat',exact=True).click()
    page.get_by_label('Message Megan').fill('Use whisper for audio transcript')
    page.get_by_label('Automatic Macro skill matches').get_by_text('whisper',exact=False).wait_for()
    assert not attempts, 'Any external browser attempts: '+str(attempts)
    if mobile:page.get_by_role('button',name='Open navigation').click()
    page.get_by_role('button',name='Artifacts',exact=True).click()
    page.get_by_role('button',name='Clear catalog').click()
    page.get_by_text('Local subset',exact=True).wait_for()
    if mobile:
        page.get_by_text('Import by pasting JSON instead',exact=True).click()
        page.get_by_label('Catalog JSON',exact=True).fill('```json\n'+raw.decode()+'\n```')
        page.get_by_role('button',name='Import pasted catalog').click()
        page.get_by_text('128 skills',exact=True).wait_for()
        page.get_by_role('button',name='Clear catalog').click()
        page.get_by_text('Local subset',exact=True).wait_for()
    if password:
        page.get_by_role('button',name='Load owner registry').click()
        page.get_by_text('128 skills',exact=True).wait_for()
    else:
        assert context.request.get(url+'/api/macro-skills').status==401
    browser.close()
print('Macro catalog browser + API smoke passed', 'owner' if password else 'guest')
