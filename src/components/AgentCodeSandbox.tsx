'use client';
import {useMemo,useState} from 'react';
import {readFencedCode} from '@/lib/execution/chat-artifact';
import {SANDBOX_LIMITS} from '@/lib/execution/sandbox';
import ManagedSandboxRunner from './ManagedSandboxRunner';
/** Render only for a completed, non-truncated agent draft. No automatic execution. */
export default function AgentCodeSandbox({draft,completed}:{draft:string;completed:boolean}){
 const [review,setReview]=useState(false);
 const artifact=useMemo(()=>{if(!completed)return null;const code=readFencedCode(draft).filter(b=>['python','py','javascript','js','node'].includes(b.kind));if(code.length!==1||!code[0].source.trim()||new TextEncoder().encode(code[0].source).byteLength>SANDBOX_LIMITS.sourceBytes)return null;return{title:'Agent code draft',kind:code[0].kind==='python'||code[0].kind==='py'?'python' as const:'javascript' as const,source:code[0].source};},[draft,completed]);
 if(!artifact)return null;
 return <section style={{border:'1px solid var(--line)',borderRadius:12,padding:12,marginTop:12,minWidth:0}} aria-label="Review agent code sandbox"><button type="button" aria-expanded={review} onClick={()=>setReview(r=>!r)}>{review?'Hide exact code review':'Review code for sandbox execution'}</button>{review&&<><p>Inspect this exact agent-generated source before approving execution. Remove private data or credentials in the Artifacts editor instead of running them here.</p><pre style={{maxHeight:240,overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:12}}>{artifact.source}</pre><ManagedSandboxRunner key={artifact.source} artifact={artifact}/></>}</section>;
}
