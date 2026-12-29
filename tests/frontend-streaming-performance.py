"""Controlled streaming UI: no real provider connections, keys, or charges."""
import json,os
from playwright.sync_api import sync_playwright
base=os.environ.get('MEGAN_FRONTEND_URL','http://127.0.0.1:4154')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1200,'height':800},reduced_motion='reduce')
 page.route('**/*',lambda r: r.continue_() if r.request.url.startswith(base) and '/api/chat' not in r.request.url else r.abort())
 page.add_init_script(r"""(() => {
 const fetchOriginal=window.fetch.bind(window);window.__fixtureCalls=0;
 window.fetch=(url,opts)=>{
  if(!String(url).endsWith('/api/chat'))return fetchOriginal(url,opts);
  const n=++window.__fixtureCalls;const enc=new TextEncoder();const body=JSON.parse(opts.body);
  let i=0;let timer;
  const stream=new ReadableStream({start(c){
   const send=x=>c.enqueue(enc.encode(JSON.stringify(x)+'\n'));
   send({type:'route',provider:'openrouter',modelId:body.modelId,fallback:false,reasoning:false});
   timer=setInterval(()=>{
    i++;
    send({type:'delta',content:'**Section '+i+'** • '+('A readable paragraph to test a long reply. '.repeat(12))+'\n\n'});
    if(i===60){send({type:'done',provider:'openrouter',modelId:body.modelId,latency:1,truncated:false});clearInterval(timer);c.close();}
   },25);opts.signal?.addEventListener('abort',()=>{clearInterval(timer);c.error(new DOMException('Stopped','AbortError'));},{once:true});
  },cancel(){clearInterval(timer);}});
  return Promise.resolve(new Response(stream,{headers:{'Content-Type':'application/x-ndjson'}}));
 };
 })()""")
 page.goto(base+'/workspace')
 page.get_by_role('button',name='Connect API key',exact=True).click()
 page.get_by_label('OpenRouter',exact=True).fill('sk-or-v1-'+'f'*32)
 page.get_by_role('button',name='Apply connections').click()
 page.get_by_role('textbox',name='Message Megan').fill('Long stream fixture')
 page.evaluate("""() => {
 const feed=document.querySelector('.chat-feed');let last='';window.__textPaints=0;
 const observer=new MutationObserver(()=>{const v=feed.querySelector('.message.assistant:last-of-type .message-content')?.textContent;if(v&&v!==last){last=v;window.__textPaints++;}});
 observer.observe(feed,{subtree:true,childList:true,characterData:true});
 }""")
 page.get_by_role('button',name='Send message').click()
 page.get_by_text('Section 12',exact=True).wait_for(timeout=30000)
 assert page.evaluate("""() => {const feed=document.querySelector('.chat-feed');return feed.scrollHeight > feed.clientHeight + 96;}""")
 page.evaluate("""() => {const feed=document.querySelector('.chat-feed');feed.scrollTop=0;}""")
 page.wait_for_timeout(300)
 # The user can keep reading the start while more output arrives.
 assert page.evaluate("document.querySelector('.chat-feed').scrollTop < 20")
 page.get_by_role('button',name='Send message').wait_for(timeout=30000)
 assert page.get_by_text('Section 60',exact=True).count()==1
 assert page.evaluate("document.querySelector('.chat-feed').scrollTop < 20")
 assert page.evaluate('window.__fixtureCalls')==1
 print('PASS: 60 mocked deltas; observed text DOM updates:',page.evaluate('window.__textPaints'),'; final token preserved, reading position stable, one mocked call')
 browser.close()
