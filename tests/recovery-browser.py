"""Simulated partial-code timeout and explicit recovery on desktop/mobile.
Uses intercepted fixture streams; no provider calls and no real keys."""
import json,os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_RECOVERY_URL','http://127.0.0.1:4111')
MODEL='openrouter/free'
KEY='sk-or-v1-'+'f'*32
PART='Here is the code.\n\n```html\n<div class="fixture">Hello</div>\n'
RECOVERED='```html\n<section>Complete fixture</section>\n```'
def stream(events):return ''.join(json.dumps(e)+'\n' for e in events)
def done(truncated=False):return {'type':'done','provider':'openrouter','modelId':MODEL,'latency':2,'truncated':truncated}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),headless=True,args=['--no-sandbox'])
    for width in [1440,390]:
        page=browser.new_page(viewport={'width':width,'height':844},reduced_motion='reduce')
        calls=[]
        def intercept(route):
            url=route.request.url
            if url==BASE+'/api/chat':
                calls.append(route.request.post_data_json)
                index=len(calls)
                events=[{'type':'route','modelId':MODEL,'provider':'openrouter','fallback':False,'reasoning':False},{'type':'heartbeat'}]
                if index in [1,3]:events+=[{'type':'delta','content':PART},{'type':'error','status':504,'error':'Generation reached the four-minute limit.'}]
                elif index==5:events+=[{'type':'delta','content':PART},done(True)]
                else:events+=[{'type':'delta','content':RECOVERED},done()]
                route.fulfill(content_type='application/x-ndjson',status=200,body=stream(events))
            elif url.startswith(BASE):route.continue_()
            else:route.abort()
        page.route('**/*',intercept)
        page.goto(BASE+'/workspace')
        page.get_by_role('button',name='Connect API key',exact=True).click()
        page.get_by_label('OpenRouter',exact=True).fill(KEY)
        page.get_by_role('button',name='Apply connections').click()
        page.get_by_role('checkbox',name='Auto-continue (up to 4 free parts)').uncheck()
        def send(prompt):
            page.get_by_role('textbox',name='Message Megan').fill(prompt)
            page.get_by_role('button',name='Send message').click()
        send('Build a dashboard')
        page.get_by_text('Incomplete response',exact=True).wait_for()
        assert len(calls)==1
        assert page.get_by_role('button',name='Copy partial answer').is_visible()
        page.locator('.message.assistant pre code').wait_for()
        assert page.locator('.message.assistant pre code').count()==1
        assert 'class="fixture"' in page.locator('.message.assistant pre code').inner_text()
        assert page.locator('.message.assistant.message-error').count()==0
        page.get_by_role('button',name='Continue',exact=True).click()
        page.get_by_role('complementary',name='Generated artifact').wait_for()
        page.frame_locator('iframe[title="Generated website static preview"]').get_by_text('Complete fixture',exact=True).wait_for()
        page.get_by_role('button',name='Close artifact preview').click()
        page.get_by_text('Complete fixture',exact=False).filter(has_not_text='Here is the code').last.wait_for()
        assert len(calls)==2
        assert calls[1]['messages'][0]['content']=='Build a dashboard'
        assert calls[1]['messages'][1]=={'role':'assistant','content':PART}
        assert 'Continue exactly' in calls[1]['messages'][-1]['content']
        send('Build another dashboard')
        page.get_by_role('button',name='Retry answer').wait_for()
        page.get_by_role('button',name='Retry answer').click()
        page.get_by_role('complementary',name='Generated artifact').wait_for()
        page.get_by_role('button',name='Close artifact preview').click()
        page.get_by_role('button',name='Send message').wait_for()
        assert len(calls)==4
        assert [m['content'] for m in calls[3]['messages']].count('Build another dashboard')==1
        assert calls[3]['messages'][-1]['role']=='user'
        send('One more dashboard')
        page.get_by_text('Output limit reached',exact=True).wait_for()
        assert page.get_by_role('button',name='Continue',exact=True).is_visible()
        assert len(calls)==5
        assert KEY not in page.evaluate('JSON.stringify(localStorage)+JSON.stringify(sessionStorage)')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.close()
        print(f'{width}px: partial Markdown, copy, explicit continue, retry without duplicates, output cap passed',flush=True)
    browser.close()
