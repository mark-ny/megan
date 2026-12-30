"""Mocked browser SpeechRecognition and speech synthesis through actual Megan chat.
No microphone, audio provider or model network call is made."""
import json,os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
base=os.getenv('MEGAN_VOICE_URL','http://127.0.0.1:4179')
mock_speech="""
window.voiceFixture={starts:0,stops:0,aborts:0,spoken:[],cancel:0,recognition:null,speech:null};
class FakeRecognition {
 start(){window.voiceFixture.starts++;window.voiceFixture.recognition=this;}
 stop(){window.voiceFixture.stops++;this.onend?.();}
 abort(){window.voiceFixture.aborts++;this.onend?.();}
}
class FakeUtterance{constructor(text){this.text=text;}}
Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:FakeRecognition});
Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:FakeRecognition});
Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:FakeUtterance});
const availableVoices=[
 {name:'Fixture local English',voiceURI:'local-en',localService:true,lang:'en-US',default:true},
 {name:'Fixture local Kiswahili',voiceURI:'local-sw',localService:true,lang:'sw-KE',default:false},
 {name:'Remote voice should not appear',voiceURI:'remote',localService:false,lang:'en-US',default:false}
];
const synth={getVoices:()=>availableVoices,addEventListener(){},removeEventListener(){},cancel(){window.voiceFixture.cancel++;window.voiceFixture.speech=null},speak(u){window.voiceFixture.spoken.push({text:u.text,lang:u.lang,uri:u.voice.voiceURI,rate:u.rate});window.voiceFixture.speech=u;}};
Object.defineProperty(window,'speechSynthesis',{configurable:true,value:synth});
window.deliverRecognition=(text,final=true)=>window.voiceFixture.recognition.onresult?.({resultIndex:0,results:[{isFinal:final,0:{transcript:text}}]});
window.finishRecognition=()=>window.voiceFixture.recognition.onend?.();
window.finishSpeech=()=>{const u=window.voiceFixture.speech;window.voiceFixture.speech=null;u?.onend?.();};
"""
def fixture(page,calls):
 def route(r):
  u=urlparse(r.request.url)
  if not r.request.url.startswith(base):return r.abort()
  def respond(d,status=200):return r.fulfill(status=status,content_type='application/json',body=json.dumps(d))
  if u.path=='/api/account':return respond({'configured':True,'user':None,'keys':{'openrouter':False,'google':False,'tavily':False}})
  if u.path=='/api/health':return respond({'workspaceMode':'byok','database':{'connected':False},'serverKeys':{'openrouter':True,'google':False}})
  if u.path=='/api/models':return respond({'models':[],'source':'curated-unverified'})
  if u.path=='/api/chat':
   b=r.request.post_data_json
   calls.append(b)
   events=[{'type':'route','modelId':'fixture/model:free','provider':'openrouter','fallback':False,'reasoning':False},{'type':'delta','content':'Fixture voice reply.'},{'type':'done','provider':'openrouter','modelId':'fixture/model:free','latency':1,'truncated':False}]
   return r.fulfill(content_type='application/x-ndjson',body='\n'.join(json.dumps(e) for e in events)+'\n')
  if u.path.startswith('/api/'):return respond({})
  return r.continue_()
 page.route('**/*',route)
 page.add_init_script(mock_speech)

