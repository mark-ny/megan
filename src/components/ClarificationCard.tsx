'use client';
import {useState} from 'react';
import {MessageCircleQuestion,ArrowRight,Check,Edit3} from 'lucide-react';
import {parseAnswers,recommendedAnswers,type ClarificationRound} from '@/lib/intelligence/clarification';
import './ClarificationCard.css';

export default function ClarificationCard({round,active,busy,onSubmit,onDiscard}:{round:ClarificationRound;active:boolean;busy:boolean;onSubmit?:(answers:string[])=>void;onDiscard?:()=>void}){
 const [editing,setEditing]=useState(!round.answers&&!round.dismissed);
 const [values,setValues]=useState<string[]>(()=>round.answers??round.questions.map(()=>''));
 const [other,setOther]=useState<boolean[]>(()=>round.questions.map((q,i)=>!!round.answers?.[i]&&!q.options?.includes(round.answers[i])));
 const [error,setError]=useState('');
 const defaults=recommendedAnswers(round.questions);
 const update=(i:number,v:string)=>{setValues(old=>old.map((x,n)=>n===i?v:x));setError('')};
 const setOtherAt=(i:number,v:boolean)=>setOther(old=>old.map((x,n)=>n===i?v:x));
 function submit(next=values){try{onSubmit?.(parseAnswers(round.questions,next));}catch(e){setError(e instanceof Error?e.message:'Answer each question before continuing.');}}
 if(!editing||!active||round.dismissed)return <section className="clarification-card clarification-summary" aria-label={round.dismissed?'Dismissed clarification':'Clarification responses'}>
  <header><MessageCircleQuestion size={18}/><strong>{round.dismissed?'Clarification dismissed':round.answers?'Clarification answered':'Clarification pending'}</strong></header>
  <dl>{round.questions.map((q,i)=><div key={q.prompt}><dt>{q.prompt}</dt>{round.answers&&<dd>{round.answers[i]}</dd>}</div>)}</dl>
  {round.answers&&active&&!busy&&onSubmit&&<button type="button" className="secondary-button" onClick={()=>{setValues(round.answers!);setEditing(true)}}><Edit3 size={14}/> Edit answers</button>}
 </section>;
 return <form className="clarification-card" aria-label="Clarification questions" onSubmit={e=>{e.preventDefault();submit()}}>
  <header><MessageCircleQuestion size={20}/><div><strong>A quick clarification</strong><p>Megan is waiting for your answers before continuing this task.</p></div></header>
  {round.questions.map((q,i)=><fieldset key={q.prompt} disabled={busy}>
   <legend><span>{i+1}.</span> {q.prompt}</legend>
   {q.options&&<div className="clarification-options">{q.options.map((option,n)=><label className={!other[i]&&values[i]===option?'selected':''} key={option}><input type="radio" name={'clarification-'+i} checked={!other[i]&&values[i]===option} onChange={()=>{setOtherAt(i,false);update(i,option)}}/><span>{option}</span>{q.recommended===n&&<small>Recommended</small>}</label>)}<label className={other[i]?'selected':''}><input type="radio" name={'clarification-'+i} checked={other[i]} onChange={()=>{setOtherAt(i,true);update(i,'')}}/><span>Other</span></label></div>}
   {(!q.options||other[i])&&<input className="clarification-custom" aria-label={'Answer question '+(i+1)} value={values[i]} maxLength={500} placeholder="Type your answer" onChange={e=>update(i,e.target.value)}/>}
  </fieldset>)}
  {error&&<p role="alert" className="clarification-error">{error}</p>}
  <div className="clarification-actions">
   <button type="submit" className="primary-button" disabled={busy||values.some(v=>!v.trim())}><Check size={16}/> Continue task <ArrowRight size={15}/></button>
   {defaults&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>submit(defaults)}>Use recommended</button>}
   {round.answers&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>setEditing(false)}>Cancel edit</button>}{onDiscard&&!round.answers&&<button type="button" className="secondary-button" disabled={busy} onClick={onDiscard}>Dismiss questions</button>}
  </div>
 </form>;
}
