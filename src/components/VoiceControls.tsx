'use client';
import {useEffect,useRef,useState} from 'react';
import {Mic,MicOff,Volume2} from 'lucide-react';
type RecognitionResult={isFinal:boolean;0:{transcript:string}};
type RecognitionEvent={resultIndex:number;results:ArrayLike<RecognitionResult>};
type Recognition={lang:string;continuous:boolean;interimResults:boolean;onresult:((e:RecognitionEvent)=>void)|null;onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;start:()=>void;abort:()=>void;stop:()=>void};
type SpeechWindow=Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
export default function VoiceControls({onTranscript,textToRead,disabled=false}:{onTranscript:(text:string)=>void;textToRead?:string;disabled?:boolean}){
 const [available,setAvailable]=useState(false),[consent,setConsent]=useState(false),[recording,setRecording]=useState(false),[notice,setNotice]=useState(''),[canRead,setCanRead]=useState(false);
 const active=useRef<Recognition|null>(null),mounted=useRef(false),callback=useRef(onTranscript);
 callback.current=onTranscript;
 function stop(){try{active.current?.abort()}catch{}active.current=null;setRecording(false)}
 useEffect(()=>{
  mounted.current=true;const w=window as SpeechWindow;setAvailable(!!(w.SpeechRecognition||w.webkitSpeechRecognition));
  const check=()=>setCanRead(Boolean(window.speechSynthesis?.getVoices().some(v=>v.localService)));
  check();window.speechSynthesis?.addEventListener('voiceschanged',check);
  return()=>{mounted.current=false;try{active.current?.abort()}catch{}active.current=null;window.speechSynthesis?.removeEventListener('voiceschanged',check);window.speechSynthesis?.cancel()};
 },[]);
 useEffect(()=>{if(disabled&&active.current)stop()},[disabled]);
 function listen(){
  if(!consent||disabled||recording)return;
  const C=(window as SpeechWindow).SpeechRecognition||(window as SpeechWindow).webkitSpeechRecognition;
  if(!C)return;
  try{
   const r=new C();active.current=r;r.lang=navigator.language||'en-US';r.continuous=false;r.interimResults=false;
   r.onresult=e=>{
    if(!mounted.current||active.current!==r)return;
    const pieces:string[]=[];for(let i=e.resultIndex;i<e.results.length;i++){const v=e.results[i];if(v.isFinal&&v[0]?.transcript)pieces.push(v[0].transcript);}
    const text=pieces.join(' ').trim().slice(0,1200);if(text){callback.current(text);setNotice('Transcript added to your draft. Review before sending.')}
   };
   r.onerror=()=>{if(mounted.current&&active.current===r){setNotice('Voice recognition unavailable or microphone denied. Type your message instead.');setRecording(false);active.current=null}};
   r.onend=()=>{if(mounted.current&&active.current===r){active.current=null;setRecording(false)}};
   r.start();setRecording(true);setNotice('Listening…');
  }catch{setNotice('Microphone unavailable. Type your message instead.');active.current=null;setRecording(false)}
 }
 function read(){
  const synth=window.speechSynthesis;if(!synth||!textToRead||disabled)return;
  const voice=synth.getVoices().find(v=>v.localService);
  if(!voice){setNotice('No on-device speech voice is available.');return;}
  const utterance=new SpeechSynthesisUtterance(textToRead.slice(0,2500));utterance.voice=voice;
  synth.cancel();synth.speak(utterance);setNotice('Reading up to 2,500 characters with a local browser voice.');
 }
 if(!available&&!(canRead&&textToRead))return <span className="text-xs text-[var(--muted)]">Voice input unavailable in this browser.</span>;
 return <div className="space-y-1">
  {available&&<label className="text-xs text-[var(--muted)] flex items-start gap-2"><input type="checkbox" checked={consent} onChange={e=>{setConsent(e.target.checked);if(!e.target.checked)stop()}}/> Enable voice dictation. Your browser may send microphone audio to its speech service; Megan does not store audio. No automatic message send.</label>}
  <div className="flex flex-wrap gap-2">
   {available&&<button type="button" disabled={disabled||!consent} className="rounded-xl border border-[var(--line)] px-3 py-2 text-xs inline-flex items-center gap-2 disabled:opacity-50" onClick={()=>recording?stop():listen()}>{recording?<MicOff size={15}/>:<Mic size={15}/>} {recording?'Stop microphone':'Dictate'}</button>}
   {canRead&&textToRead&&<><button type="button" disabled={disabled} className="rounded-xl border border-[var(--line)] px-3 py-2 text-xs inline-flex gap-2 items-center" onClick={read}><Volume2 size={15}/> Read draft aloud</button><button type="button" className="rounded-xl border border-[var(--line)] px-3 py-2 text-xs" onClick={()=>window.speechSynthesis?.cancel()}>Stop playback</button></>}
  </div>
  {notice&&<p role="status" className="text-xs text-[var(--muted)]">{notice}</p>}
 </div>;
}
