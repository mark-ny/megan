"""Visual regression checks for the supplied landing design across Megan.
No real credentials, OTP, model calls or external network requests."""
import os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_THEME_QA_URL','http://127.0.0.1:4098').rstrip('/')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
    for width,height in [(1440,900),(768,900),(390,844),(320,700)]:
        page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        def route_it(route):
            if route.request.url.startswith(BASE+'/api/account'):
                route.fulfill(json={'configured':True,'user':None,'keys':{'openrouter':False,'google':False}})
            elif route.request.url.startswith(BASE): route.continue_()
            else: route.abort()
        page.route('**/*',route_it)
        def check(node,desc):
            node.wait_for(state='visible')
            assert node.is_visible(),(width,desc)
            assert 'Space Mono' in node.evaluate('n=>getComputedStyle(n).fontFamily'),(width,desc,node.evaluate('n=>getComputedStyle(n).fontFamily'))
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,desc,'overflow')
        page.goto(BASE+'/')
        check(page.locator('.megan-template h1').first,'landing')
        page.evaluate('document.fonts.ready')
        assert page.evaluate("document.fonts.check('16px Space Mono')")
        page.goto(BASE+'/workspace')
        page.locator('.motion-copy h1').wait_for()
        check(page.locator('.motion-copy h1'),'chat heading')
        assert page.locator('.workspace-visual img').evaluate('n=>n.complete&&n.naturalWidth===960')
        assert page.locator('.megan-shell').evaluate("n=>getComputedStyle(n).backgroundColor")=='rgb(0, 0, 0)'
        page.locator('.topbar-actions').get_by_role('button',name='Sign in',exact=True).click()
        check(page.get_by_role('heading',name='Sign in or create account'),'sign in')
        page.get_by_role('button',name='Cancel').click()
        page.get_by_role('button',name='Connect API key',exact=True).click()
        check(page.get_by_role('heading',name='Connect your models'),'connections')
        assert page.locator('.key-modal input[type=checkbox]').evaluate_all('ns=>ns.every(n=>n.getBoundingClientRect().width<=20)')
        page.get_by_role('button',name='Close',exact=True).click()
        if width in [1440,390]:page.screenshot(path=f'/tmp/megan-theme-chat-{width}.png')
        for label in ['Compare models','Model library','Knowledge','Artifacts','Agents']:
            if width<=760:page.get_by_role('button',name='Open navigation').click()
            page.get_by_role('navigation',name='Main navigation').get_by_role('button',name=label,exact=True).click()
            heading=page.locator('.megan-main .section-view:visible h1, .megan-main .section-view:visible #agents-title').first
            heading.wait_for()
            check(heading,label)
            if width==390:
                assert page.locator('.megan-main .section-view:visible').first.evaluate('n=>n.scrollWidth <= n.clientWidth+1'),(width,label,'main overflow')
        page.goto(BASE+'/privacy')
        check(page.locator('.document-content h1'),'privacy')
        assert page.goto(BASE+'/test-missing-page').status==404
        check(page.locator('.document-content h1'),'not found')
        assert not errors,errors
        page.close()
        print(f'{width}px: all views, exact font, black canvas, dialogs and privacy passed',flush=True)
    browser.close()
