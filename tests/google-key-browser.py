"""Connection UI regression with synthetic Google credentials and mocked account
status/save. Never calls Google, sends an OTP, or writes a live account."""
import os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_GOOGLE_QA_URL','http://127.0.0.1:4101')
AUTH='AQ.'+'fixture_test_'.join(['a']*14)
LEGACY='AIza'+'x'*35
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),headless=True,args=['--no-sandbox'])
    for width, key in [(1440, AUTH),(390,LEGACY),(390,AUTH)]:
        page=browser.new_page(viewport={'width':width,'height':844},reduced_motion='reduce')
        calls=[]
        def intercept(route):
            url=route.request.url
            if url==BASE+'/api/account':
                route.fulfill(json={'configured':True,'user':{'id':'fixture-account','email':'fixture@example.invalid'},'keys':{'openrouter':False,'google':False},'vaultAvailable':True})
            elif url==BASE+'/api/account/connections':
                calls.append(route.request.post_data_json)
                route.fulfill(json={'keys':{'openrouter':False,'google':True}})
            elif url.startswith(BASE):route.continue_()
            else:route.abort()
        page.route('**/*',intercept)
        page.goto(BASE+'/workspace')
        page.get_by_text('Signed in',exact=True).wait_for(state='attached')
        page.get_by_role('button',name='Connect API key',exact=True).click()
        page.get_by_label('Google AI Studio',exact=True).fill('not-a-key')
        page.get_by_role('checkbox',name='Save new keys to my account',exact=False).check()
        page.get_by_role('button',name='Apply connections').click()
        page.get_by_role('alert').filter(has_text='Google AI Studio key format').wait_for()
        assert not calls
        page.get_by_label('Google AI Studio',exact=True).fill(key)
        page.get_by_role('button',name='Apply connections').click()
        page.get_by_text('Keys saved privately to your account.',exact=False).wait_for()
        assert calls==[{'accountId':'fixture-account','google':key}]
        assert key not in page.evaluate('JSON.stringify(localStorage)+JSON.stringify(sessionStorage)')
        page.locator('.topbar-actions').get_by_role('button',name='Connections',exact=True).click()
        assert page.get_by_text('Saved in your account',exact=True).is_visible()
        assert page.locator('#google-key').input_value()==''
        page.close()
        print(f'{width}px: format check, save, status, no persisted plaintext passed',flush=True)
    browser.close()
