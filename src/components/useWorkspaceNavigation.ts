'use client';
import {useCallback,useEffect,useState} from 'react';
import {viewFromQuery,workspaceHref,type WorkspaceView} from '@/lib/workspace-navigation';
/** Native same-document history, not Next route transitions that remount active chat. */
export function useWorkspaceNavigation(){
 const [view,setView]=useState<WorkspaceView>('workspace');
 useEffect(()=>{const sync=()=>setView(viewFromQuery(window.location.search));sync();window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync);},[]);
 const navigate=useCallback((next:WorkspaceView)=>{setView(next);if(typeof window==='undefined')return;const target=workspaceHref(next);if(window.location.pathname+window.location.search!==target)window.history.pushState(null,'',target);},[]);
 return [view,navigate] as const;
}
