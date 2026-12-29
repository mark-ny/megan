"""Real Megan workspace, deterministic model stream and account fixtures.
No provider requests, external scripts, database mutation or paid inference."""
import json, os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_ARTIFACT_URL','http://127.0.0.1:4163')
page_html='<!DOCTYPE html><html><head><title>Fixture</title></head><body><main><h1>Coastal Studio</h1><a href="https://evil.invalid" onclick="window.top.__unsafe=1">Read</a><img src="https://evil.invalid/image.png" alt="External"><form action="https://evil.invalid"><input value="Test"><button>Send</button></form><script>window.top.__unsafe=1</script></main></body></html>'
fence=lambda kind,s:'```'+kind+'\n'+s+'\n```'
full=fence('html',page_html)+'\n'+fence('css','body { background-color: rgb(4, 18, 37); color: #fff; } main { padding: 20px; background-image:url(https://evil.invalid/background.png); }')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':850},reduced_motion='reduce',accept_downloads=True)
  external=[]
  def route(r):
   u=urlparse(r.request.url)
   if not r.request.url.startswith(base):
    external.append(r.request.url);return r.abort()
   if u.path=='/api/account':return r.fulfill(status=200,content_type='application/json',body=json.dumps({'configured':True,'user':{'id':'fixture-preview','email':'test@example.invalid'},'keys':{'openrouter':True,'google':False}}))
   if u.path=='/api/health':return r.fulfill(status=200,content_type='application/json',body=json.dumps({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{}}))
   return r.continue_()
  page.route('**/*',route)
  page.add_init_script('''(() => {
    const full='''+json.dumps(full)+''',original=window.fetch.bind(window);window.__fixtureCalls=0;
    window.fetch=(url,opts)=>{
      if(!String(url).endsWith('/api/chat'))return original(url,opts);
      const request=JSON.parse(opts.body);const prompt=request.messages.at(-1).content;window.__fixtureCalls++;
      const answer=prompt.includes('CSS only')?'\\x60\\x60\\x60css\\n.card { background: red; }\\n\\x60\\x60\\x60':prompt.includes('incomplete')?'\\x60\\x60\\x60html\\n<div>unfinished':prompt.includes('plain')?'A normal response.':prompt.includes('other language')?'\\x60\\x60\\x60js\\nconsole.log("hi")\\n\\x60\\x60\\x60':full;
      const encoder=new TextEncoder();
      const stream=new ReadableStream({start(c){
        const send=o=>c.enqueue(encoder.encode(JSON.stringify(o)+'\\n'));
        send({type:'route',provider:'openrouter',modelId:'openrouter/free',fallback:false,reasoning:false});
        // Deliberately leave the first code fence incomplete until the delay.
        send({type:'delta',content:answer.slice(0,Math.min(30,answer.length))});
        setTimeout(()=>{send({type:'delta',content:answer.slice(30)});send({type:'done',provider:'openrouter',modelId:'openrouter/free',latency:1,truncated:false});c.close()},1500);
      }});
      return Promise.resolve(new Response(stream,{headers:{'Content-Type':'application/x-ndjson'}}));
    }
  })()''')
  page.goto(base+'/workspace')
  page.get_by_text('test@example.invalid').wait_for(state='attached')
  box=page.get_by_role('textbox',name='Message Megan');panel=page.get_by_role('complementary',name='Generated artifact')
  def send(text):
   box.fill(text);page.get_by_role('button',name='Send message').click()
  send('Create a landing page with HTML and CSS')
  page.get_by_role('button',name='Stop response').wait_for()
  assert panel.count()==0, 'panel must not open on incomplete streaming fence'
  panel.wait_for()
  iframe=panel.locator('iframe')
  iframe.wait_for()
  frame=page.frame_locator('iframe[title="Generated website static preview"]')
  frame.get_by_role('heading',name='Coastal Studio').wait_for()
  assert iframe.get_attribute('sandbox')==''
  assert frame.locator('script').count()==0 and frame.locator('form').count()==0
  assert frame.locator('input').is_disabled()
  assert frame.locator('a').get_attribute('href') is None
  assert frame.locator('img').get_attribute('src') is None
  assert frame.locator('body').evaluate("el=>getComputedStyle(el).backgroundColor")=='rgb(4, 18, 37)'
  assert frame.locator('body').evaluate("""el=>{try{window.parent.document;return false}catch{return true}}""")
  assert not page.evaluate('Boolean(window.__unsafe)')
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
  if width==1440:
   assert box.is_visible()
   assert panel.bounding_box()['x']>box.bounding_box()['x']
  else:
   assert not box.is_visible()
  panel.get_by_role('button',name='Code',exact=True).click()
  editor=panel.get_by_role('textbox',name='Generated artifact source')
  assert 'background-color: rgb(4, 18, 37)' in editor.input_value()
  editor.fill(editor.input_value().replace('Coastal Studio','Edited Studio'))
  panel.get_by_role('button',name='Update preview').click()
  frame.get_by_role('heading',name='Edited Studio').wait_for()
  with page.expect_download() as download:
   panel.get_by_role('button',name='Download safe HTML').click()
  assert download.value.suggested_filename.endswith('.html')
  content=open(download.value.path()).read()
  assert 'Edited Studio' in content and '<script>' not in content and 'Content-Security-Policy' in content
  panel.get_by_role('button',name='Close artifact preview').click()
  box.wait_for()
  assert panel.count()==0
  page.get_by_role('button',name='Open artifact preview').click()
  panel.wait_for()
  panel.get_by_role('button',name='Close artifact preview').click()
  send('plain response');page.get_by_text('A normal response.').wait_for()
  page.get_by_role('button',name='Send message').wait_for()
  assert panel.count()==0
  send('incomplete HTML');page.get_by_role('button',name='Send message').wait_for()
  assert panel.count()==0
  send('other language');page.get_by_role('button',name='Send message').wait_for()
  assert panel.count()==0
  send('CSS only');panel.wait_for()
  panel.get_by_text('CSS-only demo:',exact=False).wait_for()
  frame.get_by_role('heading',name='Style preview').wait_for()
  assert frame.locator('.card').evaluate("el=>getComputedStyle(el).backgroundColor")=='rgb(255, 0, 0)'
  assert not [u for u in external if 'evil.invalid' in u], external
  panel.get_by_role('button',name='Close artifact preview').click()
  assert page.evaluate('window.__fixtureCalls')==5
  print(f'PASS {width}px: streamed complete HTML/CSS, edit, export, close/reopen, no incomplete/prose/JS preview; CSS-only sample; opaque sandbox and no attempted external requests',flush=True)
  page.close()
 browser.close()
