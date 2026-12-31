'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Code2, Copy, Download, Eye, Monitor, PenLine, ShieldCheck, Smartphone, X } from 'lucide-react';
import { ARTIFACT_LIMIT_BYTES, buildArtifactPreview, createArtifactDownload, type Artifact } from '@/lib/execution/artifacts';
import { completeCSS, CSS_SAMPLE, type ChatArtifact } from '@/lib/execution/chat-artifact';
import styles from './ChatArtifactPanel.module.css';
import ArtifactRunFrame from './ArtifactRunFrame';
import SaveToDrive from './SaveToDrive';
import {artifactDiff} from '@/lib/execution/revisions';

export default function ChatArtifactPanel({ value, onClose,versions=[],onSaveVersion,accountId }: {accountId?:string|null;value:ChatArtifact;onClose:()=>void;versions?:{source:string;createdAt:number}[];onSaveVersion?:(source:string)=>void}){
  const [source,setSource]=useState(versions.at(-1)?.source??value.artifact.source);
  const [renderedSource,setRenderedSource]=useState(versions.at(-1)?.source??value.artifact.source);
  const [mode,setMode]=useState<'preview'|'code'>('preview');
  const [viewport,setViewport]=useState<'desktop'|'phone'>('desktop');
  const [interactive,setInteractive]=useState(false);
  const [run,setRun]=useState<Artifact|null>(null);
  const stopRun=useCallback(()=>setRun(null),[]);
  const [compare,setCompare]=useState<string|null>(null);
  const [revision,setRevision]=useState('latest');
  const [rendered,setRendered]=useState<{html:string;removed:number}|null>(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [copied,setCopied]=useState(false);
  const closeRef=useRef<HTMLButtonElement>(null);
  const timeout=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const artifact:Artifact={...value.artifact,source};
  function makePreview(text:string,enableNative=interactive){
    try{
      if(value.cssOnly&&!completeCSS(text))throw Error('Finish the stylesheet before previewing.');
      const previewArtifact:Artifact=value.cssOnly?{title:'CSS sample preview',kind:'html',source:'<style>'+text+'</style>'+CSS_SAMPLE}:{...value.artifact,source:text};
      setRendered(buildArtifactPreview(previewArtifact,document,{interactive:enableNative}));setRenderedSource(text);setError('');setNotice('');
    }catch(reason){setError(reason instanceof Error?reason.message:'Unable to preview this artifact.');setRendered(null);}
  }
  useEffect(()=>{
    makePreview(source);
    // The mobile preview replaces chat with an accessible tab. Focus its
    // back control, without stealing desktop focus during automatic opening.
    if(window.matchMedia('(max-width:1050px)').matches)closeRef.current?.focus();
    return ()=>{if(timeout.current)clearTimeout(timeout.current)};
    // The panel is keyed by the source message and mounts once per artifact.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  function closeAndSave(){
    if(onSaveVersion&&source!==(versions.at(-1)?.source??value.artifact.source)&&source.trim()&&new TextEncoder().encode(source).byteLength<=ARTIFACT_LIMIT_BYTES)onSaveVersion(source);
    onClose();
  }
  useEffect(()=>{
    function closeOnEscape(e:KeyboardEvent){if(e.key==='Escape')closeAndSave()}
    const panel=closeRef.current?.closest('aside');
    panel?.addEventListener('keydown',closeOnEscape as EventListener);
    return()=>panel?.removeEventListener('keydown',closeOnEscape as EventListener);
  },[onClose,onSaveVersion,source,versions,value.artifact.source]);
  async function copy(){
    try{await navigator.clipboard.writeText(source);setCopied(true);setNotice('Source copied.');if(timeout.current)clearTimeout(timeout.current);timeout.current=setTimeout(()=>setCopied(false),1500)}
    catch{setNotice('Clipboard unavailable. Select and copy the source in Code.')}
  }
  function download(original=false){
    try{
      const file=createArtifactDownload(artifact,document,original);
      const url=URL.createObjectURL(new Blob([file.content],{type:file.mime}));
      const anchor=document.createElement('a');anchor.href=url;anchor.download=file.filename;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      setNotice('Download started.');setError('');
    }catch(reason){setError(reason instanceof Error?reason.message:'Download failed.')}
  }
  const stale=source!==renderedSource;
  return <aside id="chat-artifact-panel" className={styles.panel} aria-label="Generated artifact">
    <div className={styles.heading}>
      <div className={styles.title}><span>ARTIFACT / {value.cssOnly?'CSS':'HTML'}</span><h2>{value.artifact.title}</h2></div>
      <button ref={closeRef} type="button" className={styles.close} aria-label="Close artifact preview" onClick={closeAndSave}><X size={17}/><span>Back to chat</span></button>
    </div>
    <div className={styles.toolbar}>
      <div className={styles.tabs} role="group" aria-label="Artifact view">
        <button type="button" aria-pressed={mode==='preview'} onClick={()=>{setMode('preview');if(stale)makePreview(source)}}><Eye size={15}/> Preview</button>
        <button type="button" aria-pressed={mode==='code'} onClick={()=>{stopRun();setMode('code')}}><Code2 size={15}/> Code</button>
      </div>
      <div className={styles.tools}>
        <button aria-label="Copy artifact source" title="Copy source" type="button" onClick={()=>void copy()}>{copied?<Check size={16}/>:<Copy size={16}/>}</button>
        <button aria-label={value.cssOnly?'Download stylesheet':'Download safe HTML'} title={value.cssOnly?'Download stylesheet':'Download safe HTML'} type="button" onClick={()=>download()}><Download size={16}/></button>
      </div>
    </div>
    {mode==='preview'?<>
      {!value.cssOnly&&<div className={styles.runControls}>{run?<button type="button" onClick={stopRun}>Stop run</button>:<button type="button" onClick={()=>{setRun({...artifact});setNotice('Limited isolated JavaScript run. Do not enter sensitive data.');}}>Run limited JS</button>}<span>Local only · no network · 90s max</span></div>}
      <div className={styles.previewControls}><span><ShieldCheck size={13}/> {interactive?'Interactive controls':'Static preview'}</span><label className="text-xs flex items-center gap-1"><input type="checkbox" checked={interactive} onChange={e=>{setInteractive(e.target.checked);makePreview(source,e.target.checked)}}/> Enable native controls</label><div className={styles.tools}><button type="button" aria-label="Full-width artifact preview" aria-pressed={viewport==='desktop'} onClick={()=>setViewport('desktop')}><Monitor size={16}/></button><button type="button" aria-label="Phone artifact preview" aria-pressed={viewport==='phone'} onClick={()=>setViewport('phone')}><Smartphone size={16}/></button></div></div>
      <div className={styles.canvas}>{run?<ArtifactRunFrame artifact={run} className={viewport==='phone'?styles.phone:styles.frame} onStop={stopRun}/>:rendered?<iframe title={interactive?"Generated website interactive preview":"Generated website static preview"} className={viewport==='phone'?styles.phone:styles.frame} sandbox="" referrerPolicy="no-referrer" srcDoc={rendered.html}/>:<div className={styles.empty}>{error?'This code could not be previewed safely. Edit it in Code.':'Preparing static preview…'}</div>}</div>
    </>:<div className={styles.codeView}>
      <div className={styles.revisions}><label>Revision <select aria-label="Artifact versions" value={revision} onChange={e=>{setRevision(e.target.value);setCompare(e.target.value==='original'?value.artifact.source:e.target.value==='latest'?versions.at(-1)?.source??value.artifact.source:versions[Number(e.target.value)]?.source??value.artifact.source)}}><option value="latest">Latest saved</option><option value="original">Original</option>{versions.map((v,i)=><option key={i} value={i}>Version {i+1} · {new Date(v.createdAt).toLocaleString()}</option>)}</select></label><button type="button" onClick={()=>{const chosen=revision==='original'?value.artifact.source:revision==='latest'?versions.at(-1)?.source??value.artifact.source:versions[Number(revision)]?.source??value.artifact.source;setCompare(chosen)}}>Compare draft</button><button type="button" onClick={()=>{const chosen=revision==='original'?value.artifact.source:revision==='latest'?versions.at(-1)?.source??value.artifact.source:versions[Number(revision)]?.source??value.artifact.source;setSource(chosen);setNotice('Revision restored to draft. Save version to retain it.');setCompare(null)}}>Restore to draft</button></div>
      {compare!==null&&<div className={styles.diff} aria-label="Artifact revision diff"><button type="button" onClick={()=>setCompare(null)}>Close diff</button>{artifactDiff(compare,source).lines.map((line,i)=><pre key={i} data-kind={line.kind}>{line.kind==='added'?'+ ':line.kind==='removed'?'- ':'  '}{line.text}</pre>)}{artifactDiff(compare,source).truncated&&<p>Diff display limited to 250 lines.</p>}</div>}
      <label htmlFor="chat-artifact-source"><PenLine size={14}/> Edit artifact source</label>
      <textarea id="chat-artifact-source" aria-label="Generated artifact source" spellCheck={false} maxLength={ARTIFACT_LIMIT_BYTES} value={source} onChange={e=>{setSource(e.target.value);setError('');setNotice('')}}/>
      <div className={styles.codeActions}>{onSaveVersion&&<button type="button" onClick={()=>{if(!source.trim()||new TextEncoder().encode(source).byteLength>ARTIFACT_LIMIT_BYTES){setError('Enter source up to 100 KB.');return;}if(source===(versions.at(-1)?.source??value.artifact.source)){setNotice('Already the latest version.');return;}onSaveVersion(source);setRevision('latest');setNotice('Version retained; check conversation sync status.');}}>Save version</button>}<span>{new TextEncoder().encode(source).byteLength.toLocaleString()} / 100 KB</span><button type="button" onClick={()=>{makePreview(source);setMode('preview')}}><Eye size={15}/> Update preview</button></div>
      <SaveToDrive filename={value.cssOnly?'Megan-stylesheet.txt':'Megan-artifact-source.txt'} mimeType="text/plain" content={source} accountId={accountId} disabled={!source.trim()}/>
      {!value.cssOnly&&<button type="button" className={styles.original} onClick={()=>download(true)}><Download size={14}/> Download original HTML as text</button>}
    </div>}
    <div className={styles.footer}>
      {value.cssOnly&&<p>CSS-only demo: this canvas uses sample HTML, not a generated website.</p>}
      <p><ShieldCheck size={14}/> {run?'Limited JavaScript interpreter. Only supported event handlers, arithmetic and text/value updates. No arbitrary JS, network, forms, storage or navigation.':interactive?'Interactive native HTML controls and CSS states only. Do not enter real or sensitive data. No JavaScript or form actions.':'Static, isolated preview. No JavaScript, external resources, form submissions or navigation.'}</p>
      {rendered&&rendered.removed>0&&<p>{rendered.removed} unsupported elements or attributes omitted.</p>}
      {error&&<p role="alert" className={styles.error}>{error}</p>}{notice&&<p role="status">{notice}</p>}
    </div>
  </aside>;
}
