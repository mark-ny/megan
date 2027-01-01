'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, FileText, LibraryBig, Paperclip, Search, ShieldCheck, Trash2, UploadCloud, X } from 'lucide-react';
import { buildKnowledgeContext, citationLabel, KNOWLEDGE_LIMITS, safeFileName, searchKnowledge, type KnowledgeChunk, type KnowledgeDocument } from '@/lib/knowledge';
import { importKnowledgeFile } from '@/lib/knowledge/browser';
import styles from './knowledge/KnowledgePanel.module.css';
import CreativeTeamLibrary from './knowledge/CreativeTeamLibrary';

/** Only this JS page session holds documents; no browser persistence or server storage. */
let sessionDocuments: KnowledgeDocument[] = [];
let nextSourceId = 1;

export default function KnowledgePanel({ onUseContext, onUseCreativeContext }: { onUseContext: (context: string) => boolean | void; onUseCreativeContext?: (context: string) => boolean | void }) {
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    setDocuments(sessionDocuments);
    return () => { mountedRef.current = false; abortRef.current?.abort(); };
  }, []);
  const hits = useMemo(() => searchKnowledge(documents, query, source || undefined), [documents, query, source]);
  const selectedChunks = useMemo(() => selected.map(id => documents.flatMap(d => d.chunks).find(c => c.id === id)).filter((c): c is KnowledgeChunk => Boolean(c)), [documents, selected]);
  const attachment = useMemo(() => buildKnowledgeContext(selectedChunks), [selectedChunks]);
  const libraryChars = documents.reduce((sum, doc) => sum + doc.originalCharCount, 0);
  function sync(next: KnowledgeDocument[]) { sessionDocuments = next; if (mountedRef.current) setDocuments(next); }
  function toggle(id: string) { setSelected(old => old.includes(id) ? old.filter(v => v !== id) : [...old, id]); setNotice(''); }
  function remove(id: string) {
    sync(sessionDocuments.filter(doc => doc.id !== id));
    setSelected(old => old.filter(chunkId => !chunkId.startsWith(id + ':')));
    if (source === id) setSource('');
    setNotice('Source removed from this page session. Already staged or sent chat context is unchanged.');
  }
  function clearAll() {
    abortRef.current?.abort();
    sync([]); setSource(''); setQuery(''); setSelected([]); setError('');
    setNotice('Local library cleared. Already staged or sent chat context is unchanged.');
  }
  async function upload(files: FileList | null) {
    if (!files || busy) return;
    const incoming = Array.from(files);
    setError(''); setNotice('');
    const room = KNOWLEDGE_LIMITS.maxFiles - sessionDocuments.length;
    if (!room) { setError('The library already has 8 documents. Remove one before importing.'); return; }
    const list = incoming.slice(0, room);
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    let imported = 0;
    const problems: string[] = [];
    if (incoming.length > room) problems.push('Only ' + room + ' file slots are available.');
    setBusy(true);
    for (const file of list) {
      if (controller.signal.aborted) break;
      try {
        const id = crypto.randomUUID();
        const document = await importKnowledgeFile(file, { id, sourceId: 'D' + nextSourceId }, controller.signal);
        if (controller.signal.aborted || !mountedRef.current) break;
        if (sessionDocuments.reduce((sum, d) => sum + d.originalCharCount, 0) + document.originalCharCount > KNOWLEDGE_LIMITS.maxLibraryChars)
          throw new Error('The library exceeds its 400,000-character limit. Remove other documents first.');
        nextSourceId++;
        sync([...sessionDocuments, document]); imported++;
      } catch (err) {
        if (controller.signal.aborted) break;
        problems.push(safeFileName(file.name) + ': ' + (err instanceof Error ? err.message : 'Import failed.'));
      }
    }
    if (!mountedRef.current) return;
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
    if (imported || controller.signal.aborted) setNotice(controller.signal.aborted ? 'Import cancelled. Successfully imported sources remain.' : imported + (imported === 1 ? ' source imported.' : ' sources imported.'));
    if (problems.length) setError(problems.join('\n'));
  }
  return (
    <section className="section-view" aria-labelledby="knowledge-heading">
      <div className={styles.wrapper}>
        <div className={styles.header}>
          <div>
            <div className="eyebrow"><span/>REFERENCE WORKSPACE</div>
            <h1 id="knowledge-heading">Knowledge library<span>.</span></h1>
            <p>Explore built-in creative guidance or supporting evidence in your own files, then choose exactly what Megan may use.</p>
          </div>
          <div className={styles.privacy}><ShieldCheck size={18}/><div><strong>Imported files local</strong><small>Files stay in this page session</small></div></div>
        </div>
        <CreativeTeamLibrary onStage={onUseCreativeContext??onUseContext}/>
        <div className={styles.localHeading} id="local-knowledge-heading" tabIndex={-1}><h2>Your document library</h2><p>Imported files and cited evidence stay separate from the built-in creative guidance.</p></div>
        <div className={styles.layout}>
          <section className={styles.sources} aria-labelledby="sources-heading">
            <div className={styles.sectionHeading}><h2 id="sources-heading"><LibraryBig size={16}/> Sources</h2><span>{documents.length} / {KNOWLEDGE_LIMITS.maxFiles}</span></div>
            <input ref={inputRef} id="knowledge-files" className={styles.fileInput} type="file" accept=".pdf,.txt,.md,.markdown,.csv,.json,.log" multiple disabled={busy} onChange={e => void upload(e.target.files)}/>
            <label htmlFor="knowledge-files" className={styles.upload} aria-disabled={busy}>
              <UploadCloud size={26}/><strong>{busy ? 'Reading files locally…' : 'Choose files'}</strong><small>PDF, TXT, MD, CSV, JSON, LOG</small><small>8 MB per file · text-based PDF up to 100 pages</small>
            </label>
            {busy && <button className="secondary-button" onClick={() => abortRef.current?.abort()}><X size={14}/> Cancel import</button>}
            <p className={styles.small}>Document text remains in memory until this page reloads or you clear it. No content is sent to a model by importing or searching.</p>
            <div className={styles.sourceList}>
              {!documents.length && <p className={styles.empty}>Your imported documents appear here.</p>}
              {documents.map(doc => (
                <div className={styles.sourceRow} key={doc.id}>
                  <button type="button" className={source === doc.id ? styles.sourceActive : styles.sourceButton} onClick={() => {setSource(source === doc.id ? '' : doc.id); setNotice('');}} aria-pressed={source === doc.id} title={'Filter to ' + doc.fileName}>
                    <FileText size={16}/><span><strong>{doc.fileName}</strong><small>{doc.sourceId} · {doc.format.toUpperCase()} · {doc.pageCount ? doc.pageCount + ' pages · ' : ''}{doc.chunks.length} excerpts</small></span>
                  </button>
                  <button type="button" className={styles.remove} onClick={() => remove(doc.id)} aria-label={'Remove ' + doc.fileName} disabled={busy}><Trash2 size={15}/></button>
                </div>
              ))}
            </div>
            {documents.length > 0 && <div className={styles.footerSources}><small>{Math.ceil(libraryChars / 1000)}K / 400K characters</small><button type="button" className={styles.textButton} disabled={busy} onClick={clearAll}>Clear library</button></div>}
          </section>
          <section className={styles.results} aria-labelledby="evidence-heading">
            <div className={styles.sectionHeading}><h2 id="evidence-heading"><BookOpen size={16}/> Evidence</h2><span>{hits.length} {query.trim() ? 'matches' : 'preview excerpts'}</span></div>
            <div className={styles.searchRow}>
              <label className={styles.search}><Search size={17}/><input aria-label="Search document text" value={query} onChange={e => setQuery(e.target.value)} maxLength={KNOWLEDGE_LIMITS.maxQueryChars} placeholder="Search document text…"/></label>
              <label className={styles.selectLabel}><span className={styles.srOnly}>Filter by source</span><select value={source} onChange={e => setSource(e.target.value)}><option value="">All sources</option>{documents.map(d => <option key={d.id} value={d.id}>{d.sourceId}: {d.fileName}</option>)}</select></label>
            </div>
            {error && <div role="alert" className={styles.error}>{error}</div>}
            {notice && <div role="status" className={styles.notice}>{notice}</div>}
            {documents.length === 0 ? <div className={styles.placeholder}><BookOpen size={36}/><h3>Start with a document</h3><p>You can search your own notes, reports, or text-based PDFs and inspect the cited excerpts before sharing anything with Megan.</p></div> :
              hits.length === 0 ? <div className={styles.placeholder}><Search size={32}/><h3>No matching excerpts</h3><p>Try a more specific word, alternate spelling, or another source.</p></div> :
              <div className={styles.hits}>{hits.map(hit => (
                <article className={selected.includes(hit.id) ? styles.hitSelected : styles.hit} key={hit.id}>
                  <label className={styles.hitLabel}><input type="checkbox" checked={selected.includes(hit.id)} onChange={() => toggle(hit.id)} aria-label={'Select ' + citationLabel(hit)}/><span className={styles.cite}>{citationLabel(hit)}</span><span className={styles.hitFile}>{hit.fileName}</span></label>
                  <p>{hit.text}</p>
                </article>
              ))}</div>}
            {selectedChunks.length > 0 && <div className={styles.attachment}>
              <div><strong>{selectedChunks.length} selected excerpt{selectedChunks.length === 1 ? '' : 's'}</strong><small>These excerpts will be staged in the chat. They may contain sensitive or untrusted text; review before sending.</small></div>
              <details className={styles.preview}><summary>Review exact staged context ({attachment.text.length.toLocaleString()} characters)</summary><pre>{attachment.text}</pre></details>
              <div className={styles.selectionSummary}>{selectedChunks.map(c => <button type="button" key={c.id} className={styles.chip} onClick={() => toggle(c.id)} aria-label={'Deselect ' + citationLabel(c)}>{citationLabel(c)}<X size={12}/></button>)}</div>
              {attachment.skipped > 0 && <p className={styles.small}>{attachment.skipped} excerpt(s) exceed the context limit and will not be included. Deselect some excerpts to include them instead.</p>}
              <div className={styles.actions}><button className="secondary-button" onClick={() => setSelected([])}>Clear selection</button><button className="primary-button" disabled={!attachment.text || busy} onClick={() => {
                if (!attachment.text) return;
                if (onUseContext(attachment.text) === false) { setError('The chat could not accept this attachment. Remove other context or try again after the current response.'); return; }
                setNotice(attachment.included + ' excerpt(s) staged for chat; send only when you are ready.');
              }}><Paperclip size={16}/> Attach {attachment.included} excerpt{attachment.included === 1 ? '' : 's'}</button></div>
            </div>}
            <div className={styles.limitations}><Check size={15}/> Page and line references reflect extracted text. Scanned PDFs, images, Drive and live web search aren’t connected in this version.</div>
          </section>
        </div>
      </div>
    </section>
  );
}
