"""Local browser fixture, no model or remote-provider calls.
Run after mounting ExecutionPanel and starting the local dev server.
MEGAN_EXECUTION_URL can point to the integrated workspace.
"""
import os, re
from pathlib import Path
from playwright.sync_api import sync_playwright

url = os.environ.get("MEGAN_EXECUTION_URL", "http://127.0.0.1:4093/execution-fixture-check")
origin = re.match(r'^(https?://[^/]+)', url).group(1)
browser_path = os.environ.get("CHROMIUM_PATH", "/tmp/chromium")
attacks = '''<meta http-equiv="refresh" content="0;url=https://fixture.invalid/refresh">
<base href="https://fixture.invalid/">
<link rel="prefetch" href="https://fixture.invalid/prefetch">
<style>.demo{background-image:url(https://fixture.invalid/css)}</style>
<h1 class="demo" onclick="document.body.dataset.executed='yes'">Safe title</h1>
<script>document.body.dataset.executed='yes'; top.location='https://fixture.invalid/script';</script>
<img src="https://fixture.invalid/image" onerror="document.body.dataset.executed='yes'">
<img srcset="https://fixture.invalid/srcset 1x" src="https://fixture.invalid/src">
<iframe src="https://fixture.invalid/iframe"></iframe>
<a href="https://fixture.invalid/link" target="_top">Inert link</a>
<form action="https://fixture.invalid/form"><input type="text" value="sample"><button formaction="https://fixture.invalid/submit">Submit</button></form>
<svg><script>alert(1)</script></svg>'''
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=browser_path, headless=True, args=['--no-sandbox','--disable-dev-shm-usage'])
    for width, height in [(1280, 900),(390, 844)]:
        ctx = browser.new_context(viewport={"width":width,"height":height}, reduced_motion='reduce', accept_downloads=True)
        page = ctx.new_page()
        external = []
        errors = []
        page.on("pageerror",lambda err: errors.append(str(err)))
        def intercept(route):
            request = route.request.url
            if request.startswith(origin + '/') or request.startswith('data:') or request.startswith('about:'):
                return route.continue_()
            external.append(request)
            route.abort()
        page.route('**/*', intercept)
        page.goto(url.rstrip('/')+'/workspace', wait_until='networkidle')
        if not page.get_by_role('heading',name='Build, preview, export.').count():
            if width<=760:page.get_by_role('button',name='Open navigation').click()
            page.get_by_role('navigation',name='Main navigation').get_by_role('button',name='Artifacts',exact=True).click()
        page.get_by_role('heading',name='Build, preview, export.').wait_for()
        frame = page.frame_locator('iframe[title="Static artifact preview"]')
        frame.get_by_role("heading",name="Make the first impression count.").wait_for()
        assert page.locator('iframe[title="Static artifact preview"]').get_attribute('sandbox') == ''
        editor = page.get_by_role('textbox',name='Artifact source')
        editor.fill(attacks)
        page.get_by_role('button',name='Update preview').click()
        frame.get_by_role('heading',name='Safe title').wait_for()
        assert page.locator('iframe[title="Static artifact preview"]').evaluate('(frame) => frame.contentDocument === null')
        assert frame.locator('script,iframe,svg,meta[http-equiv="refresh"],base,link,[onclick],[onerror],[srcset],form,[formaction]').count()==0
        assert frame.locator('a').get_attribute('href') is None
        assert frame.get_by_role('button',name='Submit').is_disabled()
        assert frame.locator('body').get_attribute('data-executed') is None
        assert frame.locator('meta[http-equiv="Content-Security-Policy"]').count()==1
        frame.get_by_text('Inert link').click()
        assert frame.get_by_role('heading',name='Safe title').count()==1
        page.wait_for_timeout(300)
        assert not external,external
        with page.expect_download() as event:
            page.get_by_role('button',name='Export safe HTML').click()
        file = event.value
        assert file.suggested_filename.endswith('.html')
        safe = Path(file.path()).read_text()
        assert '<script>' not in safe and 'onerror=' not in safe and 'href=' not in safe
        assert 'script-src' in safe and 'Safe title' in safe
        page.get_by_text('Versions and export options',exact=True).click()
        with page.expect_download() as event:
            page.get_by_role('button',name='Download original source (.txt)').click()
        raw = event.value
        assert raw.suggested_filename.endswith('.html.txt') and Path(raw.path()).read_text()==attacks
        page.get_by_text('Start from a template',exact=True).click()
        page.once('dialog',lambda dialog: dialog.accept())
        page.get_by_role('button',name='Project brief',exact=True).click()
        frame.get_by_role('heading',name='Project brief').wait_for()
        editor.fill('# Test\n<img src=x onerror=alert(1)>')
        page.get_by_role('button',name='Update preview').click()
        frame.get_by_role('heading',name='Test').wait_for()
        assert frame.locator('img').count()==0
        page.once('dialog',lambda dialog: dialog.accept())
        page.get_by_role('button',name='Data record',exact=True).click()
        editor.fill('{"x":1}')
        page.get_by_role('button',name='Format JSON').click()
        assert editor.input_value()=='{\n  "x": 1\n}\n'
        page.once('dialog',lambda dialog: dialog.accept())
        page.get_by_role('button',name='JavaScript utility',exact=True).click()
        page.get_by_text('Advanced execution plan',exact=True).click()
        page.get_by_role('button',name='Prepare dry-run plan').click()
        page.get_by_text('node main.mjs',exact=True).wait_for()
        assert page.get_by_text('Denied; no open ports',exact=True).count()==1
        assert not page.get_by_role('button',name='Run',exact=True).count()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert not errors,errors
        assert not external,external
        print(f'{width}x{height}: static HTML attack fixture, blocked network, opaque origin, safe export, raw source text, Markdown, JSON, dry-run plan and responsive layout PASS',flush=True)
        ctx.close()
    browser.close()
