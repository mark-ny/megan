import json,os,urllib.request,urllib.error
from playwright.sync_api import sync_playwright
base=os.environ['MEGAN_QA_URL'].rstrip('/')
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def request(path,body=None,origin=None):
    headers={} if body is None else {'Content-Type':'application/json'}
    if origin:headers['Origin']=origin
    req=urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else None,headers=headers)
    try:
        with opener.open(req,timeout=15) as r:return r.status,json.load(r)
    except urllib.error.HTTPError as e:return e.code,json.load(e)
assert request('/api/account')[1]['configured'] is True
assert request('/api/account/connections',{'accountId':'not-verified','openrouter':'sk-or-v1-'+'x'*64},base)[0]==401
assert request('/api/account/connections',{},'https://evil.invalid')[0]==403
assert request('/api/chat',{'provider':'openrouter','modelId':'openrouter/free','messages':[{'role':'user','content':'Test only'}],'accountId':'fake'},base)[0]==401
assert request('/api/auth/admin/list-users')[0]==404
print('Guest vault status; cross-origin, unauthorized inference and auth admin endpoint denial: PASS',flush=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'],headless=True)
    for width in [1440,390]:
        page=browser.new_page(viewport={'width':width,'height':844},reduced_motion='reduce')
        page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base) else route.abort())
        page.goto(base+'/')
        for section in ['hero','cine','metrics','tech','arch']:assert page.locator('#'+section).count()==1
        assert page.locator('footer').count()==1
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.get_by_role('link',name='Open Workspace').filter(visible=True).click()
        page.locator('.topbar-actions').get_by_role('button',name='Sign in',exact=True).click()
        page.get_by_role('heading',name='Sign in or create account').wait_for()
        page.get_by_label('Email address').fill('draft@example.invalid')
        assert page.get_by_role('button',name='Send sign-in code').is_enabled()
        page.get_by_role('button',name='Cancel').click()
        page.get_by_role('button',name='Connect API key',exact=True).click()
        assert page.get_by_role('button',name='Sign in to sync keys').is_visible()
        page.close()
    browser.close()
print('Desktop and mobile integrated landing, workspace and account UI PASS; no OTP sent',flush=True)
