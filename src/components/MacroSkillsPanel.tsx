'use client';
import { useEffect,useState,useSyncExternalStore } from 'react';
import { Sparkles } from 'lucide-react';
import { CATALOG_LIMIT, parseCatalog, parseImportedCatalog, matchCatalog, localOpsForSkill, LOCAL_OPS,runLocalOperation,type Catalog,type LocalOp } from '@/lib/execution/catalog';
import { suggestSkills } from '@/lib/execution/skills';
import styles from './execution/ExecutionPanel.module.css';

type State={catalog:Catalog|null;mode:'none'|'local'|'owner';inspectionEnabled:boolean};
const empty:State={catalog:null,mode:'none',inspectionEnabled:false};
let current:State=empty;
const listeners=new Set<()=>void>();
const subscribe=(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn)}};
const update=(value:State)=>{current=value;listeners.forEach(fn=>fn())};
const useCatalog=()=>useSyncExternalStore(subscribe,()=>current,()=>empty);

// The draft is matched in memory. It is never uploaded to a routing endpoint.
export function MacroSkillMatches({task,enabled=true}:{task:string;enabled?:boolean}) {
  const state=useCatalog();
  useEffect(()=>{
    if(!enabled || current.catalog)return;
    const abort=new AbortController();
    fetch('/api/macro-skills',{cache:'no-store',signal:abort.signal}).then(async response=>{
      if(!response.ok)return;
      const data=await response.json();
      const catalog=parseCatalog(JSON.stringify(data.catalog));
      if(!abort.signal.aborted&&!current.catalog)update({catalog,mode:'owner',inspectionEnabled:data.inspectionEnabled===true});
    }).catch(()=>{});
    return()=>abort.abort();
  },[enabled]);
  if(!state.catalog || !task.trim())return null;
  const matches=matchCatalog(state.catalog,task,3);
  return <div className={styles.draftSkills} aria-label="Automatic Macro skill matches">
    <strong>Macro routing · {state.catalog.entries.length} available</strong>
    {matches.length?<span>{matches.map(m=>m.entry.name).join(' · ')}</span>:<span>No confident match</span>}
    <small>Local recommendations only. No skill instructions sent or run.</small>
  </div>;
}
export default function MacroSkillsPanel() {
  const state=useCatalog();
  const [task,setTask]=useState('Build a responsive website and review the result');
  const [query,setQuery]=useState('');
  const [chosen,setChosen]=useState('');
  const [instruction,setInstruction]=useState<{name:string;content:string}|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [importing,setImporting]=useState(false);
  const [pasted,setPasted]=useState('');
  const [operation,setOperation]=useState<LocalOp>('text-audit');
  const [source,setSource]=useState('');
  const [result,setResult]=useState('');
  const catalog=state.catalog;
  const matches=catalog?matchCatalog(catalog,task):[];
  const selected=catalog?.entries.find(e=>e.name===chosen);
  function installCatalog(raw:string) {
    try {
      const catalog=parseImportedCatalog(raw);
      update({catalog,mode:'local',inspectionEnabled:false});
      setMessage(`Loaded ${catalog.entries.length} skills in this tab. Nothing uploaded.`);
      setChosen('');setInstruction(null);setPasted('');setResult('');
    } catch (error) {
      if(error instanceof SyntaxError) setMessage('The file is not complete JSON. Download the catalog again, or paste the complete JSON below.');
      else if(new TextEncoder().encode(raw).length>CATALOG_LIMIT) setMessage('Catalog exceeds 100 KB. Choose the original Macro Skills catalog.');
      else if(!raw.trim()) setMessage('Catalog is empty. Download the original file and try again.');
      else setMessage('This JSON is not a valid Macro Skills catalog. Use the original verified catalog.');
    }
  }
  async function importCatalog(input:HTMLInputElement) {
    const file=input.files?.[0];
    if(!file||importing)return;
    setImporting(true);setMessage('Reading catalog on this device…');
    try{
      if(file.size>CATALOG_LIMIT){setMessage('Catalog exceeds 100 KB. Choose the original Macro Skills catalog.');return;}
      let raw:string;
      try{raw=await file.text();}
      catch{
        // Older/mobile file providers may only support FileReader.
        raw=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(Error('unreadable'));reader.onerror=()=>reject(Error('unreadable'));reader.onabort=()=>reject(Error('aborted'));reader.readAsText(file);});
      }
      installCatalog(raw);
    }catch{setMessage('Could not read the selected file. Save it to Downloads first, then try again or paste the JSON below.');}
    finally{input.value='';setImporting(false);}
  }
  async function loadOwner(){
    setBusy(true);setMessage('');
    try{
      const response=await fetch('/api/macro-skills',{cache:'no-store'});
      if(!response.ok)throw Error('unavailable');
      const data=await response.json();
      update({catalog:parseCatalog(JSON.stringify(data.catalog)),mode:'owner',inspectionEnabled:data.inspectionEnabled===true});
      setChosen('');setInstruction(null);setMessage('Private owner catalog loaded.');
    }catch{setMessage('Owner registry not configured or sign-in required. Import the verified catalog locally.')}
    finally{setBusy(false);}
  }
  async function inspect(name:string){
    if(state.mode!=='owner'||!state.inspectionEnabled)return;
    setBusy(true);setInstruction(null);setMessage('');
    try{
      const response=await fetch('/api/macro-skills?inspect='+encodeURIComponent(name),{cache:'no-store'});
      if(!response.ok)throw Error('unavailable');
      const data=await response.json();
      if(data.name!==name||typeof data.content!=='string')throw Error('invalid');
      setInstruction({name,content:data.content});setMessage('Pinned instructions verified. Display only; not executed.');
    }catch{setMessage('Instructions unavailable or failed the integrity check.')}
    finally{setBusy(false);}
  }
  function choose(name:string){
    setChosen(name);setInstruction(null);setResult('');
    const ops=localOpsForSkill(name);
    if(ops.length)setOperation(ops[0]);
  }
  return <section className={styles.card} aria-label="Skill recommendations">
    <div className={styles.cardHeading}><div><span className={styles.kicker}>03 / Skills</span><h2><Sparkles size={20}/> Macro Skills</h2></div><span className={styles.badge}>{catalog?catalog.entries.length+' skills':'Local subset'}</span></div>
    <p className={styles.small}>Download your private catalog to this device, then choose it here or paste its JSON. No AI API key is needed. Catalog stays in this tab and is never added to a model prompt automatically.</p>
    <div className={styles.actions}>
      <label className={styles.label}>Import catalog<input className={styles.field} type="file" aria-label="Import Macro catalog" disabled={importing||busy} onChange={e=>{void importCatalog(e.currentTarget)}}/></label>
      <button className={styles.button} type="button" onClick={loadOwner} disabled={busy||importing}>Load owner registry</button>
      {catalog&&<button className={styles.textButton} type="button" onClick={()=>{update(empty);setChosen('');setInstruction(null);setMessage('Catalog cleared.')}}>Clear catalog</button>}
    </div>
    <details><summary>Import by pasting JSON instead</summary><label className={styles.label}>Catalog JSON<textarea className={styles.task} aria-label="Catalog JSON" rows={4} maxLength={CATALOG_LIMIT} value={pasted} onChange={e=>setPasted(e.target.value)} autoComplete="off" spellCheck={false}/></label><button className={styles.button} type="button" disabled={!pasted.trim()||importing||busy} onClick={()=>installCatalog(pasted)}>Import pasted catalog</button></details>
    {catalog&&<p className={styles.small}>Snapshot {catalog.commit.slice(0,12)} · {state.mode==='owner'?'Authenticated registry':'Imported in this tab (no server verification)'}</p>}
    {message&&<p role="status" className={styles.notice}>{message}</p>}
    <label className={styles.label}>What are you working on?<textarea className={styles.task} rows={2} maxLength={3000} value={task} onChange={e=>setTask(e.target.value)}/></label>
    {catalog?<><ul className={styles.skillList}>{matches.map(m=><li key={m.entry.name}><div><strong>{m.entry.name}</strong><span>{m.reason}</span></div><button type="button" className={styles.textButton} onClick={()=>choose(m.entry.name)}>Select</button></li>)}</ul>
      {!matches.length&&<p className={styles.small}>No confident match. Search the catalog below.</p>}
      <label className={styles.label}>Search all {catalog.entries.length} skills<input className={styles.field} value={query} onChange={e=>setQuery(e.target.value)} maxLength={80}/></label>
      <select className={styles.field} aria-label="Select catalog skill" value={chosen} onChange={e=>choose(e.target.value)}><option value="">Choose a skill…</option>{catalog.entries.filter(e=>e.name===chosen||e.name.includes(query.toLowerCase())).map(e=><option key={e.name} value={e.name}>{e.name}</option>)}</select>
      {selected&&<><p className={styles.small}>{selected.name} · {selected.group}. Recommendation, not execution.{localOpsForSkill(selected.name).length?' A constrained local helper is available.':' No executable adapter for this skill.'}</p>
        {state.mode==='owner'&&state.inspectionEnabled?<button className={styles.button} disabled={busy} onClick={()=>inspect(selected.name)}>Inspect pinned instructions (GitHub read)</button>:<p className={styles.small}>Instruction inspection requires the authenticated owner registry and a read-only GitHub connection.</p>}
        {instruction?.name===selected.name&&<pre className={styles.macroOutput}>{instruction.content}</pre>}
      </>}
    </>:<ul className={styles.skillList}>{suggestSkills(task).map(skill=><li key={skill.name}><div><strong>{skill.name}</strong><span>{skill.capability}</span></div></li>)}</ul>}
    <div className={styles.macroTools}>
      <strong>Safe local helpers</strong><p className={styles.small}>Fixed utilities, not execution of SKILL.md or arbitrary programs. No calls to external services.</p>
      <label className={styles.label}>Operation<select className={styles.field} value={operation} onChange={e=>{setOperation(e.target.value as LocalOp);setResult('')}}>{Object.entries(LOCAL_OPS).map(([id,o])=><option key={id} value={id}>{o.label}</option>)}</select></label>
      <label className={styles.label}>Input<textarea className={styles.task} maxLength={24000} rows={3} value={source} onChange={e=>{setSource(e.target.value);setResult('')}}/></label>
      <button className={styles.primary} type="button" onClick={()=>{try{setResult(runLocalOperation(operation,source));setMessage('Local operation complete.');}catch{setResult('');setMessage('Invalid input or output exceeds the allowed limit.')}}}>Run local helper</button>
      {result&&<pre className={styles.macroOutput} aria-label="Local helper result">{result}</pre>}
    </div>
  </section>;
}
