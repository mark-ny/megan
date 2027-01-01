'use client';
import {Check,Clock,Plug,ShieldCheck,X,AlertCircle} from 'lucide-react';
import type {ToolActivity,ToolProposal} from '@/lib/intelligence/tool-activity';
import {CONNECTOR_LABELS} from '@/lib/connectors/tool-context';
import './ToolActivityFeed.css';
const labels:Record<ToolActivity['name'],string>={calculate:'Calculator',format_json:'JSON Toolkit',request_docs_read:'Developer Docs MCP',request_mcp_read:'Third-party MCP',request_connector_read:'Connected app'};
const statusLabels:Record<ToolActivity['status'],string>={running:'Started',completed:'Completed',failed:'Failed','approval-required':'Approval required',unavailable:'Unavailable'};
export default function ToolActivityFeed({events,busy,canApprove,onProposal}:{events:ToolActivity[];busy:boolean;canApprove:boolean;onProposal?:(p:ToolProposal)=>void}){
 if(!events.length)return null;
 return <section className="chat-tool-activity" aria-label="Tool activity"><header><Plug size={14}/><strong>Tool activity</strong></header><ul>{events.map((event,i)=>{
  const {status,proposal}=event;
  const laterCompletion=events.slice(i+1).some(e=>e.name===event.name&&e.status!=='running');
  const Icon=status==='completed'?Check:status==='failed'?X:status==='approval-required'?ShieldCheck:status==='unavailable'?AlertCircle:Clock;
  return <li key={i} data-tool-status={status}><div className="chat-tool-status"><Icon size={14}/><strong>{labels[event.name]}</strong><span>{status==='running'&&!busy&&!laterCompletion?'Started · no completion recorded':statusLabels[status]}</span></div>
   <p>{event.summary}</p>
   {proposal&&<div className="chat-tool-approval"><p><strong>{proposal.kind==='docs'?proposal.tool==='search_openai_docs'?'Public search query':'Official documentation URL':proposal.kind==='connector'?CONNECTOR_LABELS[proposal.connector]+' read':proposal.pluginId+' / '+proposal.serverId}</strong></p><p>{proposal.kind==='mcp'?proposal.intent:proposal.query}</p><small>Not executed automatically. Open the read workflow, review the request and approve it explicitly. Results must be reviewed before attaching to chat.</small><button type="button" className="secondary-button" disabled={!canApprove||busy} onClick={()=>onProposal?.(proposal)}>{proposal.kind==='docs'?'Review docs read':proposal.kind==='connector'?'Review connector read':'Review MCP request'}</button></div>}
  </li>;
 })}</ul></section>;
}
