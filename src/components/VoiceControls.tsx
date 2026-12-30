'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import './VoiceControls.css';
import {AudioLines,Mic,MicOff,Square,Send,Volume2} from 'lucide-react';
import {MAX_LISTEN_MS,preferredLocalVoice,speechChunks,transcriptOf,type SpeechResult} from '@/lib/voice/speech';

type RecognitionEvent={resultIndex:number;results:ArrayLike<SpeechResult>};
type Recognition={lang:string;continuous:boolean;interimResults:boolean;onresult:((e:RecognitionEvent)=>void)|null;onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;start:()=>void;abort:()=>void;stop:()=>void};
type SpeechWindow=Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
type Reply={id:string;content:string;ready:boolean};
type Props={
  onTranscript:(text:string)=>void;
  textToRead?:string;
  draft?:string;
  onSend?:()=>Promise<void>;
  onStopResponse?:()=>void;
  busy?:boolean;
  disabled?:boolean;
  canSend?:boolean;
  reply?:Reply;
  accountScope?:string;
  conversationScope?:string|null;
  navigationScope?:number;
  panelOpen?:boolean;
};
type Pending={baseline:string|undefined;token:number;settled:boolean;scope:string|null};

const LANGUAGE_OPTIONS=[['en-US','English (US)'],['en-GB','English (UK)'],['en-KE','English (Kenya)'],['sw-KE','Kiswahili (Kenya)'],['fr-FR','Français'],['es-ES','Español'],['de-DE','Deutsch'],['ar-SA','العربية'],['hi-IN','हिन्दी'],['zh-CN','中文']];

