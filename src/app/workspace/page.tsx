'use client';

import { useEffect, useState, useRef, memo, useMemo, useCallback } from 'react';
import dynamic from 'next/dynamic';
import {
  Plus, ArrowUp, Sparkles, Cpu, Columns2, MessageSquare, KeyRound,
  Copy, Check, Trash2, RefreshCw, Database, X, Menu,
  Code2, Bug, PenLine, Mail, ListChecks, Route, ArrowRight, SlidersHorizontal, Search, ShieldCheck, ChevronDown, Square, BookOpen, Workflow, PanelsTopLeft, Paperclip, Globe, BrainCircuit, Image as ImageIcon, Film, ArrowUpRight, PanelLeftClose, PanelLeftOpen, History, Plug, AudioLines, Link2, ArrowLeft
} from 'lucide-react';
import BrandIcon from '@/components/BrandIcon';
import WorkspaceVisual from '@/components/WorkspaceVisual';
import { FREE_ROUTER, isFreeModel,readChatEvents, type ChatContext,type ModelExit } from '@/lib/intelligence/protocol';
import {classifyTask} from '@/lib/intelligence/smart-router';
import {contextForTask} from '@/lib/intelligence/task-context';
import {parseRounds,parseAnswers,parseQuestions,type ClarificationRound,type ClarificationQuestion} from '@/lib/intelligence/clarification';
import ClarificationCard from '@/components/ClarificationCard';
import {WebSourceList} from '@/components/WebSearchPanel';
import {parseWebEvidence,validSearchKey} from '@/lib/web-search/sources';
import {publicQuery,wantsAutoSearch,type SearchPreference} from '@/lib/web-search/auto-query';
import {rollingChatHistory,continuationDelta} from '@/lib/intelligence/continuation';
import { DEFAULT_MODELS, WORK_TEMPLATES, type AIModel } from '@/lib/models';
import {validProviderKey,providerKeyFormatError,MAX_PROVIDER_KEY_LENGTH} from '@/lib/accounts/key-format';
import {slashQuery,MAX_SKILL_CHARS,type Skill,type SkillSummary} from '@/lib/skills/format';
import '@/components/SkillsPanel.css';
import '@/components/ChatArtifactLayout.css';
import {useChatArtifact} from '@/components/useChatArtifact';
import {useFocusBoundary,useMobileDrawer} from '@/components/useFocusBoundary';
import {useSidebarRail} from '@/components/useSidebarRail';
import '@/components/SidebarRail.css';
import {useAccountHistory} from '@/components/useAccountHistory';
import type {ArtifactVersion,RecoveryCheckpoint} from '@/lib/conversations/format';
import ConversationActions from '@/components/ConversationActions';
import type {HistoryDetail} from '@/lib/accounts/history-client';
import {HistoryRequestError} from '@/lib/accounts/history-client';
import {sanitizeGuestHistory,GUEST_HISTORY_KEY,GUEST_CONTEXT_UNAVAILABLE} from '@/lib/accounts/guest-history';
import {useWorkspaceNavigation} from '@/components/useWorkspaceNavigation';
import WorkspaceTools from '@/components/WorkspaceTools';
import {WorkspaceToolShellContext,type WorkspaceToolShellValue} from '@/components/WorkspaceToolShell';
import {workspaceHref,type WorkspaceView} from '@/lib/workspace-navigation';
import ComposerPopover from '@/components/ComposerPopover';
import {useComposerLayout} from '@/components/useComposerLayout';
import '@/components/CompactComposer.css';
import '@/components/WorkspaceViewport.css';
import {WorkspacePane} from '@/components/WorkspacePane';
import {appendToolActivity,parseToolActivity,type ToolActivity,type ToolProposal} from '@/lib/intelligence/tool-activity';
import ToolActivityFeed from '@/components/ToolActivityFeed';
import {captureReviewOrigin,matchesReviewOrigin,reviewedContinuationPrompt,isReviewedContinuation,type ReviewOrigin} from '@/lib/intelligence/reviewed-tools-ui';

const PanelLoading=()=> <div className="panel-loading" role="status">Loading workspace…</div>;
const ChatMarkdown=memo(dynamic(()=>import('@/components/ChatMarkdown'),{ssr:false,loading:()=> <span className="panel-loading">Formatting response…</span>}));
const KnowledgePanel=dynamic(()=>import('@/components/KnowledgePanel'),{ssr:false,loading:PanelLoading});
const ExecutionPanel=dynamic(()=>import('@/components/ExecutionPanel'),{ssr:false,loading:PanelLoading});
const AgentsPanel=dynamic(()=>import('@/components/AgentsPanel'),{ssr:false,loading:PanelLoading});
const MacroSkillMatches=dynamic(()=>import('@/components/MacroSkillsPanel').then(m=>m.MacroSkillMatches),{ssr:false});
const ChatArtifactPanel=dynamic(()=>import('@/components/ChatArtifactPanel'),{ssr:false,loading:PanelLoading});
const ProjectsPanel=dynamic(()=>import('@/components/ProjectsPanel'),{ssr:false,loading:PanelLoading});
const VoiceControls=dynamic(()=>import('@/components/VoiceControls'),{ssr:false});
const ConnectorChatTools=dynamic(()=>import('@/components/ConnectorChatTools'),{ssr:false});
const SkillsPanel=dynamic(()=>import('@/components/SkillsPanel'),{ssr:false,loading:PanelLoading});
const PluginsPanel=dynamic(()=>import('@/components/PluginsPanel'),{ssr:false,loading:PanelLoading});
const SaveToDrive=dynamic(()=>import('@/components/SaveToDrive'),{ssr:false});
const AccountDialog=dynamic(()=>import('@/components/AccountDialog'),{ssr:false,loading:()=> <div className="modal-backdrop"><div className="key-modal panel-loading" role="status">Loading account…</div></div>});

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  provider?: string;
  modelId?: string;
  modelName?: string;
  latency?: number;
  error?: boolean;
  interruption?: string;
  truncated?: boolean;
  context?: ChatContext[];
  clarification?:ClarificationRound[];
  guestRecoveryUnavailable?:boolean;
  checkpoint?:RecoveryCheckpoint;taskSystem?:string;artifactVersions?:ArtifactVersion[];toolActivity?:ToolActivity[];
}

interface ConversationSummary {
  id: string;
  title: string;
  modelId: string;
  messageCount?: number;
  revision?:number;projectId?:string;parentConversationId?:string;
}

// Historical answers keep their React tree (and Markdown AST) while the active answer streams.
const MessageRow=memo(function MessageRow({m,copied,copy,canRecover,onRecover,hasArtifact,showArtifact,onClarify,onDismiss,active,busy,webSources,accountId,onProposal}:{m:Message;onProposal?:(p:ToolProposal,assistantId:string)=>void;accountId?:string|null;webSources?:string;copied:boolean;copy:(text:string,id:string)=>void;canRecover:boolean;hasArtifact?:boolean;showArtifact?:(id:string)=>void;onRecover?:(mode:'continue'|'retry')=>void;onClarify?:(answers:string[],roundIndex:number)=>void;onDismiss?:()=>void;active:boolean;busy:boolean}){
  return <article className={`message ${m.role} ${m.error?'message-error':''}`}><div className="message-avatar">{m.role==='user'?'You':<Sparkles size={17}/>}</div><div className="message-body"><div className="message-meta"><strong>{m.role==='user'?'You':m.modelName||'Megan'}</strong>{m.latency!==undefined&&<span>{m.latency}s</span>}</div>{m.role==='assistant'&&m.toolActivity?.length?<ToolActivityFeed events={m.toolActivity} busy={busy&&active} canApprove={Boolean(accountId&&onProposal&&!busy)} onProposal={p=>onProposal?.(p,m.id)}/>:null}<div className="message-content">{m.role==='assistant'&&!m.error?<ChatMarkdown content={m.content}/>:m.content}</div>{m.role==='assistant'&&webSources&&m.content&&<details className="attachment-history web-answer-sources"><summary>Web sources · View links</summary><WebSourceList text={webSources} compact/></details>}{m.role==='user'&&Boolean(m.context?.length)&&<details className="attachment-history"><summary>Task attachments · {m.context!.length}</summary>{m.context!.map(c=><details key={c.title}><summary>{c.title}</summary>{c.kind==='web'?<WebSourceList text={c.text}/>:<pre>{c.text}</pre>}</details>)}</details>}{m.clarification?.map((round,i)=><ClarificationCard key={m.id+'-'+i+'-'+(round.answers?.join('|')??'pending')+'-'+Boolean(round.dismissed)} round={round} active={active&&i===m.clarification!.length-1} busy={busy} onSubmit={onClarify?(answers=>onClarify(answers,i)):undefined} onDiscard={onDismiss}/>)}{m.role==='assistant'&&!m.error&&m.content&&<button className="copy-button" onClick={()=>copy(m.content,m.id)}>{copied?<Check size={14}/>:<Copy size={14}/>} {copied?'Copied':m.interruption||m.truncated?'Copy partial answer':'Copy'}</button>}{m.role==='assistant'&&!m.error&&m.content&&(!active||!busy)&&<SaveToDrive filename={'Megan-answer-'+m.id.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,64)+'.md'} mimeType="text/markdown" content={m.content} accountId={accountId}/>}{hasArtifact&&<button type="button" className="workspace-artifact-button" onClick={()=>showArtifact?.(m.id)}><PanelsTopLeft size={15}/> Open artifact preview</button>}{m.role==='assistant'&&m.guestRecoveryUnavailable&&active&&<div className="response-recovery" role="status"><strong>Original private context unavailable</strong><p>{GUEST_CONTEXT_UNAVAILABLE}</p></div>}{m.role==='assistant'&&(m.interruption||m.truncated)&&<div className="response-recovery" role="status"><strong>{m.truncated?'Output limit reached':m.error?'Response failed':'Incomplete response'}</strong>{(!m.error||m.truncated)&&<p>{m.truncated?'The model reached its output limit. Your existing answer is preserved.':m.interruption}</p>}{canRecover&&<div className="response-recovery-actions">{!m.error&&m.content&&<button className="primary-button" onClick={()=>onRecover?.('continue')}>Continue <ArrowRight size={15}/></button>}<button className="secondary-button" onClick={()=>onRecover?.('retry')}><RefreshCw size={15}/> Retry answer</button></div>}</div>}</div></article>;
});

