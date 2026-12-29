'use client';

import { useEffect, useState, useRef } from 'react';
import {
  Plus, ArrowUp, Sparkles, Cpu, Columns2, MessageSquare, KeyRound,
  Copy, Check, Trash2, RefreshCw, Database, Sun, Moon, X, Menu,
  Code2, Bug, PenLine, Mail, ListChecks, Route, ArrowRight, SlidersHorizontal, Search, ShieldCheck, ChevronDown
} from 'lucide-react';
import MeganCore from '@/components/MeganCore';
import { DEFAULT_MODELS, WORK_TEMPLATES, type AIModel } from '@/lib/models';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  provider?: string;
  modelId?: string;
  modelName?: string;
  latency?: number;
  error?: boolean;
}

interface ConversationSummary {
  id: string;
  title: string;
  modelId: string;
  messageCount?: number;
}

export default function HomePage() {
  const [tab, setTab] = useState<'workspace' | 'compare' | 'models'>('workspace');
  const [dark, setDark] = useState(true);
  const [models, setModels] = useState<AIModel[]>(DEFAULT_MODELS);
  const [activeModelId, setActiveModelId] = useState('openrouter/free');
  const [compareA, setCompareA] = useState('openrouter/free');
  const [compareB, setCompareB] = useState('z-ai/glm-5.3:free');

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [localTasks, setLocalTasks] = useState<Record<string, { summary: ConversationSummary; messages: Message[]; system: string }>>({});
  const [loaded, setLoaded] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [showSystem, setShowSystem] = useState(false);

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  // Compare state
  const [cmpInput, setCmpInput] = useState('');
  const [cmpLoading, setCmpLoading] = useState(false);
  const [cmpOutA, setCmpOutA] = useState<{ text: string; latency?: number; error?: boolean }>({ text: '' });
  const [cmpOutB, setCmpOutB] = useState<{ text: string; latency?: number; error?: boolean }>({ text: '' });

  // Models filter
  const [filter, setFilter] = useState<'all' | 'google' | 'openrouter' | 'vision' | 'coding'>('all');
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);

  // Keys modal & health
  const [showKeys, setShowKeys] = useState(false);
  const [orKey, setOrKey] = useState('');
  const [googleKey, setGoogleKey] = useState('');
  const [draftOrKey, setDraftOrKey] = useState('');
  const [draftGoogleKey, setDraftGoogleKey] = useState('');
  const [serverStatus, setServerStatus] = useState<{ db: boolean; or: boolean; google: boolean }>({
    db: false,
    or: false,
    google: false,
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('megan_tasks_v1');
      if (saved) setLocalTasks(JSON.parse(saved));
      const theme = localStorage.getItem('megan_theme');
      if (theme) setDark(theme === 'dark');
    } catch { /* Storage can be unavailable. */ }
    setLoaded(true);

    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => {
        setServerStatus({
          db: Boolean(d?.database?.connected),
          or: Boolean(d?.serverKeys?.openrouter),
          google: Boolean(d?.serverKeys?.google),
        });
      })
      .catch(() => {});

    fetch('/api/conversations')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d?.conversations)) setConversations(d.conversations);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try { sessionStorage.setItem('megan_tasks_v1', JSON.stringify(localTasks)); } catch { /* quota */ }
  }, [localTasks, loaded]);
  useEffect(() => {
    if (loaded) try { localStorage.setItem('megan_theme', dark ? 'dark' : 'light'); } catch { /* unavailable */ }
  }, [dark, loaded]);
  useEffect(() => {
    function escape(e: KeyboardEvent) { if (e.key === 'Escape') { setShowKeys(false); setSidebarOpen(false); } }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  useEffect(() => {
    if (feedRef.current) feedRef.current.scrollTop = messages.length || loading ? feedRef.current.scrollHeight : 0;
  }, [messages, loading]);

  const getModel = (id: string) => models.find((m) => m.id === id) || models[0];

  function copy(text: string, id: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  function startNewChat(tplSystem = '', tplPrompt = '') {
    if (loading) return;
    setSidebarOpen(false);
    setCurrentId(null);
    setMessages([]);
    setSystemPrompt(tplSystem);
    setShowSystem(Boolean(tplSystem));
    setInput(tplPrompt);
    setTab('workspace');
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function openConversation(id: string) {
    if (loading) return;
    setSidebarOpen(false);
    const local = localTasks[id];
    if (local) {
      setCurrentId(id); setMessages(local.messages); setSystemPrompt(local.system);
      setActiveModelId(local.summary.modelId); setTab('workspace'); return;
    }
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(id)}`);
      if (!res.ok) return;
      const data = await res.json();
      setCurrentId(id);
      setMessages(data.messages || []);
      setSystemPrompt(data.conversation?.systemPrompt || '');
      if (data.conversation?.modelId) setActiveModelId(data.conversation.modelId);
      setTab('workspace');
    } catch { /* ignore */ }
  }

  async function deleteConversation(id: string) {
    if (loading) return;
    if (conversations.some(c => c.id === id) && !window.confirm('Delete this saved conversation?')) return;
    setLocalTasks(prev => { const next = {...prev}; delete next[id]; return next; });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (currentId === id) startNewChat();
    try {
      if (conversations.some(c => c.id === id)) await fetch(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch { /* ignore */ }
  }

  async function handleSend() {
    const prompt = input.trim();
    if (!prompt || loading) return;

    const model = getModel(activeModelId);
    if (!(model.provider === 'google' ? googleKey || serverStatus.google : orKey || serverStatus.or)) {
      setShowKeys(true); setNotice('Connect a key for the selected provider. Your prompt is still here.'); return;
    }
    const convId = currentId || crypto.randomUUID();
    if (!currentId) setCurrentId(convId);

    const userMsg: Message = { id: `u_${Date.now()}`, role: 'user', content: prompt };
    const nextHistory = [...messages.filter(m => !m.error), userMsg];
    setMessages(nextHistory);
    const summary = { id: convId, title: localTasks[convId]?.summary.title || conversations.find(c => c.id === convId)?.title || prompt.slice(0, 60), modelId: model.id };
    setLocalTasks(prev => ({...prev, [convId]: {summary, messages: nextHistory, system: systemPrompt}}));
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: convId,
          conversationTitle: prompt.slice(0, 60),
          provider: model.provider,
          modelId: model.id,
          modelName: model.name,
          systemPrompt,
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          apiKey: model.provider === 'google' ? googleKey : orKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { id: `e_${Date.now()}`, role: 'assistant', content: data.error || 'Request failed', error: true, modelName: model.name, provider: model.provider },
        ]);
      } else {
        const answer: Message = {id: `a_${Date.now()}`, role:'assistant', content: data.reply, provider: model.provider, modelId: model.id, modelName: model.name, latency: data.latency};
        const finished = [...nextHistory, answer];
        setMessages(finished);
        setLocalTasks(prev => ({...prev, [convId]: {summary, messages: finished, system: systemPrompt}}));
        // Refresh Neon list
        fetch('/api/conversations')
          .then((r) => r.json())
          .then((d) => {
            if (Array.isArray(d?.conversations)) setConversations(d.conversations);
          })
          .catch(() => {});
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: 'assistant', content: err instanceof Error ? err.message : 'Network error', error: true },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function handleCompare() {
    const prompt = cmpInput.trim();
    if (!prompt || cmpLoading) return;
    const ready = [compareA,compareB].every(id => getModel(id).provider === 'google' ? googleKey || serverStatus.google : orKey || serverStatus.or);
    if (!ready) { setShowKeys(true); setNotice('Connect keys for both selected providers.'); return; }
    setCmpLoading(true);
    setCmpOutA({ text: 'Thinking...' });
    setCmpOutB({ text: 'Thinking...' });

    const runOne = async (modelId: string, setter: typeof setCmpOutA) => {
      const m = getModel(modelId);
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: m.provider,
            modelId: m.id,
            modelName: m.name,
            messages: [{ role: 'user', content: prompt }],
            apiKey: m.provider === 'google' ? googleKey : orKey,
          }),
        });
        const d = await res.json();
        if (!res.ok) setter({ text: d.error || 'Failed', error: true });
        else setter({ text: d.reply, latency: d.latency });
      } catch (e) {
        setter({ text: e instanceof Error ? e.message : 'Network error', error: true });
      }
    };

    await Promise.allSettled([runOne(compareA, setCmpOutA), runOne(compareB, setCmpOutB)]);
    setCmpLoading(false);
  }

  async function syncModels() {
    setSyncing(true);
    try {
      const res = await fetch('/api/models');
      const data = await res.json();
      if (Array.isArray(data?.models)) { setModels(data.models); setNotice('Model list refreshed. Availability and quotas vary by provider.'); }
      else setNotice('Unable to refresh models. Keeping the curated list.');
    } catch { setNotice('Unable to refresh models. Keeping the curated list.'); } finally {
      setSyncing(false);
    }
  }

  function saveKeys() {
    setOrKey(draftOrKey.trim()); setGoogleKey(draftGoogleKey.trim());
    setShowKeys(false); setNotice('Connection settings updated for this session.');
  }

  const filteredModels = models.filter((m) => {
    if (filter === 'google' && m.provider !== 'google') return false;
    if (filter === 'openrouter' && m.provider !== 'openrouter') return false;
    if (filter === 'vision' && !m.vision) return false;
    if (filter === 'coding' && !m.coding) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return `${m.name} ${m.id} ${m.desc}`.toLowerCase().includes(q);
    }
    return true;
  });

  useEffect(() => { if (showKeys) { setDraftOrKey(orKey); setDraftGoogleKey(googleKey); } }, [showKeys, orKey, googleKey]);
  const hasAnyKey = Boolean(orKey || googleKey || serverStatus.or || serverStatus.google);
  const allTasks = [...Object.values(localTasks).map(t => t.summary).reverse(), ...conversations.filter(c => !localTasks[c.id])];
  const selected = getModel(activeModelId);
  const templateIcons = [Code2, Bug, PenLine, Mail, ListChecks, Route];
  const templateDetails = ['Build or improve code','Find the root cause','Find the right words','Write a clear message','Turn notes into insights','Break down a big goal'];
  const providerLabel = (m: AIModel) => m.provider === 'google' ? 'Google AI Studio' : 'OpenRouter';
  const modelOptions = <>{(['openrouter','google'] as const).map(provider => <optgroup key={provider} label={provider === 'google' ? 'Google AI Studio' : 'OpenRouter'}>{models.filter(m => m.provider === provider).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>)}</>;

  return (
    <div className="megan-shell">
      {sidebarOpen && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside className={`megan-sidebar ${sidebarOpen ? 'is-open' : ''}`}>
        <div className="brand"><span className="brand-emblem"><Sparkles size={21}/></span><div><strong>Megan<span>.</span></strong><small>AI WORKSPACE</small></div><button className="icon-button mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={19}/></button></div>
        <button className="primary-button new-task" onClick={() => startNewChat()} disabled={loading}><Plus size={18}/>New conversation</button>
        <nav className="megan-nav" aria-label="Main navigation">
          <span className="section-label">WORKSPACE</span>
          {([['workspace','Chat',MessageSquare],['compare','Compare models',Columns2],['models','Model library',Cpu]] as const).map(([id,label,Icon]) => <button key={id} onClick={() => {setTab(id);setSidebarOpen(false)}} className={tab===id?'active':''} aria-current={tab===id?'page':undefined}><Icon size={17}/><span>{label}</span>{tab===id && <span className="nav-dot"/>}</button>)}
        </nav>
        <section className="history"><div className="section-label history-label">RECENT CONVERSATIONS<span>{allTasks.length}</span></div>
        {allTasks.length ? allTasks.map(c => <div className={`history-row ${currentId===c.id?'selected':''}`} key={c.id}><button onClick={() => openConversation(c.id)} disabled={loading}><MessageSquare size={15}/><span>{c.title}</span></button><button disabled={loading} className="history-delete" title="Delete conversation" aria-label={`Delete ${c.title}`} onClick={() => deleteConversation(c.id)}><Trash2 size={14}/></button></div>) : <p className="history-empty">Your conversations will appear here.</p>}
        </section>
        <div className="sidebar-footer">
          <div className="storage-status"><ShieldCheck size={17}/><div><strong>{serverStatus.db?'Private cloud history':'Session-only history'}</strong><span>{serverStatus.db?'Neon connected':'Stored in this browser tab'}</span></div></div>
          <button onClick={() => setShowKeys(true)} className="sidebar-settings"><KeyRound size={16}/>Connections <span className={`status-dot ${hasAnyKey?'connected':''}`}/></button>
        </div>
      </aside>
      <div className="megan-main">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={22}/></button><div className="breadcrumb"><span className="mobile-brand">Megan.</span><span>Workspace</span><span className="crumb-slash">/</span><strong>{tab==='workspace'?'Chat':tab==='compare'?'Compare':'Model library'}</strong></div></div>
          <div className="topbar-actions"><button className="secondary-button connect-button" onClick={() => setShowKeys(true)}><span className={`status-dot ${hasAnyKey?'connected':''}`}/><KeyRound size={15}/><span>{hasAnyKey?'Connections':'Connect API key'}</span></button><button className="icon-button" onClick={() => setDark(d=>!d)} aria-label={dark?'Use light theme':'Use dark theme'}>{dark?<Sun size={19}/>:<Moon size={19}/>}</button></div>
        </header>
        {notice && <div className="notice" role="status"><span>{notice}</span><button className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={16}/></button></div>}
        {tab === 'workspace' && <>
          <div className="chat-toolbar"><div className="model-dropdown"><span className="model-icon"><Cpu size={19}/></span><div><label htmlFor="active-model">MODEL</label><select id="active-model" disabled={loading} value={activeModelId} onChange={e=>setActiveModelId(e.target.value)}>{modelOptions}</select></div><ChevronDown className="select-chevron" size={15}/></div><button className={`secondary-button system-button ${showSystem?'pressed':''}`} aria-expanded={showSystem} onClick={()=>setShowSystem(v=>!v)}><SlidersHorizontal size={16}/><span>Instructions</span></button></div>
          {showSystem && <div className="instruction-panel"><label htmlFor="system-prompt">Custom instructions</label><textarea id="system-prompt" value={systemPrompt} onChange={e=>setSystemPrompt(e.target.value)} rows={2} placeholder="Tell the model how to respond…" disabled={loading}/></div>}
          <main className="chat-feed" ref={feedRef}>
            {!messages.length ? <div className="welcome">
              <div className="motion-hero">
                <div className="motion-copy">
                  <div className="hero-kicker"><span className="hero-kicker-icon"><Sparkles size={16}/></span>Megan / AI workspace</div>
                  <h1>Make space for<br className="desktop-break"/> better ideas<span>.</span></h1>
                  <p>One workspace to explore ideas, write, build and compare intelligent models. Start a conversation or choose a template.</p>
                  <div className="hero-actions"><button className="primary-button hero-start" onClick={() => inputRef.current?.focus()}>Start a conversation <ArrowRight size={17}/></button><button className="hero-link" onClick={() => setTab('models')}>Explore models <ArrowRight size={15}/></button></div>
                </div>
                <MeganCore dark={dark}/>
              </div>
              <div className="starter-label"><span>Start with a template</span><span>Six ways to get moving</span></div>
              <div className="starter-grid">{WORK_TEMPLATES.map((t,i)=>{const Icon=templateIcons[i];return <button key={t.id} className="starter-card" onClick={()=>startNewChat(t.system,t.prompt)}><span className="starter-icon"><Icon size={19}/></span><span className="starter-text"><strong>{t.title}</strong><small>{templateDetails[i]}</small></span><ArrowRight className="starter-arrow" size={16}/></button>})}</div>
            </div> : <div className="message-list">{messages.map(m=><article key={m.id} className={`message ${m.role} ${m.error?'message-error':''}`}><div className="message-avatar">{m.role==='user'?'You':<Sparkles size={17}/>}</div><div className="message-body"><div className="message-meta"><strong>{m.role==='user'?'You':m.modelName||'Megan'}</strong>{m.latency!==undefined&&<span>{m.latency}s</span>}</div><div className="message-content">{m.content}</div>{m.role==='assistant'&&!m.error&&<button className="copy-button" onClick={()=>copy(m.content,m.id)}>{copiedId===m.id?<Check size={14}/>:<Copy size={14}/>} {copiedId===m.id?'Copied':'Copy'}</button>}</div></article>)}{loading&&<div className="thinking" role="status"><RefreshCw size={17} className="spin"/> {selected.name} is thinking…</div>}</div>}
          </main>
          <div className="composer-wrap"><div className="composer"><textarea ref={inputRef} aria-label="Message Megan" value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();handleSend()}}} rows={2} placeholder="Ask Megan anything…" maxLength={30000}/><div className="composer-actions"><span><span className="tiny-dot"/> {providerLabel(selected)} <span className="composer-context">· {selected.context} context</span></span><button className="send-button" disabled={loading||!input.trim()} onClick={handleSend} aria-label="Send message"><ArrowUp size={22}/></button></div></div><p className="composer-note">AI can make mistakes. Verify important answers. Model access and quotas vary.</p></div>
        </>}
        {tab === 'compare' && <main className="section-view">
          <div className="view-intro"><div className="eyebrow"><span/> SIDE BY SIDE</div><h1>Two perspectives. One prompt.</h1><p>Compare the same request across two models and see the differences.</p></div>
          <div className="compare-grid">{[{label:'Model A',id:compareA,set:setCompareA,out:cmpOutA},{label:'Model B',id:compareB,set:setCompareB,out:cmpOutB}].map(pane=><section key={pane.label} className="compare-panel"><div className="compare-select"><label>{pane.label}</label><select aria-label={pane.label} value={pane.id} disabled={cmpLoading} onChange={e=>pane.set(e.target.value)}>{modelOptions}</select></div><div className="compare-output"><div className="model-meta"><span>{providerLabel(getModel(pane.id))}</span>{pane.out.latency!==undefined&&<span>{pane.out.latency}s</span>}</div><p className={pane.out.error?'error-text':''}>{pane.out.text||'The response will appear here.'}</p>{pane.out.text&&!pane.out.error&&!cmpLoading&&<button className="copy-button" onClick={()=>copy(pane.out.text,pane.label)}>{copiedId===pane.label?<Check size={14}/>:<Copy size={14}/>} Copy</button>}</div></section>)}</div>
          <div className="compare-composer"><textarea aria-label="Comparison prompt" placeholder="Enter a prompt to run on both models…" rows={3} value={cmpInput} onChange={e=>setCmpInput(e.target.value)} maxLength={30000}/><button className="primary-button" disabled={cmpLoading||!cmpInput.trim()} onClick={handleCompare}>{cmpLoading?<RefreshCw className="spin" size={17}/>:<Columns2 size={17}/>} {cmpLoading?'Running both…':'Run both'}</button></div>
        </main>}
        {tab === 'models' && <main className="section-view model-library">
          <div className="view-intro directory-header"><div><div className="eyebrow"><span/> EXPLORE THE STACK</div><h1>Find your next model.</h1><p>Browse curated models and refresh OpenRouter’s free catalog. Provider pricing and access can change.</p></div><button className="secondary-button" disabled={syncing} onClick={syncModels}><RefreshCw size={16} className={syncing?'spin':''}/> {syncing?'Refreshing…':'Refresh catalog'}</button></div>
          <div className="directory-controls"><div className="filter-tabs">{(['all','google','openrouter','vision','coding'] as const).map(f=><button key={f} onClick={()=>setFilter(f)} aria-pressed={filter===f} className={filter===f?'chosen':''}>{f==='all'?'All models':f==='vision'?'Vision models':f==='coding'?'Coding':f==='google'?'Google':'OpenRouter'}</button>)}</div><label className="search-control"><Search size={16}/><input aria-label="Search models" placeholder="Search model name…" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
          <div className="results-label">{filteredModels.length} models <span>· Text chat supported by this workspace</span></div>
          <div className="model-grid">{filteredModels.map(m=><article className="model-card" key={m.id}><div className="model-card-top"><span className="model-icon"><Cpu size={20}/></span><span className="provider-tag">{providerLabel(m)}</span></div><h2>{m.name}</h2><span className="model-id">{m.id}</span><p>{m.desc}</p><div className="model-tags"><span>{m.context} context</span>{m.coding&&<span>Coding</span>}{m.vision&&<span>Vision-capable</span>}</div><button disabled={loading} className="secondary-button" onClick={()=>{setActiveModelId(m.id);setTab('workspace')}}>Use model <ArrowRight size={15}/></button></article>)}</div>{!filteredModels.length&&<p className="history-empty">No matching models. Try another search.</p>}
        </main>}
      </div>
      {showKeys&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowKeys(false)}}><section className="key-modal" role="dialog" aria-modal="true" aria-labelledby="connections-title"><div className="modal-heading"><span className="model-icon"><KeyRound size={22}/></span><button className="icon-button" aria-label="Close connections" onClick={()=>setShowKeys(false)}><X size={20}/></button></div><h2 id="connections-title">Connect your models</h2><p>Use your own provider API keys. Keys entered here stay in memory for this page session and are sent only to the selected provider through Megan’s backend.</p><label htmlFor="or-key">OpenRouter {serverStatus.or&&<small>Private server key available</small>}</label><input id="or-key" autoComplete="off" type="password" placeholder="sk-or-v1-…" value={draftOrKey} onChange={e=>setDraftOrKey(e.target.value)}/><label htmlFor="google-key">Google AI Studio {serverStatus.google&&<small>Private server key available</small>}</label><input id="google-key" autoComplete="off" type="password" placeholder="AIza…" value={draftGoogleKey} onChange={e=>setDraftGoogleKey(e.target.value)}/><div className="modal-help"><ShieldCheck size={18}/><span>Check each provider’s current free quotas and billing settings before sending prompts. Never share API keys in chat.</span></div><div className="modal-buttons"><button className="secondary-button" onClick={()=>setShowKeys(false)}>Close</button><button className="primary-button" onClick={saveKeys}>Apply connections <ArrowRight size={15}/></button></div></section></div>}
    </div>
  );
}