export default function VoiceControls(props:Props){
 const {busy=false,disabled=false,canSend=false,draft='',reply}=props;
 const latest=useRef(props);latest.current=props;
 const [available,setAvailable]=useState(false),[open,setOpen]=useState(false),[consent,setConsent]=useState(false);
 const [conversation,setConversation]=useState(false),[recording,setRecording]=useState(false),[finishing,setFinishing]=useState(false);
 const [interim,setInterim]=useState(''),[notice,setNotice]=useState(''),[speaking,setSpeaking]=useState(false);
 const [voices,setVoices]=useState<SpeechSynthesisVoice[]>([]),[voiceURI,setVoiceURI]=useState(''),[lang,setLang]=useState(''),[rate,setRate]=useState(1);
 const [pending,setPending]=useState<Pending|null>(null);
 const active=useRef<Recognition|null>(null),mounted=useRef(false),hasConsent=useRef(false),isOpen=useRef(false),continuous=useRef(false);
 const listenClock=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),finalClock=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const speechClock=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),speechGeneration=useRef(0),activeUtterance=useRef<SpeechSynthesisUtterance|null>(null),turnToken=useRef(0);
 const recordingState=useRef(false),pendingRef=useRef<Pending|null>(null),selection=useRef({lang:'',voiceURI:'',rate:1});selection.current={lang,voiceURI,rate};
 const announce=(text:string)=>{if(mounted.current)setNotice(text)};
 const clearMicClocks=()=>{clearTimeout(listenClock.current);clearTimeout(finalClock.current)};
 const resetPending=()=>{turnToken.current++;pendingRef.current=null;if(mounted.current)setPending(null)};
 const resetContinuous=()=>{continuous.current=false;if(mounted.current)setConversation(false)};
 const cancelSpeech=useCallback(()=>{
   speechGeneration.current++;clearTimeout(speechClock.current);
   activeUtterance.current=null;
   try{window.speechSynthesis?.cancel()}catch{}
   if(mounted.current)setSpeaking(false);
 },[]);
 const abortMic=useCallback(()=>{
   const r=active.current;active.current=null;recordingState.current=false;clearMicClocks();
   try{r?.abort()}catch{}
   if(mounted.current){setRecording(false);setFinishing(false);setInterim('')}
 },[]);
 const endVoice=useCallback(()=>{
   isOpen.current=false;hasConsent.current=false;resetContinuous();resetPending();abortMic();cancelSpeech();
   if(mounted.current){setConsent(false);setOpen(false)}
 },[abortMic,cancelSpeech]);

 useEffect(()=>{
   mounted.current=true;
   const w=window as SpeechWindow;
   setAvailable(Boolean(w.SpeechRecognition||w.webkitSpeechRecognition));
   setLang(navigator.language||'en-US');
   const check=()=>setVoices(window.speechSynthesis?.getVoices().filter(v=>v.localService===true)||[]);
   check();window.speechSynthesis?.addEventListener('voiceschanged',check);
   const privacyPause=()=>{
     if(document.visibilityState==='hidden'){resetContinuous();resetPending();abortMic();cancelSpeech();hasConsent.current=false;setConsent(false);announce('Voice paused because this tab is no longer visible. Re-enable your microphone to continue.')}
   };
   const pageHide=()=>endVoice();
   document.addEventListener('visibilitychange',privacyPause);window.addEventListener('pagehide',pageHide);
   return()=>{mounted.current=false;endVoice();document.removeEventListener('visibilitychange',privacyPause);window.removeEventListener('pagehide',pageHide);window.speechSynthesis?.removeEventListener('voiceschanged',check)};
 },[endVoice,abortMic,cancelSpeech]);

 // Scope changes stop all speech immediately. The first send can assign the new
 // conversation ID; preserve only the explicitly initiated voice turn in that case.
 const oldScope=useRef({account:props.accountScope,conversation:props.conversationScope,navigation:props.navigationScope});
 useEffect(()=>{
   const old=oldScope.current;oldScope.current={account:props.accountScope,conversation:props.conversationScope,navigation:props.navigationScope};
   const firstVoiceSend=old.account===props.accountScope&&old.conversation===null&&props.conversationScope!==null&&pendingRef.current?.scope===null;
   if(old.account!==props.accountScope||old.navigation!==props.navigationScope||(old.conversation!==props.conversationScope&&!firstVoiceSend)){
     resetPending();resetContinuous();abortMic();cancelSpeech();hasConsent.current=false;setConsent(false);announce('Voice paused after changing conversations. Re-enable it when ready.');
   }
 },[props.accountScope,props.conversationScope,props.navigationScope,abortMic,cancelSpeech]);

 useEffect(()=>{if(props.panelOpen===true){isOpen.current=true;setOpen(true)}else if(props.panelOpen===false&&isOpen.current)endVoice();},[props.panelOpen,endVoice]);
 useEffect(()=>{
   if(disabled){resetPending();resetContinuous();abortMic();cancelSpeech()}
   else if(busy&&active.current)abortMic();
 },[disabled,busy,abortMic,cancelSpeech]);

 function finishMic(){
   const r=active.current;if(!r)return;
   clearTimeout(listenClock.current);setFinishing(true);
   announce('Finishing transcript…');
   // A provider may never deliver onend. Never leave a hot microphone behind.
   finalClock.current=setTimeout(()=>{if(active.current===r){abortMic();announce('Microphone stopped. The browser did not finish a transcript. Type instead.')}},4000);
   try{r.stop()}catch{abortMic();announce('Microphone stopped. Try again or type.')}
 }
 function listen(){
   if(!mounted.current||!isOpen.current||!hasConsent.current||latest.current.disabled||latest.current.busy||recordingState.current||document.visibilityState!=='visible')return;
   const C=(window as SpeechWindow).SpeechRecognition||(window as SpeechWindow).webkitSpeechRecognition;
   if(!C){announce('Speech recognition is unavailable. Type your message instead.');return;}
   cancelSpeech();setInterim('');
   try{
     const r=new C();active.current=r;r.lang=selection.current.lang||navigator.language||'en-US';r.continuous=false;r.interimResults=true;
     let finalized='';
     r.onresult=e=>{
       if(!mounted.current||active.current!==r)return;
       finalized=transcriptOf(e.results);
       setInterim(transcriptOf(e.results,true));
     };
     r.onerror=e=>{
       if(!mounted.current||active.current!==r)return;
       abortMic();resetContinuous();
       announce(e.error==='not-allowed'||e.error==='service-not-allowed'?'Microphone or browser speech permission was denied. Check site settings or type instead.':e.error==='no-speech'?'No speech detected. Press the microphone to try again.':'Browser speech recognition is unavailable. Try again or type instead.');
     };
     r.onend=()=>{
       if(!mounted.current||active.current!==r)return;
       active.current=null;recordingState.current=false;clearMicClocks();setRecording(false);setFinishing(false);setInterim('');
       if(finalized){latest.current.onTranscript(finalized);announce('Transcript added to the message box. Edit and send when ready.')}
       else{resetContinuous();announce('No final transcript received. Press the microphone to try again.')}
     };
     recordingState.current=true;setRecording(true);r.start();
     if(active.current===r){announce('Listening for up to 30 seconds.');listenClock.current=setTimeout(finishMic,MAX_LISTEN_MS)}
   }catch{abortMic();resetContinuous();announce('Microphone unavailable. You can type instead.')}
 }
 function stopPlayback(){
   resetPending();resetContinuous();cancelSpeech();announce('Playback stopped. Microphone remains off.');
 }
 function play(text:string,autoNext=false){
   if(!mounted.current||!isOpen.current||latest.current.disabled||!text)return;
   const synth=window.speechSynthesis;
   const voice=synth&&preferredLocalVoice(synth.getVoices(),selection.current.voiceURI,selection.current.lang);
   if(!voice){resetContinuous();announce('No on-device speech voice is available. The text answer is still here.');return}
   const {chunks,limited}=speechChunks(text);
   if(!chunks.length){resetContinuous();announce('There is no readable answer.');return}
   abortMic();cancelSpeech();const token=speechGeneration.current;
   setSpeaking(true);announce(limited?'Reading the first 12,000 characters using an on-device voice.':'Reading aloud using an on-device voice.');
   let index=0;
   const fail=()=>{if(token!==speechGeneration.current||!mounted.current)return;resetContinuous();cancelSpeech();announce('Local speech playback stopped or was unavailable. Read the answer as text.')};
   const next=()=>{
     if(token!==speechGeneration.current||!mounted.current)return;
     clearTimeout(speechClock.current);
     if(index>=chunks.length){
       activeUtterance.current=null;setSpeaking(false);
       if(autoNext&&continuous.current&&hasConsent.current&&isOpen.current&&!latest.current.busy&&!latest.current.disabled&&!latest.current.draft?.trim()&&document.visibilityState==='visible'){
         listen();
       }else announce('Finished reading. Press the microphone for your next turn.');
       return;
     }
     try{
       const utterance=new SpeechSynthesisUtterance(chunks[index++]);activeUtterance.current=utterance;
       utterance.voice=voice;utterance.lang=voice.lang;utterance.rate=selection.current.rate;
       utterance.onend=next;utterance.onerror=fail;
       speechClock.current=setTimeout(fail,45000);
       synth.speak(utterance);
     }catch{fail()}
   };
   next();
 }
 function sendVoice(){
   const p=latest.current;
   if(!p.canSend||p.busy||p.disabled||!p.draft?.trim()||!p.onSend||recordingState.current||pendingRef.current)return;
   cancelSpeech();
   const turn:Pending={baseline:p.reply?.id,token:++turnToken.current,settled:false,scope:p.conversationScope??null};
   pendingRef.current=turn;setPending(turn);announce('Sending the reviewed text through Megan. Microphone is off.');
   // The normal composer send path still enforces keys, quotas and model consent.
   Promise.resolve().then(()=>p.onSend?.()).catch(()=>{}).finally(()=>{
     if(mounted.current&&pendingRef.current?.token===turn.token){const settled={...turn,settled:true};pendingRef.current=settled;setPending(settled);}
   });
 }
 // A voice turn is explicitly submitted using the normal composer. Auto-read
 // only its new, successfully completed response, never an old/opened chat.
 useEffect(()=>{
   if(!pending?.settled||busy||disabled)return;
   const current=latest.current.reply;
   resetPending();
   if(current&&current.id!==pending.baseline&&current.ready&&current.content.trim()){
     if(continuous.current)play(current.content,true);
     else announce('Voice turn complete. Read the reply aloud or dictate your next message.');
   }else{resetContinuous();announce('Megan did not complete this voice turn. Check the conversation before trying again.')}
 },[pending?.settled,busy,disabled,reply?.id,reply?.ready,reply?.content]);

 const localVoice=preferredLocalVoice(voices,voiceURI,lang);
 const readText=reply?.ready?reply.content:(!reply?props.textToRead:undefined);
 const languages=LANGUAGE_OPTIONS.some(([id])=>id===lang)?LANGUAGE_OPTIONS:[[lang,lang||'Browser language'],...LANGUAGE_OPTIONS];
 return <details className="voice-mode" open={props.panelOpen??open} onToggle={e=>{
   if(props.panelOpen!==undefined)return;
   const shown=e.currentTarget.open;if(shown===isOpen.current)return;
   if(shown){isOpen.current=true;setOpen(true)}
   else endVoice();
 }}>
  <summary className="voice-summary" hidden={props.panelOpen!==undefined}><AudioLines size={16} aria-hidden="true"/> Voice controls <span>Turn-based</span></summary>
  <div className="voice-body">
   <p className="voice-help">{props.onSend?'Speak, review the editable message, then send. Megan uses your regular chat and selected model; this is not a live audio call.':'Dictate text into the editable draft, or read it with an on-device voice.'}</p>
   {available?<label className="voice-consent"><input type="checkbox" checked={consent} disabled={disabled} onChange={e=>{
     hasConsent.current=e.target.checked;setConsent(e.target.checked);
     if(!e.target.checked){resetPending();resetContinuous();abortMic();cancelSpeech();announce('Microphone disabled.')}
   }}/><span>Enable microphone. Audio may be sent by your browser to its speech service. Megan does not record or store audio. Only text you send becomes a chat message.</span></label>:<p className="voice-help">Voice input is unavailable here. Use the message box to type.</p>}
   {props.onSend&&available&&localVoice&&<label className="voice-consent"><input type="checkbox" checked={conversation} disabled={!consent||disabled||busy||recording} onChange={e=>{
     continuous.current=e.target.checked;setConversation(e.target.checked);
     announce(e.target.checked?'Conversation mode on. After each voice send, the reply is read aloud and the microphone can reopen. Every transcript still requires your review and Send.':'Conversation mode off.')
   }}/><span>Conversation mode: read completed voice replies and reopen the microphone for the next turn. Sends still require your click.</span></label>}
   <div className="voice-settings">
    {available&&<label>Recognition language<select value={lang} disabled={recording||busy} onChange={e=>setLang(e.target.value)}>{languages.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}
    {voices.length>0&&<><label>On-device voice<select value={voiceURI} disabled={speaking} onChange={e=>setVoiceURI(e.target.value)}><option value="">Automatic ({localVoice?.name||'local'})</option>{voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name} · {v.lang}</option>)}</select></label>
     <label>Speech speed · {rate.toFixed(1)}×<input type="range" min="0.7" max="1.4" step="0.1" value={rate} disabled={speaking} onChange={e=>setRate(Number(e.target.value))}/></label></>}
   </div>
   {!voices.length&&<p className="voice-help">No on-device read-aloud voice detected. Your text responses are still available.</p>}
   <div className="voice-actions">
    {available&&<button type="button" aria-pressed={recording} aria-label={recording?'Stop microphone':'Start microphone'} disabled={disabled||busy||!consent||finishing} className={recording?'voice-recording':'secondary-button'} onClick={()=>recording?finishMic():listen()}>{recording?<MicOff size={16}/>:<Mic size={16}/>} {recording?'Stop microphone':'Start microphone'}</button>}
    {props.onSend&&<button type="button" className="secondary-button" disabled={!canSend||disabled||busy||recording||Boolean(pending)||!draft.trim()} onClick={sendVoice}><Send size={15}/> Send reviewed message</button>}
    {localVoice&&<button type="button" className="secondary-button" disabled={disabled||busy||recording||speaking||!readText?.trim()} onClick={()=>play(readText!)}><Volume2 size={16}/> {props.onSend?'Read reply aloud':'Read draft aloud'}</button>}
    {speaking&&<button type="button" className="secondary-button" onClick={stopPlayback}><Square size={14}/> Stop playback</button>}
    {busy&&props.onStopResponse&&<button type="button" className="secondary-button" onClick={()=>{resetPending();resetContinuous();abortMic();cancelSpeech();latest.current.onStopResponse?.();announce('Stopped voice turn.')}}><Square size={14}/> Stop voice response</button>}
   </div>
   {interim&&<p className="voice-transcript" aria-label="Live transcript">{interim}</p>}
   {notice&&<p role="status" className="voice-notice">{notice}</p>}
  </div>
 </details>;
}