export default function HomePage() {
  const [tab,setTab]=useWorkspaceNavigation();
  const [stagedContext, setStagedContext] = useState<ChatContext[]>([]);
  const [webPreference,setWebPreference]=useState<SearchPreference>('auto');
  const [webQuery,setWebQuery]=useState('');
  const [webQueryOpen,setWebQueryOpen]=useState(false);
  const [webSearching,setWebSearching]=useState(false);
  const [webKey,setWebKey]=useState('');
  const [webConfirmed,setWebConfirmed]=useState(false);
  const [executionVisited, setExecutionVisited] = useState(false);
  const [agentsVisited, setAgentsVisited] = useState(false);
  const [models, setModels] = useState<AIModel[]>(DEFAULT_MODELS);
  const [activeModelId, setActiveModelId] = useState('openrouter/free');
  const [compareA, setCompareA] = useState('openrouter/free');
  const [compareB, setCompareB] = useState('z-ai/glm-5.3:free');

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [localTasks, setLocalTasks] = useState<Record<string, { summary: ConversationSummary; messages: Message[]; system: string }>>({});
  const [loaded, setLoaded] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [studioOpen,setStudioOpen]=useState(false);
  const [accountDetailsOpen,setAccountDetailsOpen]=useState(false);
  const studioToggle=useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState('');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [activeProjectId,setActiveProjectId]=useState<string|undefined>(undefined);
  const [messages, setMessages] = useState<Message[]>([]);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [showSystem, setShowSystem] = useState(false);

  const [input, setInput] = useState('');
  const [slashDismissed,setSlashDismissed]=useState(false);
  const [slashIndex,setSlashIndex]=useState(0);
  const [skillList,setSkillList]=useState<SkillSummary[]>([]);
  const [skillListStatus,setSkillListStatus]=useState<'idle'|'loading'|'ready'|'error'>('idle');
  const [skillSelecting,setSkillSelecting]=useState(false);
  const [skillVersion,setSkillVersion]=useState(0);
  const slash=slashQuery(input);
  const slashOpen=!slashDismissed&&slash!==null;
  const slashMatches=useMemo(()=>skillList.filter(s=>(s.slug+' '+s.name).toLowerCase().includes(slash?.query||'')).slice(0,8),[skillList,slash?.query]);
  const [loading, setLoading] = useState(false);
  const chatArtifact=useChatArtifact(messages,loading,tab==='workspace',currentId);
  const [generationPart,setGenerationPart]=useState(1);
  const [allowGoogle, setAllowGoogle] = useState(false);
  const [catalogSource, setCatalogSource] = useState<'curated-unverified' | 'live-openrouter'>('curated-unverified');
  const [workspaceMode, setWorkspaceMode] = useState<'unknown' | 'byok' | 'owner'>('unknown');
  const [account,setAccount]=useState<{configured:boolean;user:{id:string;email:string}|null;keys:{openrouter:boolean;google:boolean;tavily?:boolean;cloudflare?:boolean};vaultAvailable?:boolean}|null>(null);
  const [showAccount,setShowAccount]=useState(false);
  const accountHistoryId=workspaceMode==='byok'?account?.user?.id:undefined;
  const {client:historyClient,state:historyState}=useAccountHistory(accountHistoryId);
  const navigationRequest=useRef(0);
  const confirmedScope=useRef<string|null|undefined>(undefined);
  const guestHistoryHydrated=useRef(false);
  useEffect(()=>{if(account?.configured&&!account.user&&new URLSearchParams(location.search).get('signin')==='1')openAccount()},[account]);
  const [syncKeys,setSyncKeys]=useState(false);
  const [keySaving,setKeySaving]=useState(false);
  const [keyError,setKeyError]=useState('');
  const chatAbort = useRef<AbortController | null>(null);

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
  const mobile=useMobileDrawer();
  const desktopSidebar=useSidebarRail();
  const modalHost=useRef<HTMLDivElement>(null),drawer=useRef<HTMLElement>(null),menuTrigger=useRef<HTMLButtonElement>(null),connectionTrigger=useRef<HTMLButtonElement>(null);
  const previousModalTrigger=useRef<HTMLElement|null>(null);
  const modalOpen=showKeys||showAccount;
  function openKeys(){if(!modalOpen)previousModalTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setShowKeys(true);}
  function openAccount(){if(!modalOpen)previousModalTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setShowAccount(true);}
  function openNavigation(){setSidebarOpen(true);}
  function expandSidebarSection(selector:string){
    desktopSidebar.choose(false);
    requestAnimationFrame(()=>{
      const target=drawer.current?.querySelector<HTMLElement>(selector);
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
      target?.focus({preventScroll:true});
    });
  }
  useFocusBoundary({root:modalHost,active:modalOpen,close:()=>{setShowKeys(false);setShowAccount(false)},restore:()=>previousModalTrigger.current??connectionTrigger.current,initial:'input:not([disabled])',dialogWithin:true});
  useFocusBoundary({root:drawer,active:mobile&&sidebarOpen&&!modalOpen,close:()=>setSidebarOpen(false),restore:()=>menuTrigger.current,initial:'button.mobile-close'});
  const [draftOrKey, setDraftOrKey] = useState('');
  const [draftGoogleKey, setDraftGoogleKey] = useState('');
  const [draftWebKey,setDraftWebKey]=useState('');
  const [draftWebConfirmed,setDraftWebConfirmed]=useState(false);
  const [draftCfId,setDraftCfId]=useState('');
  const [draftCfToken,setDraftCfToken]=useState('');
  useEffect(()=>{if(account&&new URLSearchParams(location.search).get('connections')==='1'){openKeys();const url=new URL(location.href);url.searchParams.delete('connections');history.replaceState(null,'',url.toString());}},[account]);
  const [serverStatus, setServerStatus] = useState<{ db: boolean; or: boolean; google: boolean }>({
    db: false,
    or: false,
    google: false,
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const skillAccountId=account?.user?.id;
  const currentSkillScope=useRef<string|undefined>(skillAccountId);
  currentSkillScope.current=skillAccountId;
  const skillSelectionRequest=useRef<AbortController|null>(null);
  function cancelSkillSelection(){
    skillSelectionRequest.current?.abort();skillSelectionRequest.current=null;setSkillSelecting(false);
  }
  useEffect(()=>{
    cancelSkillSelection();setSkillList([]);setSkillListStatus('idle');
    return()=>{skillSelectionRequest.current?.abort();skillSelectionRequest.current=null;};
  },[skillAccountId]);
  useEffect(()=>{
   if(!slashOpen||tab!=='workspace'||!skillAccountId)return;
   const c=new AbortController();setSkillListStatus('loading');setSkillList([]);
   fetch('/api/skills?accountId='+encodeURIComponent(skillAccountId),{cache:'no-store',signal:c.signal}).then(async r=>{if(!r.ok)throw Error('Unavailable');return r.json()}).then(d=>{if(!c.signal.aborted){setSkillList(Array.isArray(d.skills)?d.skills:[]);setSkillListStatus('ready')}}).catch(()=>{if(!c.signal.aborted)setSkillListStatus('error')});
   return()=>c.abort();
  },[slashOpen,skillAccountId,tab,skillVersion]);
  useEffect(()=>{setSlashIndex(0)},[slash?.query,slashMatches.length]);
  const storedOr=Boolean(account?.user&&account.keys.openrouter);
  const storedGoogle=Boolean(account?.user&&account.keys.google);
  const storedWeb=Boolean(account?.user&&account.keys.tavily);
  const storedCf=Boolean(account?.user&&account.keys.cloudflare);
  const webReady=Boolean((webKey&&webConfirmed)||(!webKey&&storedWeb));
  const webWanted=webPreference==='on'||(webPreference==='auto'&&wantsAutoSearch(input));
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const toolsTrigger=useRef<HTMLButtonElement>(null),voiceTrigger=useRef<HTMLButtonElement>(null);
  const [composerPanel,setComposerPanel]=useState<'tools'|'voice'|null>(null);
  const [toolPane,setToolPane]=useState<'menu'|'plugins'|'connectors'>('menu');
  const [approvalProposal,setApprovalProposal]=useState<ToolProposal|undefined>();
  const [reviewOrigin,setReviewOrigin]=useState<ReviewOrigin|null>(null);
  const [autoToolsEnabled,setAutoToolsEnabled]=useState(true);
  const reviewScope=useRef({accountId:skillAccountId,conversationId:currentId,navigation:navigationRequest.current,messages});
  reviewScope.current={accountId:skillAccountId,conversationId:currentId,navigation:navigationRequest.current,messages};
  useEffect(()=>{setAutoToolsEnabled(true)},[skillAccountId]);
  const [proposalVersion,setProposalVersion]=useState(0);
  const closeComposerPanel=()=>{setComposerPanel(null);setToolPane('menu');setApprovalProposal(undefined);setReviewOrigin(null)};
  const openProposal=useCallback((p:ToolProposal,assistantId:string)=>{if(!skillAccountId||loading||skillSelecting||webSearching)return;setApprovalProposal(p);setReviewOrigin(captureReviewOrigin({...reviewScope.current,navigation:navigationRequest.current},assistantId));setProposalVersion(v=>v+1);setToolPane(p.kind==='mcp'?'plugins':'connectors');setComposerPanel('tools');setSlashDismissed(true);},[skillAccountId,loading,skillSelecting,webSearching]);
  useComposerLayout(inputRef,input,tab==='workspace');
  useEffect(()=>{closeComposerPanel();},[tab,modalOpen,sidebarOpen,account?.user?.id,currentId]);
  useEffect(()=>{if(slashOpen)closeComposerPanel();},[slashOpen]);
  useEffect(()=>{if(chatArtifact.open)closeComposerPanel();},[chatArtifact.open?.id]);
  useEffect(()=>{if(composerPanel==='tools'&&toolPane!=='menu'){const f=requestAnimationFrame(()=>document.querySelector<HTMLElement>('#composer-tools-popover [data-tools-back]')?.focus({preventScroll:true}));return()=>cancelAnimationFrame(f);}},[composerPanel,toolPane]);
  const feedRef = useRef<HTMLDivElement>(null);
  const followLatest=useRef(true);

  useEffect(() => {
    setLoaded(true);

    fetch('/api/account',{cache:'no-store'}).then(r=>r.json()).then(setAccount).catch(()=>setAccount({configured:false,user:null,keys:{openrouter:false,google:false}}));
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => {
        if (d?.workspaceMode === 'byok') {
          setWorkspaceMode('byok');
        } else if (d?.workspaceMode === 'owner') {
          setWorkspaceMode('owner');
          fetch('/api/conversations').then(r=>r.json()).then(d=>{if(Array.isArray(d?.conversations))setConversations(d.conversations)}).catch(()=>{});
        }
        setServerStatus({
          db: Boolean(d?.database?.connected),
          or: Boolean(d?.serverKeys?.openrouter),
          google: Boolean(d?.serverKeys?.google),
        });
      })
      .catch(() => {});

  }, []);

  useEffect(()=>{
    let active=true,sequence=0;
    const check=()=>{const seq=++sequence;void fetch('/api/account',{cache:'no-store'}).then(async r=>{if(!r.ok)return;const d=await r.json();if(active&&seq===sequence&&typeof d?.configured==='boolean')setAccount(d)}).catch(()=>{})};
    const visibility=()=>{if(document.visibilityState==='visible')check()};
    window.addEventListener('focus',check);document.addEventListener('visibilitychange',visibility);
    return()=>{active=false;window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',visibility)};
  },[]);
  useEffect(()=>{
    if(!account)return;
    const scope=account.user?.id??null;
    if(confirmedScope.current!==undefined&&confirmedScope.current!==scope){
      chatAbort.current?.abort();navigationRequest.current++;guestHistoryHydrated.current=false;
      setWebPreference('auto');setWebQuery('');setWebQueryOpen(false);setWebKey('');setWebConfirmed(false);setDraftWebKey('');setDraftWebConfirmed(false);setDraftCfId('');setDraftCfToken('');
      try{sessionStorage.removeItem(GUEST_HISTORY_KEY);}catch{/* storage unavailable */}
      setCurrentId(null);setActiveProjectId(undefined);setMessages([]);setLocalTasks({});setStagedContext([]);setInput('');setSystemPrompt('');
      setOrKey('');setGoogleKey('');setDraftOrKey('');setDraftGoogleKey('');setAllowGoogle(false);
    }
    confirmedScope.current=scope;
  },[account?.user?.id,account?.configured]);
  useEffect(()=>{
    if(!loaded||workspaceMode!=='byok'||!account)return;
    if(account.user){
      guestHistoryHydrated.current=false;
      // Never leave guest attachment snapshots after a verified sign-in.
      try{sessionStorage.removeItem(GUEST_HISTORY_KEY);}catch{/* storage unavailable */}
      return;
    }
    if(!guestHistoryHydrated.current){
      guestHistoryHydrated.current=true;
      try{
        const raw=sessionStorage.getItem(GUEST_HISTORY_KEY);
        if(raw){
          const saved=sanitizeGuestHistory<typeof localTasks>(JSON.parse(raw));
          // Migrate existing plaintext snapshots before admitting them to UI state.
          sessionStorage.setItem(GUEST_HISTORY_KEY,JSON.stringify(saved));
          setLocalTasks(prev=>({...saved,...prev}));
        }
      }catch{try{sessionStorage.removeItem(GUEST_HISTORY_KEY);}catch{/* unavailable storage */}}
      // Never serialize the previous account/render's state during hydration.
      return;
    }
    try{sessionStorage.setItem(GUEST_HISTORY_KEY,JSON.stringify(sanitizeGuestHistory(localTasks)));}catch{/* quota */}
  },[localTasks,loaded,workspaceMode,account]);
  useEffect(() => () => chatAbort.current?.abort(), []);
  useEffect(() => {
    function escape(e: KeyboardEvent) { if (e.key === 'Escape') { setShowKeys(false); setSidebarOpen(false); } }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  useEffect(() => {
    const feed=feedRef.current;
    if(tab!=='workspace'||!feed||!followLatest.current)return;
    // Scroll at most once per paint, not once per token; let users read older answers.
    const frame=requestAnimationFrame(()=>{if(followLatest.current)feed.scrollTop=messages.length||loading?feed.scrollHeight:0;});
    return ()=>cancelAnimationFrame(frame);
  }, [messages, loading, tab]);

  function stageContext(title: string, text: string, kind?: "skill"|"web"): boolean {
    if (loading || chatAbort.current) {
      setNotice('Stop or finish the current response before attaching another source.');
      return false;
    }
    if (!text.trim() || text.length > (kind==='skill'?MAX_SKILL_CHARS:8000)) {
      setNotice('This source exceeds the attachment limit. Choose fewer excerpts or shorten it. Nothing was attached.');
      return false;
    }
    const next:ChatContext[] = [...stagedContext.filter(c => c.title !== title), {title,text,kind}];
    if (next.length > 4 || next.filter(c=>c.kind!=='skill').reduce((n,c)=>n+c.text.length,0)>16000 || next.reduce((n,c)=>n+c.text.length,0) > (next.some(c=>c.kind==='skill')?56000:16000)) {
      setNotice('The attachment total is too large. Remove earlier context before adding more. Nothing was attached.');
      return false;
    }
    setStagedContext(next);
    setTab('workspace'); setSidebarOpen(false);
    setNotice(kind==='skill'?'Skill attached for your next message. Review it before sending.':'Context staged. Review it below; it is sent to the selected provider only when you send a message.');
    requestAnimationFrame(() => inputRef.current?.focus());
    return true;
  }
  function useSkill(skill:Skill,expectedScope=skillAccountId){
    if(!expectedScope||currentSkillScope.current!==expectedScope||!skill||typeof skill.slug!=='string'||typeof skill.instructions!=='string')return false;
    return stageContext('Skill /'+skill.slug,skill.instructions,'skill');
  }
  async function selectSlashSkill(slug:string){
   if(skillSelecting||loading||!skillAccountId||!slash)return;
   const original=input,position=slash.start,scope=skillAccountId,nav=navigationRequest.current;
   const selection=new AbortController();skillSelectionRequest.current=selection;setSkillSelecting(true);
   const stillCurrent=()=>!selection.signal.aborted&&skillSelectionRequest.current===selection&&currentSkillScope.current===scope&&navigationRequest.current===nav;
   try{
    const r=await fetch('/api/skills?accountId='+encodeURIComponent(scope)+'&slug='+encodeURIComponent(slug),{cache:'no-store',signal:selection.signal});
    const d=await r.json();if(!stillCurrent())return;if(!r.ok||d.skill?.slug!==slug)throw Error(d.error||'Unable to open skill.');
    if(useSkill(d.skill,scope)){setInput(v=>v===original?v.slice(0,position):v);setSlashDismissed(true)}
   }catch(e){if(stillCurrent())setNotice(e instanceof Error?e.message:'Unable to attach skill.')}finally{if(skillSelectionRequest.current===selection){skillSelectionRequest.current=null;setSkillSelecting(false)}}
  }
  function handleComposerKey(e:React.KeyboardEvent<HTMLTextAreaElement>){
   if(e.nativeEvent.isComposing)return;
   if(slashOpen){
    if(e.key==='Escape'){e.preventDefault();setSlashDismissed(true);return}
    if(slashMatches.length&&e.key==='ArrowDown'){e.preventDefault();setSlashIndex(i=>(i+1)%slashMatches.length);return}
    if(slashMatches.length&&e.key==='ArrowUp'){e.preventDefault();setSlashIndex(i=>(i+slashMatches.length-1)%slashMatches.length);return}
    if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(slashMatches.length)void selectSlashSkill(slashMatches[Math.min(slashIndex,slashMatches.length-1)].slug);return}
   }
   if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void handleSend()}
  }
  const getModel = (id: string) => models.find((m) => m.id === id) || models[0];

  const copy=useCallback((text: string, id: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  }, []);

  function startNewChat(tplSystem = '', tplPrompt = '', projectId?:string) {
    if (loading) return;
    closeComposerPanel();navigationRequest.current++;
    cancelSkillSelection();setWebPreference('auto');setWebQuery('');setWebQueryOpen(false);
    followLatest.current=true;
    setSidebarOpen(false);
    setCurrentId(null);setActiveProjectId(projectId);
    setStagedContext([]);
    setMessages([]);
    setSystemPrompt(tplSystem);
    setShowSystem(Boolean(tplSystem));
    setInput(tplPrompt);
    setTab('workspace');
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function openConversation(id: string) {
    if (loading) return;
    closeComposerPanel();const navigation=++navigationRequest.current;
    cancelSkillSelection();setWebPreference('auto');setWebQuery('');setWebQueryOpen(false);
    followLatest.current=true;
    setSidebarOpen(false);
    setStagedContext([]);
    const local = localTasks[id];
    const openLocal=()=>{
      if(!local||navigation!==navigationRequest.current)return false;
      setCurrentId(id);setActiveProjectId(local.summary.projectId);setMessages(local.messages);setSystemPrompt(local.system);setInput('');
      setActiveModelId(local.summary.modelId);setTab('workspace');return true;
    };
    if(historyClient){
      if(local&&(historyClient.isPending(id)||historyClient.isUnsaved(id))){openLocal();return}
      try{
        const data=await historyClient.read(id);
        if(navigation!==navigationRequest.current)return;
        if(!data){openLocal();return}
        setCurrentId(id);setActiveProjectId(data.conversation.projectId);setMessages(data.messages);setSystemPrompt(data.systemPrompt);setInput('');
        setActiveModelId(data.conversation.modelId);setTab('workspace');
        setLocalTasks(prev=>({...prev,[id]:{summary:data.conversation,messages:data.messages,system:data.systemPrompt}}));
      }catch(e){
        if(navigation!==navigationRequest.current)return;
        if(e instanceof HistoryRequestError&&e.status===404){setLocalTasks(prev=>{const next={...prev};delete next[id];return next});void historyClient.refresh()}else if(!openLocal())void historyClient.refresh();
        setNotice(e instanceof Error?e.message:'Could not open the saved conversation.');
      }
      return;
    }
    if(openLocal())return;
    if(workspaceMode!=='owner')return;
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(id)}`);
      if (!res.ok||navigation!==navigationRequest.current) return;
      const data = await res.json();
      if(navigation!==navigationRequest.current)return;
      setCurrentId(id);setActiveProjectId(undefined);
      setMessages(data.messages || []);setInput('');
      setSystemPrompt(data.conversation?.systemPrompt || '');
      if (data.conversation?.modelId) setActiveModelId(data.conversation.modelId);
      setTab('workspace');
    } catch { setNotice('Could not open conversation.'); }
  }

  async function deleteConversation(id: string) {
    if (loading) return;
    if(historyClient){
      if(!window.confirm('Delete this conversation from your account and all signed-in devices?'))return;
      try{await historyClient.remove(id)}catch(e){setNotice(e instanceof Error?e.message:'Could not delete the saved chat.');return}
    } else if (conversations.some(c => c.id === id) && !window.confirm('Delete this saved conversation?')) return;
    setLocalTasks(prev => { const next = {...prev}; delete next[id]; return next; });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (currentId === id) startNewChat();
    if(!historyClient&&conversations.some(c => c.id === id)){
      try{await fetch(`/api/conversations/${encodeURIComponent(id)}`,{method:'DELETE'})}catch{/* legacy owner */}
    }
  }
  function saveCloud(summary:ConversationSummary,history:Message[],system:string){
    if(!historyClient)return;
    void historyClient.save({id:summary.id,title:summary.title,modelId:summary.modelId,systemPrompt:system,messages:history,projectId:summary.projectId,parentConversationId:summary.parentConversationId}).then(saved=>{
      if(currentSkillScope.current!==historyClient.accountId)return;
      setLocalTasks(prev=>prev[summary.id]?({...prev,[summary.id]:{...prev[summary.id],summary:{...prev[summary.id].summary,revision:saved.revision}}}):prev);
    }).catch(e=>{if(currentSkillScope.current!==historyClient.accountId)return;
      setNotice('Cloud history could not be saved. Your conversation is still visible in this tab. '+(e instanceof Error?e.message:''));
    });
  }

  function replaceWithRemote(data:HistoryDetail){
    if(!historyClient||currentSkillScope.current!==historyClient.accountId)return;
    const id=data.conversation.id;setCurrentId(id);setActiveProjectId(data.conversation.projectId);setMessages(data.messages);setSystemPrompt(data.systemPrompt);setInput('');setStagedContext([]);setActiveModelId(data.conversation.modelId);
    setLocalTasks(prev=>({...prev,[id]:{summary:data.conversation,messages:data.messages,system:data.systemPrompt}}));
  }
  async function moveConversation(id:string,projectId?:string){
    if(!historyClient||loading)return;
    if(historyClient.isUnsaved(id)||historyClient.isPending(id)){setNotice('Resolve pending conversation saves before moving this chat.');return;}
    try{
      const remote=await historyClient.read(id);if(!remote||currentSkillScope.current!==historyClient.accountId)return;
      const saved=await historyClient.save({id,title:remote.conversation.title,modelId:remote.conversation.modelId,systemPrompt:remote.systemPrompt,messages:remote.messages,projectId,parentConversationId:remote.conversation.parentConversationId});
      if(currentSkillScope.current!==historyClient.accountId)return;
      setLocalTasks(prev=>prev[id]?({...prev,[id]:{...prev[id],summary:saved}}):prev);if(currentId===id)setActiveProjectId(projectId);
      setNotice('Conversation moved. All messages are preserved.');
    }catch(e){setNotice(e instanceof Error?e.message:'Could not move conversation.')}
  }
  function saveArtifactVersion(id:string,source:string){
    if(loading||!currentId||new TextEncoder().encode(source).length>100000)return;
    const history=messages.map(m=>m.id===id?{...m,artifactVersions:[...(m.artifactVersions??[]),{source,createdAt:Date.now()}].slice(-8)}:m);
    const summary=localTasks[currentId]?.summary||{id:currentId,title:messages[0]?.content.slice(0,60)||'Conversation',modelId:activeModelId};
    setMessages(history);setLocalTasks(prev=>({...prev,[currentId]:{summary,messages:history,system:systemPrompt}}));saveCloud(summary,history,systemPrompt);
    setNotice(historyClient?'Artifact version retained in conversation; see sync status.':'Artifact version retained in this tab.');
  }
  function dismissClarification(){
    const last=messages.at(-1),round=last?.clarification?.at(-1);
    if(loading||!last||!round||round.answers||round.dismissed||!currentId)return;
    const updated={...last,clarification:[...last.clarification!.slice(0,-1),{...round,dismissed:true as const}],interruption:'Clarification dismissed. Retry this task or send a new message.'};
    const history=[...messages.slice(0,-1),updated];
    setMessages(history);
    const summary=localTasks[currentId]?.summary||{id:currentId,title:messages[0]?.content.slice(0,60)||'Conversation',modelId:activeModelId};
    setLocalTasks(prev=>({...prev,[currentId]:{summary,messages:history,system:systemPrompt}}));saveCloud(summary,history,systemPrompt);
    setNotice('Questions dismissed. You can start new work or retry this task.');
  }
  const awaitingClarification=Boolean(messages.at(-1)?.clarification?.at(-1)&&!messages.at(-1)!.clarification!.at(-1)!.answers&&!messages.at(-1)!.clarification!.at(-1)!.dismissed);
  const composerBlocked=loading||awaitingClarification||skillSelecting||webSearching;
  function continueReviewedResult(context:ChatContext){
    const origin=reviewOrigin;
    if(!origin||loading||awaitingClarification||skillSelecting||webSearching||chatAbort.current||currentSkillScope.current!==origin.accountId||!matchesReviewOrigin(origin,{...reviewScope.current,navigation:navigationRequest.current})){
      setNotice('The original task or account changed. Attach the reviewed result manually in the correct conversation.');return false;
    }
    if(workspaceMode==='unknown'||!models.some(m=>m.id===origin.modelId&&m.provider==='openrouter')||!(orKey||storedOr||serverStatus.or)){
      setNotice('The original free model or key is unavailable. Attach the reviewed result manually after reconnecting.');return false;
    }
    try{contextForTask([context],false);reviewedContinuationPrompt(origin);}catch(e){setNotice(e instanceof Error?e.message:'The reviewed result cannot be sent.');return false;}
    void handleSend(undefined,undefined,{origin,context});closeComposerPanel();return true;
  }
  const canContinueReviewed=Boolean(reviewOrigin&&matchesReviewOrigin(reviewOrigin,{...reviewScope.current,navigation:navigationRequest.current}));
  async function handleSend(recovery?: 'retry' | 'continue' | 'clarify',submitted?:{answers:string[];roundIndex:number},reviewed?:{origin:ReviewOrigin;context:ChatContext}) {
    const last=messages.at(-1), lastUser=messages.at(-2);
    if(reviewed&&(currentSkillScope.current!==reviewed.origin.accountId||!matchesReviewOrigin(reviewed.origin,{...reviewScope.current,navigation:navigationRequest.current}))){setNotice('The original task changed. Reviewed result was not sent.');return;}
    const recoverable=last?.role==='assistant' && (last.error || last.interruption || last.truncated);
    if(!recovery&&awaitingClarification){setNotice('Answer or dismiss the current clarification first.');return;}
    if(recovery&&lastUser?.role!=='user')return;
    if(recovery&&(lastUser?.guestRecoveryUnavailable||last?.guestRecoveryUnavailable)){setNotice(GUEST_CONTEXT_UNAVAILABLE);return;}
    if(recovery&&recovery!=='clarify'&&!recoverable)return;
    const originalRounds=last?.clarification??[];
    let rounds:ClarificationRound[]=recovery?originalRounds.filter(r=>Boolean(r.answers)):[];
    let editingClarification=false;
    if(recovery==='clarify'){
      const chosen=originalRounds[submitted?.roundIndex??-1];
      if(!last||!chosen||chosen.dismissed||!submitted||submitted.roundIndex!==originalRounds.length-1)return;
      try{rounds=parseRounds([...originalRounds.slice(0,submitted.roundIndex),{questions:chosen.questions,answers:parseAnswers(chosen.questions,submitted.answers)}]);}
      catch(e){setNotice(e instanceof Error?e.message:'Invalid clarification answers.');return;}
      editingClarification=Boolean(chosen.answers);
    }
    if(recovery==='continue' && (last?.error || !last?.content))return;
    let prompt:string;try{prompt=reviewed?reviewedContinuationPrompt(reviewed.origin):recovery?lastUser!.content:input.trim();}catch(e){setNotice(e instanceof Error?e.message:'Could not continue the reviewed result.');return;}
    if (!prompt || loading || skillSelecting || chatAbort.current) return;
    if(account?.user&&workspaceMode==='unknown'){setNotice('Waiting for Megan to connect to your account. Try again in a moment.');return}

    // Clarification recovery must not silently switch provider or selected model.
    const clarificationRecovery=Boolean(recovery&&(recovery==='clarify'||originalRounds.length));
    const originalModel=reviewed?.origin.modelId??(recovery?(lastUser?.modelId??(currentId?localTasks[currentId]?.summary.modelId:undefined)):undefined);
    const model = getModel(originalModel||activeModelId);
    if((recovery||reviewed)&&originalModel&&model.id!==originalModel){setNotice('The original model is unavailable. Refresh the model catalog before resuming.');return;}
    if(clarificationRecovery&&lastUser?.provider&&lastUser.provider!==model.provider){setNotice('Reconnect the original provider before resuming.');return;}
    if (!(model.provider === 'google' ? googleKey || serverStatus.google || storedGoogle : orKey || serverStatus.or || storedOr)) {
      openKeys(); setNotice('Connect a key for the selected provider. Your prompt is still here.'); return;
    }
    if (model.provider === 'google' && !allowGoogle) {
      openKeys(); setNotice('Confirm your Google billing and quota settings before sending.'); return;
    }
    let taskContext:ChatContext[]|undefined;
    try{taskContext=contextForTask(reviewed?[reviewed.context]:stagedContext,Boolean(recovery),lastUser?.context);}catch(e){setNotice(e instanceof Error?e.message:'Invalid attached context.');return;}
    const taskScope=currentSkillScope.current;
    const sameTaskScope=()=>currentSkillScope.current===taskScope&&(!reviewed||navigationRequest.current===reviewed.origin.navigation);
    // Search before committing a conversation turn; a failed/stopped search never sends the prompt.
    // This branch runs only on a new Send, never on retry/continuation or clarification.
    if(!recovery&&!reviewed&&webWanted&&!taskContext?.some(c=>c.kind==='web')){
      if(!webReady){setNotice('Connect Tavily and confirm your free plan in Connections, or turn Web search off for this message.');openKeys();return;}
      const query=publicQuery(prompt,webQuery);
      if(!query){setWebQueryOpen(true);setNotice('Enter a short public search query without private details, or turn Web search off. Your prompt has not been sent.');return;}
      if((taskContext?.length??0)>=4||(taskContext??[]).filter(c=>c.kind!=='skill').reduce((n,c)=>n+c.text.length,0)>8000||(taskContext??[]).reduce((n,c)=>n+c.text.length,0)>48000){setNotice('Remove an attachment to make room for web sources, or switch Web search off.');return;}
      const searchAbort=new AbortController();
      chatAbort.current=searchAbort;setLoading(true);setWebSearching(true);setNotice('Searching public sources with Tavily (1 credit)…');
      try{
        const body=webKey?{query,key:webKey,freePlanConfirmed:true}:{query,accountId:taskScope};
        const r=await fetch('/api/web/search',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal:searchAbort.signal,body:JSON.stringify(body)});
        const data=await r.json();
        if(searchAbort.signal.aborted)throw new DOMException('Stopped','AbortError');
        if(!sameTaskScope())return;
        if(!r.ok)throw Error(typeof data.error==='string'?data.error:'Search was unsuccessful.');
        const evidence=parseWebEvidence(JSON.stringify(data));
        if(!evidence||evidence.query!==query)throw Error('No valid search sources were returned.');
        taskContext=contextForTask([...(taskContext??[]),{title:'Web search sources',kind:'web',text:JSON.stringify(evidence)}],false);
      }catch(e){
        if(sameTaskScope())setNotice(searchAbort.signal.aborted?'Search stopped. Your message is still here.':(e instanceof Error?e.message:'Search failed.')+' Your message is still here; send again to retry search or turn Web search off.');
        return;
      }finally{
        if(chatAbort.current===searchAbort){chatAbort.current=null;setLoading(false);setWebSearching(false);}
      }
      if(searchAbort.signal.aborted||!sameTaskScope())return;
    }
    const taskSystem=recovery||reviewed?lastUser?.taskSystem??systemPrompt:systemPrompt;
    const convId = currentId || crypto.randomUUID();
    if (!currentId) setCurrentId(convId);

    const abort = new AbortController();
    chatAbort.current = abort;
    const answerId = recovery ? last!.id : 'a_' + crypto.randomUUID();
    let toolActivity:ToolActivity[]=recovery&&recovery!=='retry'?(last?.toolActivity??[]):[];
    let partial = (recovery==='continue'||(recovery==='clarify'&&!editingClarification)) ? last!.content : '', actualModelId = (recovery==='continue'||recovery==='clarify')&&last!.provider===model.provider?last!.modelId||model.id:model.id, completed = false;
    const startedAt=performance.now();
    let flushTimer:ReturnType<typeof setTimeout>|undefined;
    const userMsg: Message = recovery ? lastUser! : { id: 'u_' + crypto.randomUUID(), role: 'user', content: prompt,provider:model.provider,modelId:model.id,taskSystem,...(taskContext?{context:taskContext}:{}) };
    // Continue extends the same assistant message; retry replaces that same turn.
    const nextHistory = recovery
      ? messages.slice(0,-1).filter(m=>!m.error)
      : [...messages.filter(m => !m.error), userMsg];
    followLatest.current=true;
    setMessages([...nextHistory, { id: answerId, role:'assistant', content:partial, provider:model.provider, modelId:actualModelId, modelName:models.find(m=>m.id===actualModelId)?.name||actualModelId,...(rounds.length?{clarification:rounds}:{}),...(toolActivity.length?{toolActivity}:{}) }]);
    const summary = { id: convId, title: localTasks[convId]?.summary.title || historyState.items.find(c=>c.id===convId)?.title || conversations.find(c => c.id === convId)?.title || prompt.slice(0, 60), modelId: model.id,projectId:activeProjectId,parentConversationId:localTasks[convId]?.summary.parentConversationId||historyState.items.find(c=>c.id===convId)?.parentConversationId };
    setLocalTasks(prev => ({...prev, [convId]: {summary, messages: recovery==='continue'?messages:nextHistory, system: systemPrompt}}));

    if(recovery==='clarify'){
      const accepted:Message={...last!,content:partial,error:false,truncated:false,clarification:rounds,interruption:'Clarification answered. Resume if this response was interrupted.'};
      const acceptedHistory=[...nextHistory,accepted];
      setLocalTasks(prev=>({...prev,[convId]:{summary,messages:acceptedHistory,system:systemPrompt}}));saveCloud(summary,acceptedHistory,systemPrompt);
    }
    // Consumed on Send even if generation stops/fails. Retry/Continue is
    // tied to userMsg.context, never to newly staged composer attachments.
    if(!recovery&&!reviewed){setInput('');setStagedContext([]);setWebPreference('auto');setWebQuery('');setWebQueryOpen(false);}
    setNotice('');setGenerationPart(1);setLoading(true);
    // Download the Markdown renderer in parallel with the selected provider.
    void import('@/components/ChatMarkdown');

    const canSaveCheckpoint=Boolean(historyClient);
    let checkpointTimer:ReturnType<typeof setInterval>|undefined;
    let checkpointSignature='';
    let checkpointState:RecoveryCheckpoint|undefined=recovery==='continue'?last?.checkpoint:undefined;
    const checkpoint=()=>{
      if(!canSaveCheckpoint||completed||!sameTaskScope()||historyClient!.isPending(convId))return;
      const interrupted:Message={id:answerId,role:'assistant',content:partial,provider:model.provider,modelId:actualModelId,modelName:models.find(m=>m.id===actualModelId)?.name||actualModelId,interruption:'Saved partial response. Generation was interrupted if this page was closed. Continue or retry when ready.',...(rounds.length?{clarification:rounds}:{}),...(checkpointState?{checkpoint:checkpointState}:{}),...(toolActivity.length?{toolActivity}:{})};
      const signature=JSON.stringify(interrupted);
      if(signature===checkpointSignature)return;
      checkpointSignature=signature;
      const snapshot=[...nextHistory,interrupted];
      setLocalTasks(prev=>({...prev,[convId]:{summary,messages:snapshot,system:systemPrompt}}));
      saveCloud(summary,snapshot,systemPrompt);
    };
    checkpoint(); // Initial recoverable answer placeholder, even before first token.
    if(canSaveCheckpoint)checkpointTimer=setInterval(checkpoint,5000);
    try {
      const updateAnswer = (value: Partial<Message>) => {
        if(sameTaskScope())setMessages(prev => prev.map(m => m.id === answerId ? {...m,...value} : m));
      };
      const publish=()=>{
        if(!flushTimer)flushTimer=setTimeout(()=>{flushTimer=undefined;if(!abort.signal.aborted)updateAnswer({content:partial});},partial.length>40000?400:partial.length>10000?160:80);
      };
      let final: Message | undefined, saved: boolean | undefined, truncated = false, usedParts=1;
      // BYOK OpenRouter is strictly zero-price; continue only while it returns new text.
      // Legacy owner-mode persistence stays single-request; Google always requires a new manual request.
      const auto=model.provider==='openrouter'&&workspaceMode==='byok';
      const recentShortParts:string[]=[];
      const automaticToolsForTurn=Boolean(account?.user&&autoToolsEnabled&&!reviewed&&!isReviewedContinuation(prompt)&&recovery!=='continue');
      let smart=model.provider==='openrouter'&&(model.id===FREE_ROUTER||Boolean(recovery==='continue'&&last?.checkpoint?.smart));
      const canRotate=auto&&isFreeModel(model.id);
      const task=smart||canRotate?classifyTask(prompt,(taskContext??[]).filter(c=>c.kind==='skill').map(c=>c.title)):undefined;
      const resumed=recovery==='continue'?last?.checkpoint:undefined;
      const blocked=new Set<string>(resumed?.blocked),used=new Set<string>(resumed?.used),distinct=new Set<string>();
      let previous:string|undefined=resumed?.previous;
      // Route the original task again on each handoff; only the server picks live verified free models.
      for(let part=1;;part++){
        if(abort.signal.aborted||!sameTaskScope())throw new DOMException('Stopped','AbortError');
        usedParts=part;setGenerationPart(part);
        checkpointState={blocked:[...blocked],used:[...used],previous,smart};
        const beforePart=partial,activitiesBeforePart=toolActivity.length;
        let raw='',timedOut=false,terminalError='',partDone=false,modelExit:ModelExit|undefined,routedModelId:string|undefined,questions:ClarificationQuestion[]|undefined;
        const append=(content:string)=>{
          raw+=content;
          const next=beforePart+continuationDelta(beforePart,raw);
          if(next===partial)return;
          const first=!partial;
          partial=next;
          if(first)updateAnswer({content:partial});else publish();
        };
        truncated=false;final=undefined;
        const requestModel=smart?FREE_ROUTER:model.id;
        const metadata={
          stream:true,
          ...(automaticToolsForTurn&&part===1?{autoTools:true}:{}),
          routing:smart?'auto':'selected',
          ...(smart?{autoTask:task,rotation:{blocked:[...blocked],used:[...used],previous}}:canRotate?{autoRotate:true,autoTask:task}:{}),
          allowFallback:model.provider==='openrouter',
          allowGoogle:model.provider==='google'&&allowGoogle,
          context:taskContext,clarify:true,...(rounds.length?{clarificationAnswers:rounds}:{}),
          // Never insert a synthetic continuation/retry as a separate legacy DB turn.
          conversationId:workspaceMode==='owner'&&recovery?undefined:convId,conversationTitle:prompt.slice(0,60),
          provider:model.provider,modelId:requestModel,modelName:model.name,systemPrompt:taskSystem,
          apiKey:model.provider==='google'?googleKey:orKey,accountId:account?.user?.id,
        };
        const historyForRequest=rollingChatHistory(nextHistory.map(m=>({role:m.role,content:m.content})),beforePart,metadata);
        const res=await fetch('/api/chat',{
          method:'POST',headers:{'Content-Type':'application/json'},signal:abort.signal,
          body:JSON.stringify({...metadata,messages:historyForRequest}),
        });
        try{
          if(!res.ok){
            const data=await res.json().catch(()=>({}));
            terminalError=data.error||'Request failed.';
            modelExit=data.modelExit;
          }else if(res.headers.get('content-type')?.includes('application/x-ndjson')){
            for await(const event of readChatEvents(res.body)){
              if((event as {type:string}).type==='tool'){
                const activity=parseToolActivity(event);
                if(!activity)throw Error('Invalid tool activity event.');
                if(automaticToolsForTurn&&part===1){toolActivity=appendToolActivity(toolActivity,activity);updateAnswer({toolActivity});}
              }else if(event.type==='route'){
                actualModelId=event.modelId;
                if((smart||canRotate)&&event.modelId!==FREE_ROUTER&&isFreeModel(event.modelId)){
                  routedModelId=event.modelId;distinct.add(event.modelId);
                  const changed=previous&&previous!==event.modelId;
                  if(used.has(event.modelId))used.clear();
                  used.add(event.modelId);previous=event.modelId;checkpointState={blocked:[...blocked],used:[...used],previous,smart};
                  if(changed)setNotice(`Handed off ${task} task to ${models.find(m=>m.id===event.modelId)?.name||event.modelId}. Your existing answer is preserved.`);
                }
                updateAnswer({modelId:actualModelId,modelName:models.find(m=>m.id===actualModelId)?.name||actualModelId});
                if(event.fallback)setNotice('Using a zero-price OpenRouter fallback.');
              }else if(event.type==='delta')append(event.content);
              else if(event.type==='done'){
                actualModelId=event.modelId;saved=event.saved;truncated=event.truncated;questions=event.clarification;partDone=true;
              }else if(event.type==='error'){
                terminalError=event.error;timedOut=event.status===504;modelExit=event.modelExit;break;
              }
            }
          }else{
            const data=await res.json();
            if(typeof data.reply!=='string'||(!data.reply.trim()&&!data.clarification))throw Error('No text returned by model.');
            actualModelId=typeof data.modelId==='string'?data.modelId:model.id;
            append(data.reply);saved=data.saved;truncated=Boolean(data.truncated);questions=data.clarification===undefined?undefined:parseQuestions(data.clarification);partDone=true;
          }
        }finally{
          // Include any buffered short suffix even on user Stop or a failed stream.
          partial=beforePart+continuationDelta(beforePart,raw,true);
          updateAnswer({content:partial});
        }
        if(questions&&partDone&&!truncated&&!terminalError){
          try{rounds=parseRounds([...rounds,{questions}],true);}catch{throw Error('The model repeated a question or exceeded the clarification limit. Your task is preserved; retry or provide the missing information.');}
          final={id:answerId,role:'assistant',content:partial,provider:model.provider,modelId:actualModelId,modelName:models.find(m=>m.id===actualModelId)?.name||actualModelId,clarification:rounds,latency:Math.round((performance.now()-startedAt)/100)/10};
          break;
        }
        const newText=partial.slice(beforePart.length).trim();
        // A looping provider can alternate short identical segments instead of
        // repeating the very last one. Keep a bounded exact fingerprint window.
        if(auto&&(truncated||timedOut||modelExit)&&newText.length>0&&newText.length<160){
          if(recentShortParts.includes(newText)){
            partial=beforePart;updateAnswer({content:partial});
            throw Error('The model repeated an earlier continuation. Automatic continuation stopped; your existing answer is preserved.');
          }
          recentShortParts.push(newText);
          if(recentShortParts.length>32)recentShortParts.shift();
        }
        const madeProgress=newText.length>0;
        if(canRotate&&modelExit&&!abort.signal.aborted&&modelExit.modelId!==FREE_ROUTER&&isFreeModel(modelExit.modelId)&&
          (routedModelId?routedModelId===modelExit.modelId:smart||modelExit.modelId===model.id)&&['provider-capacity','provider-unavailable','context-window','output-limit'].includes(modelExit.reason)){
          if(blocked.has(modelExit.modelId)||blocked.size>=256)throw Error('The verified free model pool is exhausted. Your existing answer is preserved.');
          const delay=modelExit.retryAfterMs??0;
          if(!Number.isFinite(delay)||delay<0||delay>60000)throw Error('The provider requested a longer wait. Your existing answer is preserved.');
          blocked.add(modelExit.modelId);previous=modelExit.modelId;smart=true;checkpointState={blocked:[...blocked],used:[...used],previous,smart};
          if(delay)setNotice('The provider requested a '+Math.ceil(delay/1000)+' second wait. Switching free models afterward. Stop at any time.');
          if(delay)await new Promise<void>((resolve,reject)=>{
            const stopped=()=>{clearTimeout(timer);reject(new DOMException('Stopped','AbortError'));};
            const timer=setTimeout(()=>{abort.signal.removeEventListener('abort',stopped);resolve();},delay);
            abort.signal.addEventListener('abort',stopped,{once:true});
            if(abort.signal.aborted)stopped();
          });
          // Server-confirmed model-specific loss: rotate even before a visible token;
          // the blocked set prevents cycling. No rotation for 402 or unknown 429.
          setNotice('A free model reached a model-specific limit. Finding another verified free model…');
          continue;
        }
        if(!madeProgress&&!(partDone&&toolActivity.length>activitiesBeforePart&&toolActivity.some(e=>e.status==='approval-required')&&!terminalError&&!truncated))throw Error(terminalError||'The model produced no new text. Automatic continuation stopped; your existing answer is preserved.');
        if(auto&&(truncated||timedOut)&&!abort.signal.aborted){
          if(canRotate){smart=true;if(!previous&&model.id!==FREE_ROUTER){previous=model.id;used.add(model.id);}}
          setNotice(smart?`Preparing a structured handoff (part ${part+1}). Stop at any time.`:`Continuing the free-model answer (part ${part+1}). Stop at any time.`);
          continue;
        }
        if(terminalError)throw Error(terminalError);
        if(!partDone)throw Error('The model did not finish its response.');
        final={id:answerId,role:'assistant',content:partial,provider:model.provider,modelId:actualModelId,
          modelName:models.find(m=>m.id===actualModelId)?.name||actualModelId,latency:Math.round((performance.now()-startedAt)/100)/10,...(rounds.length?{clarification:rounds}:{})};
        break;
      }
      if (abort.signal.aborted||!sameTaskScope()) throw new DOMException('Stopped','AbortError');
      if (!final || (!partial.trim()&&!final.clarification?.at(-1)?.questions&&!toolActivity.length)) throw new Error('The model did not finish its response.');
      final.truncated=truncated;if(toolActivity.length)final.toolActivity=toolActivity;
      completed = true;
      const finished = [...nextHistory, final];
      setMessages(finished);
      setLocalTasks(prev => ({...prev,[convId]:{summary,messages:finished,system:systemPrompt}}));
      saveCloud(summary,finished,systemPrompt);
      if(final.clarification?.at(-1)&&!final.clarification.at(-1)!.answers)setNotice('Waiting for your clarification before continuing this task.');
      else if (truncated) setNotice('The provider reached its output limit. Use Continue or Retry answer below.');
      else if(usedParts>1)setNotice(`Answer completed in ${usedParts} free-model parts.${distinct.size>1?` Used ${distinct.size} verified free models.`:''}`);
      else setNotice('');
      if(workspaceMode==='owner'&&recovery)setNotice('Recovered answer is preserved in this browser; legacy cloud history was not overwritten.');
      if (saved === false) setNotice('Reply completed, but private cloud history could not be saved.');
      // Only the authenticated owner can see server-side conversation history.
      if(workspaceMode==='owner')fetch('/api/conversations').then(r=>r.json()).then(d=>{
        if (Array.isArray(d?.conversations)) setConversations(d.conversations);
      }).catch(()=>{});
    } catch (err) {
      if(!sameTaskScope())return;
      const reason = abort.signal.aborted ? 'Response stopped.' : err instanceof Error ? err.message : 'Network error.';
      const interrupted:Message={id:answerId,role:'assistant',content:partial||reason,error:!partial,interruption:reason,...(checkpointState?{checkpoint:checkpointState}:{}),provider:model.provider,modelId:actualModelId,modelName:models.find(m=>m.id===actualModelId)?.name||actualModelId,...(rounds.length?{clarification:rounds}:{}),...(toolActivity.length?{toolActivity}:{})};
      const interruptedHistory=[...nextHistory,interrupted];
      setMessages(interruptedHistory);
      // Keep the explicitly labelled partial in browser history for recovery.
      // The server continues to persist completed turns only.
      if (!completed){setLocalTasks(prev=>({...prev,[convId]:{summary,messages:interruptedHistory,system:systemPrompt}}));saveCloud(summary,interruptedHistory,systemPrompt)}
    } finally {
      if(flushTimer)clearTimeout(flushTimer);
      if(checkpointTimer)clearInterval(checkpointTimer);
      if (chatAbort.current === abort) chatAbort.current = null;
      setLoading(false);
    }
  }

  async function handleCompare() {
    const prompt = cmpInput.trim();
    if (!prompt || cmpLoading) return;
    const ready = [compareA,compareB].every(id => getModel(id).provider === 'google' ? googleKey || serverStatus.google || storedGoogle : orKey || serverStatus.or || storedOr);
    if (!ready) { openKeys(); setNotice('Connect keys for both selected providers.'); return; }
    if ([compareA,compareB].some(id=>getModel(id).provider==='google') && !allowGoogle) {
      openKeys();setNotice('Confirm Google billing and quotas before running Google comparisons.');return;
    }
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
            stream: false,
            allowGoogle: m.provider === 'google' && allowGoogle,
            allowFallback: false,
            modelId: m.id,
            modelName: m.name,
            messages: [{ role: 'user', content: prompt }],
            apiKey: m.provider === 'google' ? googleKey : orKey,
            accountId: account?.user?.id,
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
      if (Array.isArray(data?.models) && data.models.length) {
        const next = data.models as AIModel[]; setModels(next);
        setCatalogSource(data.source === 'live-openrouter' ? 'live-openrouter' : 'curated-unverified');
        const fallback = next.find(m=>m.id===FREE_ROUTER)?.id || next[0].id;
        const keep = (id:string) => next.some(m=>m.id===id) ? id : fallback;
        setActiveModelId(keep);setCompareA(keep);setCompareB(keep);
        setNotice(data.source==='live-openrouter'?'Verified free OpenRouter catalog refreshed. Google access depends on your key.':'Live catalog unavailable; showing curated, unverified entries.');
      }
      else setNotice('Unable to refresh models. Keeping the curated list.');
    } catch { setNotice('Unable to refresh models. Keeping the curated list.'); } finally {
      setSyncing(false);
    }
  }

  async function saveKeys() {
    const openrouter=draftOrKey.trim(),google=draftGoogleKey.trim(),tavily=draftWebKey.trim(),cfId=draftCfId.trim(),cfToken=draftCfToken.trim();setKeyError('');
    if(cfId||cfToken){if(!account?.user||!syncKeys){setKeyError('Sign in and select Save new keys to save the Cloudflare connection across devices.');return;}if(!/^[0-9a-f]{32}$/i.test(cfId)||!/^[A-Za-z0-9_-]{20,200}$/.test(cfToken)){setKeyError('Enter a valid Cloudflare account ID and scoped Workers AI token.');return;}}
    if(tavily&&(!validSearchKey(tavily)||!draftWebConfirmed)){setKeyError('Enter a valid Tavily key and confirm the free plan with pay-as-you-go disabled.');return;}
    if(google&&!validProviderKey('google',google)){setKeyError(providerKeyFormatError('google'));return;}
    if(syncKeys&&openrouter&&!validProviderKey('openrouter',openrouter)){setKeyError(providerKeyFormatError('openrouter'));return;}
    if(syncKeys&&account?.user){setKeySaving(true);try{
      const body={accountId:account.user.id,...(openrouter?{openrouter}:{}),...(google?{google}:{}),...(tavily?{tavily,tavilyFreePlanConfirmed:true}:{}),...(cfId&&cfToken?{cloudflare:{accountId:cfId,apiToken:cfToken}}:{})};
      const r=await fetch('/api/account/connections',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const d=await r.json();if(!r.ok||!d.keys)throw Error(d.error||'Unable to save keys.');
      setAccount(a=>a?{...a,keys:d.keys}:a);setOrKey('');setGoogleKey('');setDraftOrKey('');setDraftGoogleKey('');setWebKey('');setWebConfirmed(false);setDraftWebKey('');setDraftWebConfirmed(false);setDraftCfId('');setDraftCfToken('');setShowKeys(false);setNotice('Keys saved privately to your account. Sign in on other devices to use them.');
    }catch(e){setKeyError(e instanceof Error?e.message:'Unable to save keys.')}finally{setKeySaving(false)};return}
    setOrKey(openrouter);setGoogleKey(google);setWebKey(tavily);setWebConfirmed(Boolean(tavily&&draftWebConfirmed));setShowKeys(false);setNotice('Connection settings updated for this session.');
  }
  async function removeSavedKey(provider:'openrouter'|'google'|'tavily'|'cloudflare'){
    if(!account?.user||!window.confirm('Remove this saved key from your account on all devices?'))return;
    setKeySaving(true);try{const r=await fetch('/api/account/connections',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId:account.user.id,[provider]:null})});const d=await r.json();if(!r.ok||!d.keys)throw Error('Unable to remove key.');setAccount(a=>a?{...a,keys:d.keys}:a);if(provider==='openrouter'){setOrKey('');setDraftOrKey('')}else if(provider==='google'){setGoogleKey('');setDraftGoogleKey('')}else if(provider==='tavily'){setWebKey('');setWebConfirmed(false);setDraftWebKey('');setDraftWebConfirmed(false)}else{setDraftCfId('');setDraftCfToken('')}setNotice('Saved key removed.');}catch{setKeyError('Unable to remove the saved key. Try again.')}finally{setKeySaving(false)}
  }


  const filteredModels = useMemo(()=>models.filter((m) => {
    if (filter === 'google' && m.provider !== 'google') return false;
    if (filter === 'openrouter' && m.provider !== 'openrouter') return false;
    if (filter === 'vision' && !m.vision) return false;
    if (filter === 'coding' && !m.coding) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return `${m.name} ${m.id} ${m.desc}`.toLowerCase().includes(q);
    }
    return true;
  }),[models,filter,search]);

  useEffect(() => { if (showKeys) { setDraftOrKey(orKey); setDraftGoogleKey(googleKey);setDraftWebKey(webKey);setDraftWebConfirmed(webConfirmed);setKeyError(''); } }, [showKeys, orKey, googleKey, webKey, webConfirmed]);
  const hasAnyKey = Boolean(orKey || googleKey || serverStatus.or || serverStatus.google || storedOr || storedGoogle || webReady || storedCf);
  const allTasks = useMemo(()=>{
    const remote=historyClient?historyState.items:conversations;
    if(historyClient){const local=Object.values(localTasks).filter(t=>historyClient.isPending(t.summary.id)||historyClient.isUnsaved(t.summary.id)).map(t=>t.summary).reverse();return [...local,...remote.filter(c=>!local.some(t=>t.id===c.id))]}
    return [...Object.values(localTasks).map(t=>t.summary).reverse(),...remote.filter(c=>!localTasks[c.id])]
  },[localTasks,conversations,historyClient,historyState.items,historyState.pending,historyState.unsaved]);
  const selected = getModel(activeModelId);
  const templateIcons = [Code2, Bug, PenLine, Mail, ListChecks, Route];
  const templateDetails = ['Build or improve code','Find the root cause','Find the right words','Write a clear message','Turn notes into insights','Break down a big goal'];
  const tabLabels = {workspace:'Chat',compare:'Compare',models:'Model library',knowledge:'Knowledge',execution:'Artifacts',agents:'Agents',skills:'Skills',plugins:'Plugins',projects:'Projects',reasoning:'Deep reasoning',intelligence:'Intelligence Tools','deep-research':'Deep research',connectors:'Connected apps',image:'Image Studio',video:'Video Studio',privacy:'Privacy & API keys'} as const;
  function selectTab(id: typeof tab) {
    if(id!=='workspace')cancelSkillSelection(); // retain draft and web options when changing panes
    if (id === 'execution') setExecutionVisited(true);
    if (id === 'agents') setAgentsVisited(true);
    setTab(id); setSidebarOpen(false); setStudioOpen(false);
  }
  useEffect(()=>{if(tab==='execution')setExecutionVisited(true);if(tab==='agents')setAgentsVisited(true);setStudioOpen(false);},[tab]);
  const toolShell=useMemo<WorkspaceToolShellValue>(()=>({active:true,account:account?{...account,keys:{openrouter:account.keys.openrouter,google:account.keys.google,tavily:Boolean(account.keys.tavily),cloudflare:Boolean(account.keys.cloudflare)}}:null,view:tab,onNavigate:selectTab,onDialog:dialog=>dialog==='signin'?openAccount():openKeys()}),[tab,account,modalOpen,setTab]);
  const navigateAnchor=(event:React.MouseEvent<HTMLAnchorElement>,view:WorkspaceView)=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();selectTab(view);};
  const providerLabel = (m: AIModel) => m.provider === 'google' ? 'Google AI Studio' : 'OpenRouter';
  const modelOptions = useMemo(()=><>{(['openrouter','google'] as const).map(provider => <optgroup key={provider} label={provider === 'google' ? 'Google AI Studio' : 'OpenRouter'}>{models.filter(m => m.provider === provider).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>)}</>,[models]);

  return (
    <WorkspaceToolShellContext.Provider value={toolShell}><div className="megan-shell" data-sidebar-collapsed={desktopSidebar.collapsed}>
      {sidebarOpen && <button className="mobile-backdrop" tabIndex={-1} aria-hidden="true" inert={modalOpen} aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside id="workspace-sidebar" ref={drawer} inert={modalOpen||(mobile&&!sidebarOpen)} role={mobile&&sidebarOpen&&!modalOpen?"dialog":undefined} aria-modal={mobile&&sidebarOpen&&!modalOpen?true:undefined} aria-label={mobile&&sidebarOpen?"Workspace navigation":undefined} className={`megan-sidebar ${sidebarOpen ? 'is-open' : ''}`}>
        <div className="brand"><a href="/" aria-label="Megan landing page" className="brand-emblem" ><BrandIcon/></a><div><strong>Megan<span>.</span></strong><small>AI WORKSPACE</small></div><button className="icon-button mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={19}/></button></div>
        <button className="primary-button new-task" title="New conversation" aria-label="New conversation" onClick={() => startNewChat()} disabled={loading||skillSelecting}><Plus size={18}/><span className="rail-label">New conversation</span></button>
        <nav className="megan-nav" aria-label="Main navigation">
          <span className="section-label">WORKSPACE</span>
          {([['workspace','Chat',MessageSquare],['compare','Compare models',Columns2],['models','Model library',Cpu],['knowledge','Knowledge',BookOpen],['projects','Projects',BookOpen],['execution','Artifacts',PanelsTopLeft],['skills','Skills',BookOpen],['agents','Agents',Workflow]] as const).map(([id,label,Icon]) => <button key={id} title={label} aria-label={label} onClick={() => selectTab(id)} className={tab===id?'active':''} aria-current={tab===id?'page':undefined}><Icon size={17}/><span>{label}</span>{tab===id && <span className="nav-dot"/>}</button>)}
        </nav>
        <nav className="studio-navigation" aria-label="Creative and reasoning tools">
          <button type="button" ref={studioToggle} className="studio-group-toggle" aria-label="Intelligence & Create" title="Intelligence & Create" aria-expanded={studioOpen} aria-controls="studio-tool-list" onClick={()=>setStudioOpen(v=>!v)}>
            <Sparkles size={17}/><span>Intelligence &amp; Create</span><ChevronDown className="studio-chevron" size={15}/>
          </button>
          <div id="studio-tool-list" className="studio-tool-list" hidden={!studioOpen}>
            {([['reasoning','Deep reasoning',BrainCircuit],['intelligence','Intelligence Tools',Cpu],['deep-research','Deep research',Search],['connectors','Connected apps',KeyRound],['plugins','Plugins',Plug],['image','Image Studio',ImageIcon],['video','Video Studio',Film]] as const).map(([id,label,Icon])=><a key={id} title={label} aria-label={label} href={workspaceHref(id)} onClick={event=>{navigateAnchor(event,id);if(event.defaultPrevented){setStudioOpen(false);if(!mobile)studioToggle.current?.focus();}}} aria-current={tab===id?'page':undefined}><Icon size={17}/><span>{label}</span>{tab===id&&<span className="nav-dot"/>}</a>)}
          </div>
        </nav>
        <button type="button" className="sidebar-rail-only rail-history" title="Show conversation history" aria-label="Show conversation history" onClick={()=>expandSidebarSection('.history')}><History size={18}/></button>
        <section className="history" aria-label="Recent conversations" tabIndex={-1}><div className="section-label history-label">RECENT CONVERSATIONS<span>{allTasks.length}</span></div>
        {allTasks.length ? allTasks.map(c => <div className={`history-row ${currentId===c.id?'selected':''}`} key={c.id}><button onClick={() => openConversation(c.id)} disabled={loading}><MessageSquare size={15}/><span>{c.title}</span></button><button disabled={loading} className="history-delete" title="Delete conversation" aria-label={`Delete ${c.title}`} onClick={() => deleteConversation(c.id)}><Trash2 size={14}/></button></div>) : <p className="history-empty">{historyState.loading?'Loading saved conversations…':'Your conversations will appear here.'}</p>}
        </section>
        <div className="sidebar-footer" role="group" aria-label="Account and sync status" tabIndex={-1}>
          <button type="button" className="sidebar-rail-only" title={historyState.unsaved.length?'Expand account — unsaved conversations':historyState.error?'Expand account — history sync needs attention':'Expand account and sync status'} aria-label="Expand account and sync status" onClick={()=>{setAccountDetailsOpen(true);expandSidebarSection('.sidebar-footer')}}><ShieldCheck size={18}/></button>
          <button type="button" className="account-status-toggle" aria-label="Account & sync" aria-expanded={accountDetailsOpen} aria-controls="account-status-list" title={historyState.error?'History sync needs attention':historyState.unsaved.length?'Unsaved chats — expand for details':historyState.pending?'Syncing conversations':'Account and conversation sync'} onClick={()=>setAccountDetailsOpen(v=>!v)}><ShieldCheck size={15}/><span>{historyState.error?'Sync needs attention':historyState.unsaved.length?'Unsaved chats':historyState.pending?'Syncing conversations':'Account & sync'}</span><span className={`status-dot ${historyState.error||historyState.unsaved.length?'':'connected'}`}/><ChevronDown size={13}/></button>
          <div id="account-status-list" className="account-status-list" hidden={!accountDetailsOpen}>
          {account?.configured&&<div className="storage-status"><ShieldCheck size={17}/><div><strong>{account.user?'Signed in':'Your account'}</strong><span>{account.user?.email||'Sync API keys across devices'}</span></div>{account.user?<button className="secondary-button" disabled={loading||historyState.pending>0} title={loading?'Stop the active answer first':historyState.pending?'Wait for chat history to save':''} onClick={()=>{if(historyState.unsaved.length&&!window.confirm('Some conversation drafts are not saved. Sign out and discard these local copies? Export or recover them first if needed.'))return;chatAbort.current?.abort();void import('@/components/AccountDialog').then(m=>m.signOutAccount()).catch(()=>setNotice('Unable to sign out. Try again.'))}}>Sign out</button>:<button className="secondary-button" onClick={()=>openAccount()}>Sign in</button>}</div>}
          <div className="storage-status"><ShieldCheck size={17}/><div><strong>{historyClient?(historyState.pending?'Syncing conversations…':historyState.loading?'Loading history…':historyState.unsaved.length?'Unsaved local conversation':'Private cloud history'):serverStatus.db?'Private cloud history':workspaceMode==='owner'?'Private session history':'Session-only history'}</strong><span>{historyClient?(historyState.error?'History sync needs attention':historyState.pending?'Saving to your account':historyState.loading?'Reading account history':historyState.unsaved.length?'Keep this tab open or copy your text':'Synced to your account'):serverStatus.db?'Neon connected':workspaceMode==='owner'?'Owner memory only':'Stored in this browser tab'}</span></div>{historyClient&&historyState.error&&<button className="icon-button" title={historyState.error} aria-label="Refresh conversation history" onClick={()=>void historyClient.refresh()}><RefreshCw size={15}/></button>}</div>
          </div>
          <button onClick={() => openKeys()} className="sidebar-settings" title="Connections" aria-label="Connections"><KeyRound size={16}/><span className="rail-label">Connections</span><span className={`status-dot ${hasAnyKey?'connected':''}`}/></button><a className="privacy-nav" title="Privacy &amp; API keys" aria-label="Privacy & API keys" href={workspaceHref('privacy')} onClick={event=>navigateAnchor(event,'privacy')} aria-current={tab==='privacy'?'page':undefined}><ShieldCheck className="privacy-shield" size={17}/><span className="rail-label">Privacy &amp; API keys</span><ArrowRight className="privacy-arrow" size={13}/></a>
        </div>
      </aside>
      <div className="megan-main" inert={modalOpen||(mobile&&sidebarOpen)}>
        <header className="topbar">
          <div className="topbar-left"><button type="button" className="icon-button desktop-sidebar-toggle" title={desktopSidebar.collapsed?'Expand sidebar':'Minimize sidebar'} aria-label={desktopSidebar.collapsed?'Expand sidebar':'Minimize sidebar'} aria-expanded={!desktopSidebar.collapsed} aria-controls="workspace-sidebar" onClick={()=>desktopSidebar.choose(!desktopSidebar.collapsed)}>{desktopSidebar.collapsed?<PanelLeftOpen size={20}/>:<PanelLeftClose size={20}/>}</button><button ref={menuTrigger} className="icon-button menu-button" aria-label="Open navigation" aria-controls="workspace-sidebar" aria-expanded={sidebarOpen} onClick={() => openNavigation()}><Menu size={22}/></button><div className="breadcrumb"><a href="/" className="mobile-brand" aria-label="Megan landing page">Megan.</a><span>Workspace</span><span className="crumb-slash">/</span><strong>{tabLabels[tab]}</strong></div></div>
          <div className="topbar-actions">{account?.configured&&!account.user&&<button className="secondary-button" onClick={()=>openAccount()}>Sign in</button>}<button ref={connectionTrigger} className="secondary-button connect-button" aria-label={hasAnyKey?'Connections':'Connect API key'} onClick={() => openKeys()}><span className={`status-dot ${hasAnyKey?'connected':''}`}/><KeyRound size={15}/><span>{hasAnyKey?'Connections':'Connect API key'}</span></button></div>
        </header>
        {notice && <div className="notice" role="status"><span>{notice}</span><button className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={16}/></button></div>}
        <div className="workspace-viewport" data-active-view={tab}>
        <WorkspacePane key="workspace-chat" view="workspace" active={tab==='workspace'} className={`workspace-chat-layout ${chatArtifact.open?'workspace-with-artifact':''}`}><div className="workspace-chat-pane">
          <div className="chat-toolbar"><div className="model-dropdown"><span className="model-icon"><Cpu size={19}/></span><div><label htmlFor="active-model">MODEL</label><select id="active-model" disabled={loading} value={activeModelId} onChange={e=>setActiveModelId(e.target.value)}>{modelOptions}</select></div><ChevronDown className="select-chevron" size={15}/></div><button className={`secondary-button system-button ${showSystem?'pressed':''}`} aria-expanded={showSystem} onClick={()=>setShowSystem(v=>!v)}><SlidersHorizontal size={16}/><span>Instructions</span></button></div>
          {showSystem && <div className="instruction-panel"><label htmlFor="system-prompt">Custom instructions</label><textarea id="system-prompt" value={systemPrompt} onChange={e=>setSystemPrompt(e.target.value)} rows={2} placeholder="Tell the model how to respond…" disabled={loading}/></div>}
          {activeProjectId&&<p className="composer-note">Project conversation · instructions saved with this thread</p>}
          {currentId&&<ConversationActions client={historyClient} id={currentId} disabled={loading||Boolean(historyClient?.isPending(currentId))} unsaved={!loading&&!historyClient?.isPending(currentId)&&historyState.unsaved.includes(currentId)} conflict={Boolean(historyState.conflicts?.includes(currentId))} openedRevision={localTasks[currentId]?.summary.revision} remoteRevision={historyState.items.find(c=>c.id===currentId)?.revision} snapshot={{id:currentId,title:localTasks[currentId]?.summary.title||historyState.items.find(c=>c.id===currentId)?.title||messages[0]?.content.slice(0,60)||'Conversation',modelId:localTasks[currentId]?.summary.modelId||activeModelId,systemPrompt,messages,projectId:activeProjectId,parentConversationId:localTasks[currentId]?.summary.parentConversationId}} onOpen={(id,discardLocalId)=>{if(discardLocalId)setLocalTasks(prev=>{const next={...prev};delete next[discardLocalId];return next});void openConversation(id)}} onRemote={replaceWithRemote} onNotice={setNotice}/>}
          <main className="chat-feed" ref={feedRef} onScroll={e=>{const el=e.currentTarget;followLatest.current=el.scrollHeight-el.clientHeight-el.scrollTop<96;}}>
            {!messages.length ? <div className="welcome">
              <div className="motion-hero">
                <div className="motion-copy">
                  <div className="hero-kicker"><span className="hero-kicker-icon"><BrandIcon/></span>Megan / AI workspace</div>
                  <h1>Think.<br/>And build.</h1>
                  <p>Chat with your choice of models, bring your documents, create artifacts and organize specialist workflows in one workspace.</p>
                  <div className="hero-actions"><button className="primary-button hero-start" onClick={() => inputRef.current?.focus()}>Start a conversation <ArrowRight size={17}/></button><button className="hero-link" onClick={() => setTab('models')}>Explore models <ArrowRight size={15}/></button></div>
                </div>
                <WorkspaceVisual/>
              </div>
              <div className="starter-label"><span>Start with a template</span><span>Six ways to get moving</span></div>
              <div className="starter-grid">{WORK_TEMPLATES.map((t,i)=>{const Icon=templateIcons[i];return <button key={t.id} className="starter-card" onClick={()=>startNewChat(t.system,t.prompt)}><span className="starter-icon"><Icon size={19}/></span><span className="starter-text"><strong>{t.title}</strong><small>{templateDetails[i]}</small></span><ArrowRight className="starter-arrow" size={16}/></button>})}</div>
            </div> : <div className="message-list">{messages.map((m,index)=><MessageRow key={m.id} m={m} accountId={skillAccountId} onProposal={openProposal} webSources={m.role==='assistant'&&messages[index-1]?.role==='user'?messages[index-1].context?.find(c=>c.kind==='web')?.text:undefined} copied={copiedId===m.id} copy={copy} hasArtifact={Boolean(chatArtifact.artifacts[m.id])} showArtifact={chatArtifact.show} active={m.id===messages.at(-1)?.id} busy={loading} onClarify={m.id===messages.at(-1)?.id&&!loading?(answers,roundIndex)=>void handleSend('clarify',{answers,roundIndex}):undefined} onDismiss={m.id===messages.at(-1)?.id&&!loading?dismissClarification:undefined} canRecover={m.id===messages.at(-1)?.id&&!loading&&!awaitingClarification&&!m.guestRecoveryUnavailable} onRecover={m.id===messages.at(-1)?.id&&(m.interruption||m.truncated)?handleSend:undefined}/>)}{loading&&<div className="thinking" role="status"><RefreshCw size={17} className="spin"/> {webSearching?'Searching public web sources…':<>{messages.at(-1)?.modelName || selected.name} is responding…{generationPart>1?` (part ${generationPart})`:''}</>}</div>}</div>}
          </main>
          <div className="composer-wrap"><div className="composer compact-composer">
              {stagedContext.length>0 && <div className="staged-context">
                <div className="staged-heading"><Paperclip size={15}/><strong>Attached context</strong><span>{stagedContext.reduce((n,c)=>n+c.text.length,0).toLocaleString()} characters</span></div>
                {stagedContext.map(c=><div className="context-row" key={c.title}><details><summary>{c.title} · {c.text.length.toLocaleString()} characters</summary>{c.kind==='web'?<WebSourceList text={c.text}/>:<pre>{c.text}</pre>}</details><button type="button" className="icon-button" aria-label={'Remove '+c.title} disabled={loading} onClick={()=>setStagedContext(old=>old.filter(item=>item.title!==c.title))}><X size={15}/></button></div>)}
                <p>Review these attachments. They are sent to {providerLabel(selected)} when you send, and to every verified free model in an Auto Router handoff. They stay attached to this task for Retry or Continue, not new messages. Signed-in history keeps the private attachment snapshot for recovery.</p>
              </div>}
              {webQueryOpen&&webWanted&&<section className="web-search-panel" aria-label="Public search query"><label>Public search query<input value={webQuery} maxLength={300} disabled={loading} onChange={e=>setWebQuery(e.target.value)} placeholder="Short public topic only"/></label><p>Only this query goes to Tavily. Your chat, attachments and skills are not sent.</p><button type="button" className="secondary-button" onClick={()=>{setWebQueryOpen(false);setWebQuery('')}}>Use message topic</button></section>}
              <ComposerPopover open={composerPanel==='tools'} id="composer-tools-popover" label="Chat tools" trigger={toolsTrigger} onClose={closeComposerPanel}>
                {toolPane==='menu'?<><button className="composer-menu-item" type="button" data-tools-first disabled={composerBlocked} onClick={()=>setToolPane('plugins')}><Plug size={18}/><span>Plugins</span><ArrowRight size={15}/></button><button className="composer-menu-item" type="button" disabled={composerBlocked} onClick={()=>setToolPane('connectors')}><Link2 size={18}/><span>Connected apps &amp; MCP</span><ArrowRight size={15}/></button><button className="composer-menu-item" type="button" disabled={composerBlocked} onClick={()=>{closeComposerPanel();selectTab('skills')}}><BookOpen size={18}/><span>Manage skills</span><small>Type / in chat</small></button><div><label>Web search mode</label><div className="composer-menu-radio" role="group" aria-label="Web search mode">{(['auto','on','off'] as const).map(mode=><button key={mode} type="button" aria-pressed={webPreference===mode} disabled={composerBlocked} onClick={()=>{setWebPreference(mode);if(mode==='off'){setWebQueryOpen(false);setWebQuery('')}}}>{mode==='auto'?'Auto':mode==='on'?'On':'Off'}</button>)}</div></div>{webWanted&&<button type="button" className="composer-menu-item" aria-label="Edit public search query" disabled={composerBlocked} onClick={()=>{setWebQueryOpen(true);closeComposerPanel()}}><Search size={16}/><span>Edit public search query</span></button>}<details className="composer-routing-disclosure"><summary>Automatic tools · {skillAccountId&&autoToolsEnabled?'Auto':'Manual'}</summary><div className="composer-menu-radio" role="group" aria-label="Automatic tool mode"><button type="button" aria-pressed={Boolean(skillAccountId&&autoToolsEnabled)} disabled={!skillAccountId||composerBlocked} onClick={()=>setAutoToolsEnabled(true)}>Auto</button><button type="button" aria-pressed={!skillAccountId||!autoToolsEnabled} disabled={!skillAccountId||composerBlocked} onClick={()=>setAutoToolsEnabled(false)}>Manual</button></div><p>{skillAccountId?'Auto can use installed local tools and propose connected reads on compatible verified free models. Every external read needs explicit approval; reviewed results may be attached or explicitly continued. Manual turns off automatic calls; manual tools remain available.':'Sign in to use automatic installed tools.'}</p></details><details className="composer-routing-disclosure"><summary>Response routing &amp; quotas</summary><p>AI can make mistakes. Verify important answers. Auto Router chooses a verified free model, or runs your selected free model first. Unfinished replies hand off to eligible free models. Account quotas still apply. Stop at any time.</p></details></>:<><button className="composer-menu-item" type="button" data-tools-back onClick={()=>{setApprovalProposal(undefined);setToolPane('menu');requestAnimationFrame(()=>document.querySelector<HTMLElement>('#composer-tools-popover [data-tools-first]')?.focus({preventScroll:true}))}}><ArrowLeft size={16}/><span>All chat tools</span></button>{toolPane==='plugins'?<PluginsPanel compact embedded key={'plugins-'+(skillAccountId??'guest')+'-'+proposalVersion} proposal={approvalProposal?.kind==='mcp'?approvalProposal:undefined} onContinue={canContinueReviewed?continueReviewedResult:undefined} accountId={skillAccountId} accountLoaded={Boolean(account)} onSignIn={openAccount} onNavigate={id=>{closeComposerPanel();selectTab(id)}} onStage={(...args)=>{const staged=stageContext(...args);if(staged){if(approvalProposal)setInput(old=>old.trim()?old:'Use the reviewed tool result to continue my previous request.');closeComposerPanel();}return staged}} disabled={loading||awaitingClarification||skillSelecting||webSearching}/>:<ConnectorChatTools embedded key={(skillAccountId??'guest')+'-'+proposalVersion} proposal={approvalProposal&&approvalProposal.kind!=='mcp'?approvalProposal:undefined} onContinue={canContinueReviewed?continueReviewedResult:undefined} accountId={skillAccountId??null} disabled={loading||awaitingClarification||skillSelecting||webSearching} onStage={context=>{try{setStagedContext(contextForTask([...stagedContext.filter(c=>c.title!==context.title),context],false)??[]);if(approvalProposal)setInput(old=>old.trim()?old:'Use the reviewed tool result to continue my previous request.');closeComposerPanel();requestAnimationFrame(()=>inputRef.current?.focus());return true}catch(e){setNotice(e instanceof Error?e.message:'Attachment limit reached');return false}}}/>}</>}
              </ComposerPopover>
              <ComposerPopover open={composerPanel==='voice'} id="composer-voice-popover" label="Voice controls" trigger={voiceTrigger} onClose={closeComposerPanel} keepMounted><VoiceControls panelOpen={composerPanel==='voice'} disabled={composerPanel!=='voice'||tab!=='workspace'||skillSelecting||modalOpen||(mobile&&sidebarOpen)} busy={loading||webSearching} canSend={!loading&&!skillSelecting&&!awaitingClarification} draft={input} onSend={()=>handleSend()} onStopResponse={()=>chatAbort.current?.abort()} accountScope={account?.user?.id??'guest'} conversationScope={currentId} navigationScope={navigationRequest.current} onTranscript={text=>{setInput(old=>(old+(old.trim()?' ':'')+text).slice(0,30000));setSlashDismissed(false)}} reply={messages.at(-1)?.role==='assistant'?{id:messages.at(-1)!.id,content:messages.at(-1)!.content,ready:!loading&&!messages.at(-1)!.error&&!messages.at(-1)!.interruption&&!messages.at(-1)!.truncated&&!awaitingClarification}:undefined}/></ComposerPopover>
              <div className="composer-main-row"><button type="button" ref={toolsTrigger} className="composer-icon composer-tools-button" aria-label="Chat tools" title="Chat tools" aria-expanded={composerPanel==='tools'} aria-haspopup="dialog" aria-controls="composer-tools-popover" disabled={composerBlocked} onClick={()=>{setApprovalProposal(undefined);setReviewOrigin(composerPanel==='tools'?null:captureReviewOrigin({...reviewScope.current,navigation:navigationRequest.current}));setToolPane('menu');setComposerPanel(p=>p==='tools'?null:'tools');setSlashDismissed(true)}}><Plus size={23}/></button>
              <textarea ref={inputRef} aria-label="Message Megan" readOnly={skillSelecting||webSearching} value={input} onChange={e=>{setInput(e.target.value);setSlashDismissed(false)}} onKeyDown={handleComposerKey} rows={1} enterKeyHint="send" placeholder="Ask Megan…" maxLength={30000}/><button type="button" className="composer-icon composer-search-status" aria-label="Search web" aria-describedby="composer-search-description" aria-pressed={webWanted} data-search-active={webWanted} title={webPreference==='auto'?'Automatic web search':'Web search '+webPreference} disabled={composerBlocked} onClick={()=>{setWebPreference(webWanted?'off':'on');if(webWanted){setWebQueryOpen(false);setWebQuery('')}}}><Globe size={20}/><span className="composer-search-badge" aria-hidden="true">{webPreference==='auto'?'A':webPreference==='on'?'✓':'×'}</span></button><span id="composer-search-description" className="sr-only">Web search mode: {webPreference}. {webWanted?'Enabled for this message.':'Not currently enabled.'} Change Auto, On or Off in Chat tools.</span><button type="button" ref={voiceTrigger} className="composer-icon composer-voice-button" aria-label="Voice controls" title="Voice controls" aria-haspopup="dialog" aria-controls="composer-voice-popover" aria-expanded={composerPanel==='voice'} disabled={skillSelecting||modalOpen} onClick={()=>{setReviewOrigin(null);setApprovalProposal(undefined);setComposerPanel(p=>p==='voice'?null:'voice');setToolPane('menu');setSlashDismissed(true)}}><AudioLines size={22}/></button>{loading?<button className="send-button" onClick={()=>chatAbort.current?.abort()} aria-label="Stop response"><Square size={17}/></button>:<button className="send-button" disabled={!input.trim()||skillSelecting||awaitingClarification} onClick={()=>void handleSend()} aria-label="Send message"><ArrowUp size={22}/></button>}</div>{slashOpen&&!loading&&<div className="skill-slash" aria-label="Skill commands"><small>{!skillAccountId?'Sign in to access your saved skills':skillSelecting?'Attaching skill…':skillListStatus==='loading'?'Loading skills…':skillListStatus==='error'?'Could not load your skills. Try again.':'Select a skill · ↑ ↓ Enter · Esc to close'}</small>{skillAccountId&&slashMatches.map((s,i)=><button key={s.slug} type="button" disabled={skillSelecting} className={i===slashIndex?'active':''} onMouseEnter={()=>setSlashIndex(i)} onClick={()=>void selectSlashSkill(s.slug)}><BookOpen size={16}/><strong>{s.name}</strong><span>/{s.slug}</span></button>)}{!skillAccountId?<button type="button" onClick={()=>openAccount()}>Sign in</button>:skillListStatus==='ready'&&!slashMatches.length?<button type="button" onClick={()=>selectTab('skills')}>No matching skill · Manage skills <ArrowRight size={15}/></button>:null}</div>}{workspaceMode==='owner'&&<MacroSkillMatches task={input} enabled/>}<div className="composer-meta"><span className="tiny-dot"/><span>{providerLabel(selected)} · {selected.context} context</span></div></div><p className="composer-note"><span className="composer-note-full">AI can make mistakes. Verify important answers. Auto Router chooses a verified free model, or runs your selected free model first. Unfinished replies hand off to eligible free models. Account quotas still apply. Stop at any time.</span><span className="composer-note-compact">AI can make mistakes. Verify important answers.</span></p></div>
        </div>{chatArtifact.open&&<div className="workspace-artifact-pane"><ChatArtifactPanel key={chatArtifact.open.id} accountId={skillAccountId} value={chatArtifact.open.value} versions={messages.find(m=>m.id===chatArtifact.open?.id)?.artifactVersions} onSaveVersion={source=>saveArtifactVersion(chatArtifact.open!.id,source)} onClose={()=>{chatArtifact.close();requestAnimationFrame(()=>inputRef.current?.focus())}}/></div>}</WorkspacePane>
        {tab === 'compare' && <WorkspacePane key="page-compare" view="compare" active><main className="section-view">
          <div className="view-intro"><div className="eyebrow"><span/> SIDE BY SIDE</div><h1>Two perspectives. One prompt.</h1><p>Compare the same request across two models and see the differences.</p></div>
          <div className="compare-grid">{[{label:'Model A',id:compareA,set:setCompareA,out:cmpOutA},{label:'Model B',id:compareB,set:setCompareB,out:cmpOutB}].map(pane=><section key={pane.label} className="compare-panel"><div className="compare-select"><label>{pane.label}</label><select aria-label={pane.label} value={pane.id} disabled={cmpLoading} onChange={e=>pane.set(e.target.value)}>{modelOptions}</select></div><div className="compare-output"><div className="model-meta"><span>{providerLabel(getModel(pane.id))}</span>{pane.out.latency!==undefined&&<span>{pane.out.latency}s</span>}</div>{pane.out.error?<p className="error-text">{pane.out.text}</p>:<ChatMarkdown content={pane.out.text||'The response will appear here.'}/>}{pane.out.text&&!pane.out.error&&!cmpLoading&&<button className="copy-button" onClick={()=>copy(pane.out.text,pane.label)}>{copiedId===pane.label?<Check size={14}/>:<Copy size={14}/>} Copy</button>}</div></section>)}</div>
          <div className="compare-composer"><textarea aria-label="Comparison prompt" placeholder="Enter a prompt to run on both models…" rows={3} value={cmpInput} onChange={e=>setCmpInput(e.target.value)} maxLength={30000}/><button className="primary-button" disabled={cmpLoading||!cmpInput.trim()} onClick={handleCompare}>{cmpLoading?<RefreshCw className="spin" size={17}/>:<Columns2 size={17}/>} {cmpLoading?'Running both…':'Run both'}</button></div>
        </main></WorkspacePane>}
        {tab === 'projects' && <WorkspacePane key="page-projects" view="projects" active><ProjectsPanel key={'projects-'+(skillAccountId??'guest')} accountId={skillAccountId} onSignIn={()=>openAccount()} conversations={allTasks} onOpenConversation={id=>void openConversation(id)} onStartProject={(id,refs)=>{if(!loading)startNewChat(refs.find(c=>c.kind==='skill')?.text||'','',id)}} onMoveConversation={(id,projectId)=>void moveConversation(id,projectId)} onStage={(refs,projectId)=>{if(loading||chatAbort.current)return false;if(projectId&&currentId&&activeProjectId!==projectId){setNotice('Open or start a conversation in this project before staging its private context.');return false;}try{const next=contextForTask([...stagedContext.filter(c=>!refs.some(r=>r.title===c.title)),...refs],false);setStagedContext(next??[]);if(projectId&&!currentId)setActiveProjectId(projectId);setTab('workspace');setSidebarOpen(false);setNotice('Project context staged. Review before sending.');return true}catch(e){setNotice(e instanceof Error?e.message:'Too many attachments.');return false}}}/></WorkspacePane>}
        {tab === 'plugins' && <WorkspacePane key="page-plugins" view="plugins" active><PluginsPanel key={'plugin-library-'+(skillAccountId??'guest')} accountId={skillAccountId} accountLoaded={Boolean(account)} onSignIn={openAccount} onNavigate={selectTab} onStage={stageContext} disabled={loading||awaitingClarification}/></WorkspacePane>}
        {tab === 'skills' && <WorkspacePane key="page-skills" view="skills" active><SkillsPanel key={'skills-'+(skillAccountId??'guest')} accountId={skillAccountId} onSignIn={()=>openAccount()} onUse={useSkill} onChanged={()=>setSkillVersion(v=>v+1)}/></WorkspacePane>}
        {tab === 'knowledge' && <WorkspacePane key="page-knowledge" view="knowledge" active><KnowledgePanel onUseContext={text => stageContext('Knowledge excerpts',text)} onUseCreativeContext={text=>stageContext('Creative Team Library',text)}/></WorkspacePane>}
        {(executionVisited||tab==='execution') && <WorkspacePane key={'execution-'+(skillAccountId??'guest')} view="execution" active={tab==='execution'}><main className="section-view phase-panel"><ExecutionPanel onUseInChat={text=>stageContext('Artifact excerpt',text)}/></main></WorkspacePane>}
        {(agentsVisited||tab==='agents') && <WorkspacePane key={'agents-'+(skillAccountId??'guest')} view="agents" active={tab==='agents'}><main className="section-view phase-panel"><AgentsPanel active={tab==='agents'} sessionPersistence={workspaceMode==='byok'&&Boolean(account)&&!account?.user} accountId={account?.user?.id} storedModelKey={storedOr}/></main></WorkspacePane>}
        <WorkspaceTools key={'workspace-tools-'+(account?.user?.id??(account?'guest':'pending'))} shell={toolShell}/>
        {tab === 'models' && <WorkspacePane key="page-models" view="models" active><main className="section-view model-library">
          <div className="view-intro directory-header"><div><div className="eyebrow"><span/> EXPLORE THE STACK</div><h1>Find your next model.</h1><p>Refresh OpenRouter’s verified free text catalog. Google models are curated and access depends on your own key and billing settings.</p></div><button className="secondary-button" disabled={syncing} onClick={syncModels}><RefreshCw size={16} className={syncing?'spin':''}/> {syncing?'Refreshing…':'Refresh catalog'}</button></div>
          <div className="directory-controls"><div className="filter-tabs">{(['all','google','openrouter','vision','coding'] as const).map(f=><button key={f} onClick={()=>setFilter(f)} aria-pressed={filter===f} className={filter===f?'chosen':''}>{f==='all'?'All models':f==='vision'?'Vision models':f==='coding'?'Coding':f==='google'?'Google':'OpenRouter'}</button>)}</div><label className="search-control"><Search size={16}/><input aria-label="Search models" placeholder="Search model name…" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
          <div className="results-label">{filteredModels.length} models <span>· {catalogSource==='live-openrouter'?'Live OpenRouter catalog; Google entries unverified':'Curated entries — availability unverified'} · Text chat</span></div>
          <div className="model-grid">{filteredModels.map(m=><article className="model-card" key={m.id}><div className="model-card-top"><span className="model-icon"><Cpu size={20}/></span><span className="provider-tag">{providerLabel(m)}</span></div><h2>{m.name}</h2><span className="model-id">{m.id}</span><p>{m.desc}</p><div className="model-tags"><span>{m.context} context</span>{m.coding&&<span>Coding</span>}{m.vision&&<span>Vision-capable</span>}</div><button disabled={loading} className="secondary-button" onClick={()=>{setActiveModelId(m.id);setTab('workspace')}}>Use model <ArrowRight size={15}/></button></article>)}</div>{!filteredModels.length&&<p className="history-empty">No matching models. Try another search.</p>}
        </main></WorkspacePane>}
        </div>
      </div>
      {modalOpen&&<div ref={modalHost} tabIndex={-1} style={{position:"absolute",width:0,height:0}}>
      {showAccount&&<AccountDialog close={()=>setShowAccount(false)}/>}
      {showKeys&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setShowKeys(false)}}><section className="key-modal" role="dialog" aria-modal="true" aria-labelledby="connections-title"><div className="modal-heading"><span className="model-icon"><KeyRound size={22}/></span><button className="icon-button" aria-label="Close connections" onClick={()=>setShowKeys(false)}><X size={20}/></button></div><h2 id="connections-title">Connect your models</h2><p>Use your own provider API keys. {account?.user?"You can save keys encrypted to your account, or keep them only in this tab.":"Keys stay in memory for this page session unless you sign in and explicitly save them."}</p>{account?.configured&&!account.user&&<button className="secondary-button" onClick={()=>{setShowKeys(false);openAccount()}}>Sign in to sync keys</button>}<label htmlFor="or-key">OpenRouter {serverStatus.or&&<small>Private server key available</small>}{storedOr&&<small>Saved in your account</small>}</label><input id="or-key" autoComplete="off" type="password" placeholder="sk-or-v1-…" value={draftOrKey} onChange={e=>setDraftOrKey(e.target.value)}/><label htmlFor="google-key">Google AI Studio {serverStatus.google&&<small>Private server key available</small>}{storedGoogle&&<small>Saved in your account</small>}</label><input id="google-key" autoComplete="off" type="password" placeholder="AQ.… or AIza…" maxLength={MAX_PROVIDER_KEY_LENGTH} value={draftGoogleKey} onChange={e=>setDraftGoogleKey(e.target.value)}/><label htmlFor="tavily-key">Tavily Web Search {storedWeb&&<small>Saved in your account</small>}</label><input id="tavily-key" autoComplete="off" type="password" spellCheck={false} maxLength={255} placeholder="tvly-…" value={draftWebKey} onChange={e=>{setDraftWebKey(e.target.value);setDraftWebConfirmed(false)}}/><p className="web-source-meta"><a href="https://app.tavily.com/" target="_blank" rel="noreferrer noopener">Get a free Tavily key <ArrowUpRight size={12}/></a>. Megan searches public topics automatically when needed; one basic search per task, 1 credit. Only the public query is sent.</p><label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={draftWebConfirmed||(!draftWebKey&&storedWeb)} disabled={!draftWebKey&&storedWeb} onChange={e=>setDraftWebConfirmed(e.target.checked)}/><span>My Tavily account is on the free Researcher plan with pay-as-you-go disabled.</span></label>{account?.user&&<><label htmlFor="cf-account-id">Cloudflare Workers AI account ID {storedCf&&<small>Saved in your account</small>}</label><input id="cf-account-id" autoComplete="off" spellCheck={false} value={draftCfId} maxLength={32} placeholder="32-character account ID" onChange={e=>setDraftCfId(e.target.value)}/><label htmlFor="cf-api-token">Cloudflare Workers AI token</label><input id="cf-api-token" type="password" autoComplete="off" spellCheck={false} value={draftCfToken} maxLength={200} placeholder="Scoped Workers AI token" onChange={e=>setDraftCfToken(e.target.value)}/><p className="web-source-meta">Image Studio uses this saved connection only when you generate after confirming Workers Free plan and remaining allowance. Both fields are encrypted together.</p><label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={syncKeys} disabled={keySaving||account.vaultAvailable===false} onChange={e=>setSyncKeys(e.target.checked)}/><span>Save new keys to my account for all my devices. Empty fields leave already-saved keys unchanged.</span></label><div className="modal-buttons">{storedOr&&<button className="secondary-button" disabled={keySaving} onClick={()=>removeSavedKey('openrouter')}>Remove saved OpenRouter key</button>}{storedGoogle&&<button className="secondary-button" disabled={keySaving} onClick={()=>removeSavedKey('google')}>Remove saved Google key</button>}{storedWeb&&<button className="secondary-button" disabled={keySaving} onClick={()=>removeSavedKey('tavily')}>Remove saved Tavily key</button>}{storedCf&&<button className="secondary-button" disabled={keySaving} onClick={()=>removeSavedKey('cloudflare')}>Remove saved Cloudflare connection</button>}</div></>}<label className="mt-3 mb-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={allowGoogle} onChange={e=>setAllowGoogle(e.target.checked)}/><span>I understand Google usage depends on my project’s quotas and may incur charges if billing is enabled. Google will never be an automatic fallback.</span></label><div className="modal-help"><ShieldCheck size={18}/><span>Check each provider’s current free quotas and billing settings before sending prompts. Never share API keys in chat.</span></div><div>{keyError&&<p role="alert">{keyError}</p>}</div><div className="modal-buttons"><button className="secondary-button" onClick={()=>setShowKeys(false)}>Close</button><button className="primary-button" disabled={keySaving} onClick={saveKeys}>Apply connections <ArrowRight size={15}/></button></div></section></div>}
      </div>}
    </div></WorkspaceToolShellContext.Provider>
  );
}
