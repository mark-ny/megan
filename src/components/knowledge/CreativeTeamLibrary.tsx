'use client';
import {useMemo,useState} from 'react';
import {BookOpen,Check,ChevronDown,Copy,Layers,Paperclip,Search,X} from 'lucide-react';
import {CREATIVE_KNOWLEDGE,type CreativeCard} from '@/lib/creative-knowledge/catalog';
import {CATEGORY_LABELS,CREATIVE_CATEGORIES,creativeContext,searchCreativeCards,type CreativeFilter} from '@/lib/creative-knowledge/library-ui';
import styles from './KnowledgePanel.module.css';
const CATALOG:readonly CreativeCard[]=CREATIVE_KNOWLEDGE;
function reveal(id:string){const target=document.getElementById(id);target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});}
export default function CreativeTeamLibrary({onStage}:{onStage:(text:string)=>boolean|void}){
 const [query,setQuery]=useState(''),[category,setCategory]=useState<CreativeFilter>('all'),[selected,setSelected]=useState<string[]>([]),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const matches=useMemo(()=>searchCreativeCards(CATALOG,query,category),[query,category]);
 const chosen=useMemo(()=>selected.map(id=>CATALOG.find(c=>c.id===id)).filter((c):c is CreativeCard=>Boolean(c)),[selected]);
 const attachment=useMemo(()=>creativeContext(chosen),[chosen]);
 function toggle(id:string){setSelected(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);setNotice('');setError('');}
 function clear(){setSelected([]);setNotice('');setError('');}
 async function copy(){
  if(!attachment.valid)return;
  setNotice('');setError('');
  try{await navigator.clipboard.writeText(attachment.text);setNotice('Exact selected guidance copied. Nothing was sent or attached.');}
  catch{setError('Clipboard access unavailable. You can select and copy the exact preview text directly.');}
 }
 function stage(){
  if(!attachment.valid)return;
  setNotice('');setError('');
  try{const accepted=onStage(attachment.text);if(accepted===false){setError('The guidance could not be staged. Check the chat attachment limits and try a smaller selection.');return;}setNotice('Guidance staged in chat. Review it and send the message yourself.');}
  catch(e){setError(e instanceof Error?e.message:'Unable to stage guidance.');}
 }
 return <section className={styles.creativeLibrary} aria-labelledby="creative-library-heading">
  <div className={styles.creativeHeader}><div><span className={styles.creativeKicker}><Layers size={14}/> BUILT-IN CREATIVE GUIDANCE</span><h2 id="creative-library-heading">Creative Team Library</h2><p>Practical principles distilled from marketing, editing, motion, animation and production reviews. General guidance only, not private learner notes or evidence that a tool has run.</p></div><div className={styles.creativeHeaderActions}><span className={styles.creativeCount}>{CATALOG.length} guidance cards</span><button type="button" className={styles.textButton} onClick={()=>reveal('local-knowledge-heading')}>Jump to your documents ↓</button></div></div>
  <div className={styles.searchRow}>
   <label className={styles.search}><Search size={17}/><input aria-label="Search creative guidance" value={query} onChange={e=>setQuery(e.target.value)} maxLength={180} placeholder="Find a hook, transition, voice or workflow…"/></label>
   <label className={styles.selectLabel}><span className={styles.srOnly}>Filter creative category</span><select aria-label="Filter creative category" value={category} onChange={e=>setCategory(e.target.value as CreativeFilter)}><option value="all">All creative disciplines</option>{CREATIVE_CATEGORIES.map(c=><option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select></label>
  </div>
  <div className={styles.creativeMatch}><span aria-live="polite">{matches.length} {matches.length===1?'matching card':'matching cards'} · {chosen.length} selected</span>{chosen.length>0&&<button type="button" className={styles.textButton} onClick={()=>reveal('creative-selected-preview')}>Review selected guidance ↓</button>}</div>
  {matches.length?<div className={styles.creativeGrid}>{matches.map(card=><article className={selected.includes(card.id)?styles.creativeSelected:styles.creativeCard} key={card.id}>
   <div className={styles.creativeCardTop}><span>{CATEGORY_LABELS[card.category]}</span><label className={styles.creativeChoice}><input type="checkbox" aria-label={'Select '+card.title} checked={selected.includes(card.id)} onChange={()=>toggle(card.id)}/><span>{selected.includes(card.id)?'Selected':'Select'}</span></label></div>
   <h3 className={styles.creativeTitle}>{card.title}</h3><p className={styles.creativeSummary}>{card.summary}</p><details className={styles.creativeDetails}><summary aria-label={'Expand '+card.title}><strong>Principles &amp; provenance</strong><ChevronDown size={16} aria-hidden="true"/></summary><ul>{card.principles.map((principle,i)=><li key={i}>{principle}</li>)}</ul><small className={styles.creativeProvenance}>Provenance: {card.provenance}</small></details>
   <div className={styles.creativeTags}>{card.tags.slice(0,5).map((tag,i)=><span key={i}>{tag}</span>)}</div>
  </article>)}</div>:<div className={styles.creativeEmpty}><BookOpen size={24}/><p>No matching guidance. Try another search or category.</p><button type="button" className={styles.textButton} onClick={()=>{setQuery('');setCategory('all')}}>Reset filters</button></div>}
  {chosen.length>0&&<div className={styles.attachment} id="creative-selected-preview" tabIndex={-1}>
   <div><strong>Selected guidance · {attachment.characters.toLocaleString()} characters</strong><small>Search and select locally. Only the exact preview below will be copied or staged; nothing is sent to an AI model until you submit a chat message.</small></div>
   <div className={styles.selectionSummary}>{chosen.map(c=><button key={c.id} type="button" className={styles.chip} onClick={()=>toggle(c.id)} aria-label={'Deselect '+c.title}>{c.title}<X size={12}/></button>)}</div>
   <details className={styles.preview} open><summary>Review exact selected guidance</summary><pre aria-label="Exact creative guidance preview">{attachment.text}</pre></details>
   {attachment.error&&<p role="alert" className={styles.error}>{attachment.error}</p>}
   <div className={styles.actions}><button type="button" className="secondary-button" onClick={clear}>Clear selection</button><button type="button" className="secondary-button" disabled={!attachment.valid} onClick={()=>void copy()}><Copy size={14}/> Copy guidance</button><button type="button" className="primary-button" disabled={!attachment.valid} onClick={stage}><Paperclip size={14}/> Stage selected guidance</button></div>
  </div>}
  {notice&&<div role="status" className={styles.notice}><Check size={15} aria-hidden="true"/> {notice}</div>}
  {error&&<p role="alert" className={styles.error}>{error}</p>}
 </section>;
}