def play_test(page,mobile=False):
 calls=[];fixture(page,calls);page.goto(base+'/workspace')
 page.get_by_role('button',name='Voice controls',exact=True).click()
 mic=page.get_by_role('button',name='Start microphone')
 mic.wait_for()
 assert mic.is_disabled()
 assert page.evaluate('window.voiceFixture.starts')==0
 assert 'Remote voice should not appear' not in page.locator('.voice-settings').inner_text()
 page.get_by_role('checkbox',name='Enable microphone',exact=False).check()
 page.get_by_role('checkbox',name='Conversation mode',exact=False).check()
 page.get_by_label('On-device voice').select_option('local-sw')
 page.get_by_label('Speech speed',exact=False).focus()
 page.get_by_label('Speech speed',exact=False).press('ArrowRight')
 page.get_by_label('Speech speed',exact=False).press('ArrowRight')
 mic.click()
 page.evaluate("deliverRecognition('interim speech',false)")
 page.get_by_label('Live transcript').wait_for()
 assert page.get_by_role('textbox',name='Message Megan').input_value()==''
 assert len(calls)==0
 page.evaluate("deliverRecognition('Test spoken idea',true)")
 page.get_by_role('button',name='Stop microphone',exact=True).click()
 composer=page.get_by_role('textbox',name='Message Megan')
 composer.wait_for()
 assert composer.input_value()=='Test spoken idea'
 assert len(calls)==0
 composer.fill('Reviewed spoken idea')
 page.get_by_role('button',name='Send reviewed message').click()
 page.get_by_text('Fixture voice reply.',exact=True).wait_for()
 page.wait_for_function('window.voiceFixture.spoken.length===1')
 assert len(calls)==1
 assert calls[0]['messages'][-1]['content']=='Reviewed spoken idea'
 assert page.evaluate('window.voiceFixture.spoken[0]')=={'text':'Fixture voice reply.','lang':'sw-KE','uri':'local-sw','rate':1.2}
 assert page.evaluate('window.voiceFixture.starts')==1 # No hot mic while reply plays.
 page.evaluate('finishSpeech()')
 page.wait_for_function('window.voiceFixture.starts===2')
 assert len(calls)==1 # Automatic next mic, no automatic send.
 page.get_by_role('button',name='Voice controls',exact=True).click() # Closing the disclosure revokes mic consent.
 page.wait_for_function('window.voiceFixture.aborts>=1')
 page.get_by_role('button',name='Voice controls',exact=True).click()
 assert page.get_by_role('button',name='Start microphone').is_disabled()
 assert not page.get_by_role('checkbox',name='Conversation mode',exact=False).is_checked()
 # Manual read aloud and interruption, don't restart microphone after stop.
 page.get_by_role('button',name='Read reply aloud').click()
 page.get_by_role('button',name='Stop playback').click()
 page.evaluate('finishSpeech()')
 assert page.evaluate('window.voiceFixture.starts')==2
 # Browser denial has a readable fallback, no auto-submit.
 page.get_by_role('checkbox',name='Enable microphone',exact=False).check()
 page.get_by_role('button',name='Start microphone').click()
 page.evaluate("window.voiceFixture.recognition.onerror({error:'not-allowed'})")
 page.get_by_text('Microphone or browser speech permission was denied.',exact=False).wait_for()
 assert len(calls)==1
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 # New conversation must not keep the microphone permission enabled.
 if mobile:page.get_by_role('button',name='Open navigation').click()
 page.get_by_role('button',name='New conversation').click()
 if page.locator('.voice-body').is_visible():
  assert page.get_by_role('button',name='Start microphone').is_disabled()
 else:
  page.get_by_role('button',name='Voice controls',exact=True).click()
  assert page.get_by_role('button',name='Start microphone').is_disabled()

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 for width,height in [(1440,900),(390,844)]:
  page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
  play_test(page,width<600);page.close()
 page=browser.new_page(viewport={'width':320,'height':700},reduced_motion='reduce')
 calls=[];fixture(page,calls)
 page.add_init_script("Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:undefined});Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:undefined});Object.defineProperty(window,'speechSynthesis',{configurable:true,value:undefined});")
 page.goto(base+'/workspace');page.get_by_role('button',name='Voice controls',exact=True).click()
 page.get_by_text('Voice input is unavailable here.',exact=False).wait_for()
 assert page.get_by_role('textbox',name='Message Megan').is_visible()
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not calls
 browser.close()
 print('PASS: desktop/mobile reviewed turn, local voice + rate, automatic next mic only after playback, explicit stop, consent reset, denied permission, unsupported browser and no automatic chat submission')
