"""Mock quota, manual merged Continue, retry, artifact preview and user cancellation."""
import json,os
from playwright.sync_api import sync_playwright
BASE=os.environ.get('MEGAN_RECOVERY_URL','http://127.0.0.1:4111')
MODEL='openrouter/free'
KEY='sk-or-v1-'+'f'*32
PART='Here is the code.\n\n```html\n<!DOCTYPE html><html><body><div class="fixture">Hello</div>\n'
REST='<section>Complete fixture</section></body></html>\n```'
RECOVERED='```html\n<!DOCTYPE html><html><body><section>Complete fixture</section></body></html>\n```'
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
    calls.append(route.request.post_data_json);index=len(calls)
    events=[{'type':'route','provider':'openrouter','modelId':MODEL,'fallback':False,'reasoning':True}]
    if index in [1,3]:events+=[{'type':'delta','content':PART},{'type':'error','status':429,'error':'Provider quota reached.'}]
    elif index==2:events+=[{'type':'delta','content':REST},done()]
    else:events+=[{'type':'delta','content':RECOVERED},done()]
    route.fulfill(content_type='application/x-ndjson',status=200,body=stream(events))
   elif url.startswith(BASE):route.continue_()
   else:route.abort()
  page.route('**/*',intercept)
  page.goto(BASE+'/workspace')
  page.get_by_role('button',name='Connect API key',exact=True).click()
  page.get_by_label('OpenRouter',exact=True).fill(KEY)
  page.get_by_role('button',name='Apply connections').click()
  def send(prompt):
   page.get_by_role('textbox',name='Message Megan').fill(prompt)
   page.get_by_role('button',name='Send message').click()
  send('Build a dashboard')
  page.get_by_text('Incomplete response',exact=True).wait_for()
  assert len(calls)==1
  assert page.get_by_role('button',name='Copy partial answer').is_visible()
  page.locator('.message.assistant pre code').wait_for()
  assert 'class="fixture"' in page.locator('.message.assistant pre code').inner_text()
  page.get_by_role('button',name='Continue',exact=True).click()
  page.get_by_role('complementary',name='Generated artifact').wait_for()
  page.frame_locator('iframe[title="Generated website static preview"]').get_by_text('Complete fixture',exact=True).wait_for()
  page.get_by_role('button',name='Close artifact preview').click()
  assert len(calls)==2
  assert page.locator('.message.user').count()==1 and page.locator('.message.assistant').count()==1
  assert page.locator('.message.assistant pre code').count()==1
  assert 'class="fixture"' in page.locator('.message.assistant pre code').inner_text()
  assert 'Complete fixture' in page.locator('.message.assistant pre code').inner_text()
  assert calls[1]['messages'][0]['content']=='Build a dashboard'
  assert calls[1]['messages'][1]=={'role':'assistant','content':PART}
  assert 'Do not emit another opening fence' in calls[1]['messages'][-1]['content']
  send('Build another dashboard')
  page.get_by_role('button',name='Retry answer').wait_for()
  assert len(calls)==3
  page.get_by_role('button',name='Retry answer').click()
  page.get_by_role('complementary',name='Generated artifact').wait_for()
  page.get_by_role('button',name='Close artifact preview').click()
  page.get_by_role('button',name='Send message').wait_for()
  assert len(calls)==4
  assert [m['content'] for m in calls[3]['messages']].count('Build another dashboard')==1
  assert page.locator('.message.user').count()==2 and page.locator('.message.assistant').count()==2
  assert KEY not in page.evaluate('JSON.stringify(localStorage)+JSON.stringify(sessionStorage)')
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  # A real ReadableStream controlled in the browser lets us stop mid-response.
  page.evaluate(r"""() => {
    const original=window.fetch.bind(window); window.__stopCalls=0;
    window.fetch=(url,opts)=>{
     if(!String(url).endsWith('/api/chat'))return original(url,opts);
     window.__stopCalls++;
     const enc=new TextEncoder();
     const body=new ReadableStream({start(c){
       c.enqueue(enc.encode(JSON.stringify({type:'route',provider:'openrouter',modelId:'openrouter/free',fallback:false,reasoning:true})+'\n'));
       c.enqueue(enc.encode(JSON.stringify({type:'delta',content:'Visible partial before Stop'})+'\n'));
       opts.signal.addEventListener('abort',()=>c.error(new DOMException('Stopped','AbortError')),{once:true});
     }});
     return Promise.resolve(new Response(body,{headers:{'Content-Type':'application/x-ndjson'}}));
    };
  }""")
  send('Stop this answer')
  page.get_by_text('Visible partial before Stop',exact=True).wait_for()
  page.get_by_role('button',name='Stop response').click()
  page.get_by_text('Response stopped.',exact=True).wait_for()
  assert page.evaluate('window.__stopCalls')==1
  assert page.locator('.message.assistant').last.inner_text().count('Visible partial before Stop')==1
  page.close()
  print(f'{width}px: quota stops, partial retained, manual Continue merged code + preview, retry and Stop passed',flush=True)
 browser.close()
