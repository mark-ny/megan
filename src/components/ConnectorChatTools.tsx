'use client';
import {WorkspaceToolLink,useWorkspaceToolShell} from '@/components/WorkspaceToolShell';
import {useEffect,useRef,useState} from 'react';
import {Link2} from 'lucide-react';
import type {ToolProposal} from '@/lib/intelligence/tool-activity';
import type {ChatContext} from '@/lib/intelligence/task-context';
import type {Connector,Item} from '@/lib/connectors/protocol';
import {CONNECTOR_LABELS,connectorContext,mcpContext} from '@/lib/connectors/tool-context';
type Tool='search_openai_docs'|'fetch_openai_doc'|Connector;
type Status={signedIn:boolean;accountId:string|null;connected:Connector[]};
type Props={accountId:string|null;disabled?:boolean;embedded?:boolean;proposal?:Extract<ToolProposal,{kind:'docs'}>;onStage:(context:ChatContext)=>boolean};
export default function ConnectorChatTools({accountId,disabled,embedded=false,proposal,onStage}:Props){
 const [open,setOpen]=useState(false),[status,setStatus]=useState<Status|null>(null),[tool,setTool]=useState<Tool>('search_openai_docs'),[query,setQuery]=useState(''),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<ChatContext|null>(null);
 const request=useRef<AbortController|null>(null);
 const statusRequest=useRef<AbortController|null>(null);
 const mcp=tool==='search_openai_docs'||tool==='fetch_openai_doc';
 async function loadStatus(){setError('');setStatus(null);if(!accountId)return;const c=new AbortController();statusRequest.current?.abort();statusRequest.current=c;try{const r=await fetch('/api/connectors',{cache:'no-store',signal:c.signal});if(!r.ok)throw Error('Could not load connected apps.');const s:Status=await r.json();if(s.accountId!==accountId)throw Error('Your sign-in changed. Refresh Megan.');if(!c.signal.aborted)setStatus(s)}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Unable to load connected apps.')}}
 useEffect(()=>{request.current?.abort();statusRequest.current?.abort();setOpen(embedded);setResult(null);setQuery(proposal?.query??'');setTool(proposal?.tool??'search_openai_docs');setApproved(false);setStatus(null);setBusy(false);if(embedded)void loadStatus();return()=>{request.current?.abort();statusRequest.current?.abort()}},[accountId,embedded,proposal]);
 async function toggle(){if(open){request.current?.abort();statusRequest.current?.abort();setOpen(false);setResult(null);setApproved(false);setBusy(false);return;}setOpen(true);void loadStatus();}
 async function run(){if(!accountId||!approved||busy||disabled||!status||(!mcp&&!status.connected.includes(tool)))return;const c=new AbortController();request.current?.abort();request.current=c;setResult(null);setBusy(true);setError('');
 try{const body=mcp?{action:'mcp-call',server:'openai-docs',tool,query,approved:true}:{action:'tool-read',connector:tool,query,approved:true};
 const r=await fetch('/api/connectors',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,expectedAccountId:accountId}),signal:c.signal,cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error||'Read failed.');if(c.signal.aborted)return;
 setResult(mcp?mcpContext(d.document):connectorContext(tool,d.items as Item[]));}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Connector read failed.')}finally{if(!c.signal.aborted)setBusy(false);setApproved(false)}
 }
 return <div className="connector-chat-tools">{!embedded&&<button className="secondary-button" type="button" onClick={()=>void toggle()} aria-expanded={open} disabled={disabled}><Link2 size={14}/> Connected apps &amp; MCP</button>}{(open||embedded)&&<div style={{padding:'12px',border:'1px solid var(--line)',borderRadius:12,margin:'8px 0',display:'grid',gap:8}}>
 {proposal&&<p><strong>Model-proposed documentation read</strong> · Review the prefilled request below. No external read has occurred.</p>}{!accountId?<p>Sign in to use connector tools and the public documentation MCP.</p>:<><label>Read-only tool <select value={tool} disabled={busy} onChange={e=>{setTool(e.target.value as Tool);setQuery('');setApproved(false);setResult(null)}}>{status?.connected?.map(c=><option value={c} key={c}>{CONNECTOR_LABELS[c]}</option>)}<option value="search_openai_docs">OpenAI Docs MCP: search</option><option value="fetch_openai_doc">OpenAI Docs MCP: fetch page</option></select></label>
 <label>{tool==='fetch_openai_doc'?'Official docs URL':'Query'} <input value={query} maxLength={mcp?500:200} disabled={busy} onChange={e=>{setQuery(e.target.value);setApproved(false);setResult(null)}} placeholder={tool==='fetch_openai_doc'?'https://developers.openai.com/...':'Enter a keyword'}/></label>
 <label><input type="checkbox" checked={approved} disabled={busy} onChange={e=>setApproved(e.target.checked)}/> I approve this specific read. {mcp?'The public MCP server receives only this query or URL; do not include private information.':'The selected app receives this query and uses your saved access token.'}</label>
 <button className="secondary-button" type="button" disabled={!status||busy||!approved||disabled||(mcp&&!query.trim())} onClick={()=>void run()}>{busy?'Reading…':'Run approved read'}</button>
 {result&&<><strong>Review result before sending to an AI model</strong><pre style={{whiteSpace:'pre-wrap',maxHeight:220,overflow:'auto',overflowWrap:'anywhere'}}>{result.text}</pre><button className="secondary-button" type="button" disabled={disabled} onClick={()=>{if(onStage(result)){setResult(null);setOpen(false)}}}>Attach reviewed result to this message</button></>}
 </>}
 {error&&<p role="alert">{error}</p>}<WorkspaceToolLink href="/connectors">Manage connections and permissions</WorkspaceToolLink></div>}</div>
}
