"""Local mocked UI verification; no external inference or real keys."""
import json, os
from playwright.sync_api import sync_playwright, expect

url=os.environ.get('MEGAN_REASONING_URL','http://127.0.0.1:4131')
controls={
    mode:dict(kind='effort',value=effort,maxOutput=8192,label=effort+' effort')
    for mode,effort in [('fast','low'),('balanced','medium'),('deep','max')]
}
catalog={
    'openrouter':[dict(id='example/depth:free',name='Reasoning fixture',provider='openrouter',contextLength=100000,source='live-zero-price',controls=controls)],
    'google':[dict(id='gemini-helium',name='Google fixture',provider='google',contextLength=100000,source='documented',controls=controls)],
    'openrouterVerified':True
}
calls=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1440,'height':900})
    def response(route,value):
        route.fulfill(content_type='application/json',body=json.dumps(value))
    page.route('**/api/reasoning/models',lambda r:response(r,catalog))
    page.route('**/api/account',lambda r:response(r,{'user':{'id':'mock-account','email':'mock@example.test'},'keys':{'openrouter':True,'google':True}}))
    page.route('**/api/health',lambda r:response(r,{'serverKeys':{'openrouter':False,'google':False}}))
    def chat(route):
        body=route.request.post_data_json
        calls.append(body)
        events=[{'type':'route','provider':body['provider'],'modelId':body['modelId'],'fallback':False,'reasoning':True,'reasoningControl':'max effort'}, {'type':'delta','content':'**Verified answer.**'}, {'type':'done','provider':body['provider'],'modelId':body['modelId'],'reply':'Verified answer.','truncated':len(calls)==1}]
        route.fulfill(content_type='application/x-ndjson',body='\n'.join(json.dumps(e) for e in events)+'\n')
    page.route('**/api/chat',chat)
    page.goto(url+'/reasoning')
    expect(page.get_by_role('heading',name='Think beyond the first answer.')).to_be_visible()
    expect(page.get_by_text('Saved account key')).to_be_visible()
    page.get_by_role('button',name='Deep').click()
    page.get_by_label('Reasoning model',exact=True).select_option('example/depth:free')
    page.get_by_label('What should we work through?').fill('Explain a tricky problem.')
    page.get_by_role('button',name='Reason through').click()
    expect(page.get_by_text('Verified answer.')).to_be_visible()
    expect(page.get_by_text('Partial answer',exact=True)).to_be_visible()
    assert calls[0]['reasoningMode']=='deep' and calls[0]['allowFallback'] is False and calls[0]['modelId']=='example/depth:free'
    page.get_by_role('button',name='Continue answer').click()
    expect(page.get_by_text('Complete',exact=True)).to_be_visible()
    assert len(calls[1]['messages'])==3
    page.get_by_role('button',name='Google AI Studio').click()
    expect(page.get_by_role('button',name='Reason through')).to_be_disabled()
    page.get_by_label('I confirm my Google AI Studio quota and billing. This generation may incur charges.').check()
    page.get_by_role('button',name='Reason through').click()
    expect(page.get_by_text('Complete',exact=True)).to_be_visible()
    assert calls[2]['allowGoogle'] is True
    expect(page.get_by_label('I confirm my Google AI Studio quota and billing. This generation may incur charges.')).not_to_be_checked()
    expect(page.get_by_role('button',name='Reason through')).to_be_disabled()
    page.screenshot(path='/tmp/megan-reasoning-desktop.png',full_page=True)
    page.set_viewport_size({'width':390,'height':844})
    page.screenshot(path='/tmp/megan-reasoning-mobile.png',full_page=True)
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    assert len(calls)==3
    browser.close()
print('PASS: reasoner desktop/mobile, exact depth/model request, manual continuation, Google consent reset and no horizontal overflow.')
