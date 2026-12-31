'use client';
import {useEffect,useRef} from 'react';

type Reload=(showError?:boolean)=>Promise<unknown>;
type Pending={current:Promise<unknown>|null};
type Visibility={readonly hidden:boolean;addEventListener:(type:'visibilitychange',listener:()=>void)=>void;removeEventListener:(type:'visibilitychange',listener:()=>void)=>void};
type Timer=ReturnType<typeof setTimeout>;
type Clock={set:(fn:()=>void,ms:number)=>Timer;clear:(timer:Timer)=>void};
const realClock:Clock={set:(fn,ms)=>setTimeout(fn,ms),clear:timer=>clearTimeout(timer)};

/** Lifecycle controller for read-only UI metadata, with no global cache.
 * A caller uses its own account-scoped pending ref between pane activations. */
export function startVisiblePolling(visibility:Visibility, intervalMs:number, reload:Reload, pending:Pending, clock:Clock=realClock){
 let cancelled=false,waiting=false;
 let timer:Timer|undefined;
 const clear=()=>{if(timer!==undefined){clock.clear(timer);timer=undefined;}};
 const schedule=()=>{clear();if(!cancelled&&!visibility.hidden)timer=clock.set(()=>void poll(false),intervalMs);};
 async function poll(showError:boolean){
  if(cancelled||visibility.hidden)return;
  // Never overlap a slow metadata read, including one from the previous
  // activation. A completed read updates its own mounted account only.
  const existing=pending.current;
  if(existing){
   if(waiting)return;
   waiting=true;
   try{await existing}catch{/* reload handles its own error */}
   finally{waiting=false;schedule();}
   return;
  }
  const request=Promise.resolve().then(()=>cancelled||visibility.hidden?undefined:reload(showError));
  pending.current=request;
  try{await request}catch{/* reload handles its own error */}
  finally{if(pending.current===request)pending.current=null;schedule();}
 }
 const onVisibility=()=>{clear();if(!visibility.hidden)void poll(true);};
 onVisibility();
 visibility.addEventListener('visibilitychange',onVisibility);
 return()=>{cancelled=true;clear();visibility.removeEventListener('visibilitychange',onVisibility)};
}

/** Poll UI metadata only while the pane and browser are visible. An explicit
 * user-started job is not governed by this hook; callers retain their state,
 * manual refresh actions, requests and run loops when the pane is hidden. */
export function useVisiblePolling(active:boolean, intervalMs:number, reload:Reload){
 const pending=useRef<Promise<unknown>|null>(null);
 useEffect(()=>{if(active)return startVisiblePolling(document,intervalMs,reload,pending);},[active,intervalMs,reload]);
}
