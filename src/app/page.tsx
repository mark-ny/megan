'use client';

import { useEffect, useState, useRef } from 'react';
import {
  Plus, Send, Sparkles, Cpu, Columns2, MessageSquare, KeyRound,
  Copy, Check, Trash2, RefreshCw, Database, Sun, Moon, X
} from 'lucide-react';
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
  const [activeModelId, setActiveModelId] = useState('gemini-helium');
  const [compareA, setCompareA] = useState('gemini-helium');
  const [compareB, setCompareB] = useState('z-ai/glm-5.3:free');

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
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
  const [serverStatus, setServerStatus] = useState<{ db: boolean; or: boolean; google: boolean }>({
    db: false,
    or: false,
    google: false,
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    try {
      const savedOr = localStorage.getItem('freestack_or_key') || '';
      const savedG = localStorage.getItem('freestack_g_key') || '';
      setOrKey(savedOr);
      setGoogleKey(savedG);
    } catch { /* ignore */ }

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
    if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [messages, loading]);

  const getModel = (id: string) => models.find((m) => m.id === id) || models[0];

  function copy(text: string, id: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  function startNewChat(tplSystem = '', tplPrompt = '') {
    setCurrentId(null);
    setMessages([]);
    setSystemPrompt(tplSystem);
    if (tplSystem) setShowSystem(true);
    setInput(tplPrompt);
    setTab('workspace');
  }

  async function openConversation(id: string) {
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
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (currentId === id) startNewChat();
    try {
      await fetch(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch { /* ignore */ }
  }

  async function handleSend() {
    const prompt = input.trim();
    if (!prompt || loading) return;

    const model = getModel(activeModelId);
    const convId = currentId || `c_${Date.now()}`;
    if (!currentId) setCurrentId(convId);

    const userMsg: Message = { id: `u_${Date.now()}`, role: 'user', content: prompt };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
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
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content: data.reply,
            provider: model.provider,
            modelId: model.id,
            modelName: model.name,
            latency: data.latency,
          },
        ]);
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
      if (Array.isArray(data?.models)) setModels(data.models);
    } finally {
      setSyncing(false);
    }
  }

  function saveKeys() {
    try {
      localStorage.setItem('freestack_or_key', orKey.trim());
      localStorage.setItem('freestack_g_key', googleKey.trim());
    } catch { /* ignore */ }
    setShowKeys(false);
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

  const hasAnyKey = Boolean(orKey || googleKey || serverStatus.or || serverStatus.google);

  return (
    <div className="h-screen flex flex-col overflow-hidden">
      {/* Header */}
      <header className="h-14 shrink-0 border-b border-slate-200 dark:border-surface-border bg-white/90 dark:bg-surface-panel/90 backdrop-blur px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-sm sm:text-base">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 via-violet-500 to-emerald-500 flex items-center justify-center text-white">
            <Sparkles className="w-4 h-4" />
          </div>
          <span>FreeStack AI</span>
          <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-surface-card text-slate-500">
            <Database className="w-3 h-3" />
            {serverStatus.db ? 'Neon Connected' : 'Local Session'}
          </span>
        </div>

        <nav className="flex items-center bg-slate-100 dark:bg-surface-dark p-1 rounded-xl border border-slate-200/70 dark:border-surface-border">
          {([
            ['workspace', 'Workspace', MessageSquare],
            ['compare', 'Compare', Columns2],
            ['models', 'Models', Cpu],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                tab === id
                  ? 'bg-white dark:bg-surface-card text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowKeys(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-surface-border bg-white dark:bg-surface-card hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          >
            <span className={`w-2 h-2 rounded-full ${hasAnyKey ? 'bg-emerald-500' : 'bg-amber-400'}`} />
            <KeyRound className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Keys</span>
          </button>
          <button
            onClick={() => setDark((d) => !d)}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            title="Toggle theme"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* WORKSPACE */}
      {tab === 'workspace' && (
        <div className="flex-1 flex min-h-0">
          <aside className="hidden lg:flex w-64 shrink-0 border-r border-slate-200 dark:border-surface-border bg-white dark:bg-surface-panel flex-col">
            <div className="p-3 border-b border-slate-200 dark:border-surface-border">
              <button
                onClick={() => startNewChat()}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition"
              >
                <Plus className="w-4 h-4" /> New Task
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-5">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-2 mb-2">Templates</div>
                <div className="space-y-1">
                  {WORK_TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => startNewChat(t.system, t.prompt)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      {t.title}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-2 mb-2">Saved Tasks (Neon)</div>
                {conversations.length === 0 ? (
                  <p className="text-[11px] text-slate-400 px-2">No saved tasks yet.</p>
                ) : (
                  <div className="space-y-1">
                    {conversations.map((c) => (
                      <div key={c.id} className="group flex items-center gap-1 rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                        <button onClick={() => openConversation(c.id)} className="flex-1 text-left text-xs truncate">
                          {c.title}
                        </button>
                        <button onClick={() => deleteConversation(c.id)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-500">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>

          <main className="flex-1 flex flex-col min-w-0 min-h-0">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-surface-border flex items-center justify-between gap-2 bg-white/60 dark:bg-surface-panel/60">
              <select
                value={activeModelId}
                onChange={(e) => setActiveModelId(e.target.value)}
                className="bg-slate-100 dark:bg-surface-card border border-slate-200 dark:border-surface-border rounded-xl px-3 py-1.5 text-xs sm:text-sm font-medium max-w-md w-full"
              >
                <optgroup label="Google AI Studio (Free Tier)">
                  {models.filter((m) => m.provider === 'google').map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.context})</option>
                  ))}
                </optgroup>
                <optgroup label="OpenRouter (Free)">
                  {models.filter((m) => m.provider === 'openrouter').map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.context})</option>
                  ))}
                </optgroup>
              </select>
              <button
                onClick={() => setShowSystem((s) => !s)}
                className="px-3 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-surface-border hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                System Prompt
              </button>
            </div>

            {showSystem && (
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-surface-border bg-slate-100/70 dark:bg-surface-card/70">
                <textarea
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  rows={2}
                  placeholder="Optional system instruction..."
                  className="w-full rounded-xl border border-slate-200 dark:border-surface-border bg-white dark:bg-surface-dark px-3 py-2 text-xs"
                />
              </div>
            )}

            <div ref={feedRef} className="flex-1 overflow-y-auto px-4 py-6">
              <div className="max-w-3xl mx-auto space-y-4">
                {messages.length === 0 ? (
                  <div className="text-center py-14 space-y-4">
                    <h1 className="text-2xl sm:text-3xl font-bold">Your free AI work studio</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Powered by OpenRouter & Google AI Studio free models, Vercel frontend, and Neon Postgres persistence.
                    </p>
                    {!hasAnyKey && (
                      <button onClick={() => setShowKeys(true)} className="px-4 py-2 rounded-xl bg-amber-500/15 text-amber-500 text-xs font-semibold border border-amber-500/30">
                        Configure API Keys to start
                      </button>
                    )}
                  </div>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                          m.role === 'user'
                            ? 'bg-indigo-600 text-white'
                            : m.error
                            ? 'bg-rose-500/10 border border-rose-500/30 text-rose-500'
                            : 'bg-white dark:bg-surface-panel border border-slate-200 dark:border-surface-border'
                        }`}
                      >
                        {m.role === 'assistant' && m.modelName && (
                          <div className="text-[10px] font-semibold text-slate-400 mb-1 flex items-center gap-2">
                            <span>{m.modelName}</span>
                            {m.latency !== undefined && <span className="font-mono">{m.latency}s</span>}
                          </div>
                        )}
                        {m.content}
                        {m.role === 'assistant' && !m.error && (
                          <div className="mt-2 flex justify-end">
                            <button onClick={() => copy(m.content, m.id)} className="text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1">
                              {copiedId === m.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                              Copy
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
                {loading && (
                  <div className="text-xs text-slate-400 flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Waiting for {getModel(activeModelId).name}...
                  </div>
                )}
              </div>
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-surface-border bg-white/80 dark:bg-surface-panel/80">
              <div className="max-w-3xl mx-auto flex gap-2">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  rows={2}
                  placeholder="Ask anything or describe work to do..."
                  className="flex-1 rounded-2xl border border-slate-300 dark:border-surface-border bg-white dark:bg-surface-card px-4 py-2.5 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  onClick={handleSend}
                  disabled={loading || !input.trim()}
                  className="px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white flex items-center justify-center"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </main>
        </div>
      )}

      {/* COMPARE */}
      {tab === 'compare' && (
        <main className="flex-1 flex flex-col min-h-0 p-4 max-w-6xl w-full mx-auto gap-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <select value={compareA} onChange={(e) => setCompareA(e.target.value)} className="rounded-xl border border-slate-200 dark:border-surface-border bg-white dark:bg-surface-card px-3 py-2 text-xs font-medium">
              {models.map((m) => <option key={m.id} value={m.id}>A: {m.name} ({m.provider})</option>)}
            </select>
            <select value={compareB} onChange={(e) => setCompareB(e.target.value)} className="rounded-xl border border-slate-200 dark:border-surface-border bg-white dark:bg-surface-card px-3 py-2 text-xs font-medium">
              {models.map((m) => <option key={m.id} value={m.id}>B: {m.name} ({m.provider})</option>)}
            </select>
          </div>
          <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 min-h-0 overflow-y-auto">
            {[{ label: 'Model A', out: cmpOutA, id: compareA }, { label: 'Model B', out: cmpOutB, id: compareB }].map((pane) => (
              <div key={pane.label} className="rounded-2xl border border-slate-200 dark:border-surface-border bg-white dark:bg-surface-panel p-4 overflow-y-auto flex flex-col">
                <div className="flex justify-between text-xs font-semibold mb-2 text-slate-400">
                  <span>{pane.label}: {getModel(pane.id).name}</span>
                  {pane.out.latency !== undefined && <span className="font-mono">{pane.out.latency}s</span>}
                </div>
                <div className={`text-sm whitespace-pre-wrap leading-relaxed ${pane.out.error ? 'text-rose-500' : ''}`}>
                  {pane.out.text || 'Run a prompt below to compare outputs.'}
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              value={cmpInput}
              onChange={(e) => setCmpInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCompare(); }}
              placeholder="Enter one prompt to run on both models..."
              className="flex-1 rounded-xl border border-slate-300 dark:border-surface-border bg-white dark:bg-surface-card px-4 py-2.5 text-sm"
            />
            <button onClick={handleCompare} disabled={cmpLoading} className="px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 text-white text-xs font-semibold">
              {cmpLoading ? 'Running...' : 'Run Both'}
            </button>
          </div>
        </main>
      )}

      {/* MODELS */}
      {tab === 'models' && (
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold">Free Model Directory</h1>
              <p className="text-xs text-slate-400">OpenRouter & Google AI Studio free models (synced via /api/models).</p>
            </div>
            <button onClick={syncModels} disabled={syncing} className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5">
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync Live Models
            </button>
          </div>
          <div className="flex flex-wrap gap-2 justify-between items-center">
            <div className="flex gap-1.5 flex-wrap">
              {(['all', 'google', 'openrouter', 'vision', 'coding'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1 rounded-full text-xs border capitalize ${
                    filter === f ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-200 dark:border-surface-border'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search models..."
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-surface-border bg-white dark:bg-surface-card text-xs w-full sm:w-60"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredModels.map((m) => (
              <div key={m.id} className="rounded-2xl border border-slate-200 dark:border-surface-border bg-white dark:bg-surface-panel p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm">{m.name}</div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${m.provider === 'google' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-indigo-500/15 text-indigo-400'}`}>
                      {m.provider === 'google' ? 'Google' : 'OpenRouter'}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">{m.id}</div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">{m.desc}</p>
                </div>
                <button
                  onClick={() => { setActiveModelId(m.id); setTab('workspace'); }}
                  className="w-full py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                >
                  Use in Workspace
                </button>
              </div>
            ))}
          </div>
        </main>
      )}

      {/* KEYS MODAL */}
      {showKeys && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-surface-border bg-white dark:bg-surface-panel p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="font-semibold text-sm">API Key Overrides</h2>
              <button onClick={() => setShowKeys(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <p className="text-xs text-slate-400">
              Leave blank if you set <code>OPENROUTER_API_KEY</code> and <code>GOOGLE_AI_STUDIO_API_KEY</code> in Vercel Environment Variables.
            </p>
            <div className="space-y-2">
              <label className="text-xs font-medium block">OpenRouter API Key {serverStatus.or && <span className="text-emerald-500">(server key active)</span>}</label>
              <input value={orKey} onChange={(e) => setOrKey(e.target.value)} type="password" placeholder="sk-or-v1-..." className="w-full rounded-xl border border-slate-300 dark:border-surface-border bg-slate-50 dark:bg-surface-dark px-3 py-2 text-xs font-mono" />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium block">Google AI Studio API Key {serverStatus.google && <span className="text-emerald-500">(server key active)</span>}</label>
              <input value={googleKey} onChange={(e) => setGoogleKey(e.target.value)} type="password" placeholder="AIza..." className="w-full rounded-xl border border-slate-300 dark:border-surface-border bg-slate-50 dark:bg-surface-dark px-3 py-2 text-xs font-mono" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setShowKeys(false)} className="px-3 py-1.5 rounded-xl text-xs border border-slate-200 dark:border-surface-border">Cancel</button>
              <button onClick={saveKeys} className="px-4 py-1.5 rounded-xl text-xs bg-indigo-600 text-white font-semibold">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
