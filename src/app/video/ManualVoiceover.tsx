'use client';
import {useEffect,useRef,useState} from 'react';
import {Mic} from 'lucide-react';
import {startVoiceoverCapture,voiceoverSupported,type VoiceoverTicket} from '@/lib/manual-editor/voiceover';
import styles from './manual-voiceover.module.css';

type Session={ticket:VoiceoverTicket;controller:AbortController;stop?:()=>void;blob?:Blob;url?:string};
type Phase='idle'|'permission'|'recording'|'processing'|'review'|'placing';
const time=(ms:number)=>(ms/1000).toFixed(2)+'s';
export default function ManualVoiceover({active,disabled,availability,onBegin,onEnd,onPlace}:{
 active:boolean;disabled:boolean;availability:{startMs:number;maxDurationMs:number}|string;
 onBegin:()=>VoiceoverTicket;onEnd:(id:string)=>void;onPlace:(id:string,blob:Blob,signal:AbortSignal)=>Promise<void>;
}){
 const [supported,setSupported]=useState(false),[phase,setPhase]=useState<Phase>('idle'),[error,setError]=useState(''),[draft,setDraft]=useState<{url:string;ticket:VoiceoverTicket}|null>(null);
 const current=useRef<Session|null>(null),onEndRef=useRef(onEnd),activeRef=useRef(active),audio=useRef<HTMLAudioElement>(null);
 onEndRef.current=onEnd;activeRef.current=active;
 function release(update=true){
  const s=current.current;current.current=null;
  if(s){s.controller.abort();if(audio.current){audio.current.pause();audio.current.removeAttribute('src');audio.current.load()}if(s.url)URL.revokeObjectURL(s.url);onEndRef.current(s.ticket.id)}
  if(update){setDraft(null);setPhase('idle')}
 }
 useEffect(()=>{setSupported(voiceoverSupported());const hide=()=>{if(document.hidden)release()};const leave=()=>release();document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',leave);return()=>{document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',leave);release(false)}},[]);
 useEffect(()=>{if(!active)release()},[active]);
 function begin(){
  if(!supported||disabled||!active||document.hidden||current.current)return;
  setError('');let session:Session;
  try{const ticket=onBegin();session={ticket,controller:new AbortController()};current.current=session;setPhase('permission');
   const capture=startVoiceoverCapture({maxDurationMs:ticket.maxDurationMs,signal:session.controller.signal,onRecording:()=>{if(current.current===session)setPhase('recording')},onProcessing:()=>{if(current.current===session)setPhase('processing')}});
   session.stop=capture.stop;
   void capture.result.then(blob=>{
    if(current.current!==session||session.controller.signal.aborted||!activeRef.current)return;
    session.blob=blob;session.url=URL.createObjectURL(blob);setDraft({url:session.url,ticket});setPhase('review')
   }).catch(e=>{if(current.current===session){release();setError(e instanceof Error?e.message:'Microphone recording failed.')}})
  }catch(e){release();setError(e instanceof Error?e.message:'Microphone recording failed.')}
 }
 function stop(){if(phase==='recording'){setPhase('processing');current.current?.stop?.()}}
 async function place(){
  const session=current.current;if(phase!=='review'||!session?.blob||!activeRef.current)return;
  setError('');audio.current?.pause();setPhase('placing');
  try{await onPlace(session.ticket.id,session.blob,session.controller.signal);if(current.current===session)release()}
  catch(e){if(current.current===session&&!session.controller.signal.aborted){setError(e instanceof Error?e.message:'Could not place this voiceover.');setPhase('review')}}
 }
 const ticket=current.current?.ticket;
 return <section className={styles.panel} aria-label="Local microphone voiceover" data-manual-voiceover>
  <strong><Mic size={15}/> Voiceover</strong>
  {phase==='idle'?<>
   <small>{!supported?'Microphone recording is not available in this browser.':typeof availability==='string'?availability:'Record at '+time(availability.startMs)+' · up to '+time(availability.maxDurationMs)+'. Video stays paused.'}</small>
   <button type="button" disabled={disabled||!supported||typeof availability==='string'} onClick={begin}>Record voiceover</button>
  </>:<>
   <p role="status">{phase==='permission'?'Waiting for microphone permission…':phase==='recording'?'Recording locally · stops at '+time(ticket?.maxDurationMs??0)+' maximum.':phase==='processing'?'Finishing local microphone recording…':phase==='placing'?'Placing voiceover on the timeline…':'Review your take before placing at '+time(ticket?.startMs??0)+'.'}</p>
   {phase==='recording'&&<button type="button" onClick={stop}>Stop recording</button>}
   {phase==='review'&&draft&&<><audio ref={audio} src={draft.url} controls preload="metadata" aria-label="Voiceover recording preview"/><button type="button" onClick={()=>void place()}>Place voiceover at playhead</button></>}
   <button type="button" onClick={()=>{release();setError('')}}>{phase==='review'?'Discard recording':'Cancel voiceover'}</button>
  </>}
  {error&&<small role="alert" className={styles.error}>{error}</small>}
  <small>Microphone starts only after permission. Unplaced recordings are discarded when you leave; placed audio stays with the local project.</small>
 </section>
}
