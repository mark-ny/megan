'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatArtifact } from '@/lib/execution/chat-artifact';
type Message = {id:string;role:string;content:string;error?:boolean;interruption?:string;truncated?:boolean};
type Entry={content:string;result:ChatArtifact|null};
type OpenArtifact={id:string;value:ChatArtifact};

/** Only inspect completed responses; the heavy parser is loaded on demand. */
export function useChatArtifact(messages:Message[], loading:boolean, enabled:boolean, conversationId:string|null) {
  const cache=useRef(new Map<string,Entry>());
  const seen=useRef(new Set<string>());
  const [artifacts,setArtifacts]=useState<Record<string,ChatArtifact>>({});
  const [open,setOpen]=useState<OpenArtifact|null>(null);
  const currentRef=useRef(conversationId);
  useEffect(()=>{
    if(currentRef.current!==conversationId){
      currentRef.current=conversationId;
      setOpen(null);setArtifacts({});
    }
  },[conversationId]);
  useEffect(()=>{
    if(!enabled||loading)return;
    let cancelled=false;
    const candidates=messages.filter(m=>m.role==='assistant'&&!m.error&&!m.interruption&&!m.truncated&&m.content).slice(-50);
    const latest=messages.at(-1);
    async function inspect(){
      const next:Record<string,ChatArtifact>={};
      const missing=candidates.filter(m=>cache.current.get(m.id)?.content!==m.content);
      if(missing.some(m=>/(?:`{3,}|~{3,})\s*(?:html?|css)\b/i.test(m.content))) {
        const {chatArtifact}=await import('@/lib/execution/chat-artifact');
        if(cancelled)return;
        for(const m of missing)cache.current.set(m.id,{content:m.content,result:chatArtifact(m.content)});
      } else for(const m of missing)cache.current.set(m.id,{content:m.content,result:null});
      if(cancelled)return;
      for(const m of candidates){const value=cache.current.get(m.id)?.result;if(value)next[m.id]=value;}
      setArtifacts(next);
      // Closing a preview is respected even on revisiting the same conversation.
      // A partial message may later be completed in place. Mark it seen only
      // once a valid preview actually opens; never reopen a dismissed preview.
      if(latest?.role==='assistant'&&next[latest.id]&&!seen.current.has(latest.id)){
        seen.current.add(latest.id);
        setOpen({id:latest.id,value:next[latest.id]});
      }
      while(cache.current.size>100)cache.current.delete(cache.current.keys().next().value!);
      // Seen IDs are tiny; bound lifetime without retaining unlimited history.
      while(seen.current.size>1000)seen.current.delete(seen.current.values().next().value!);
    }
    void inspect().catch(()=>{ /* a preview error must not interrupt chat */ });
    return ()=>{cancelled=true;};
  },[messages,loading,enabled,conversationId]);
  const show=useCallback((id:string)=>{
    const value=cache.current.get(id)?.result;
    if(value){seen.current.add(id);setOpen({id,value});}
  },[]);
  const close=useCallback(()=>setOpen(null),[]);
  // Avoid displaying previous conversation artifacts in the transient render
  // between switching conversations and effects clearing their state.
  return {artifacts: currentRef.current===conversationId?artifacts:{},open:currentRef.current===conversationId?open:null,show,close};
}
