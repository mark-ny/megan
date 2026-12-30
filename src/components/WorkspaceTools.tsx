'use client';
import {useEffect,useState,memo} from 'react';
import dynamic from 'next/dynamic';
import {WorkspaceToolShellContext,type WorkspaceToolShellValue} from './WorkspaceToolShell';
import type {WorkspaceView} from '@/lib/workspace-navigation';
import './WorkspaceTools.css';
const Loading=()=> <div className="panel-loading" role="status">Loading tool…</div>;
const Reasoning=dynamic(()=>import('./ReasoningStudio'),{ssr:false,loading:Loading});
const Intelligence=dynamic(()=>import('@/app/intelligence-tools/IntelligenceTools'),{ssr:false,loading:Loading});
const Connectors=dynamic(()=>import('@/app/connectors/Connectors'),{ssr:false,loading:Loading});
const Image=dynamic(()=>import('@/app/image/ImageStudio'),{ssr:false,loading:Loading});
const Video=dynamic(()=>import('@/app/video/VideoStudio'),{ssr:false,loading:Loading});
const Privacy=dynamic(()=>import('@/app/privacy/Privacy'),{ssr:false,loading:Loading});
const groups={reasoning:Reasoning,intelligence:Intelligence,connectors:Connectors,image:Image,video:Video,privacy:Privacy} as const;
type Group=keyof typeof groups;
function groupOf(view:WorkspaceView):Group|null{return view==='deep-research'?'intelligence':Object.hasOwn(groups,view)?view as Group:null;}
/** Visited tools stay mounted only inside the current verified account scope. Inactive panes are hidden/inert. */
function WorkspaceTools({shell}:{shell:WorkspaceToolShellValue}){
 const current=shell.account?groupOf(shell.view):null;const [visited,setVisited]=useState<Set<Group>>(()=>new Set());
 useEffect(()=>{if(current)setVisited(old=>old.has(current)?old:new Set([...old,current]));},[current]);
 if(!shell.account&&groupOf(shell.view))return <Loading/>;
 return <>{(Object.keys(groups) as Group[]).filter(group=>group===current||visited.has(group)).map(group=>{const Component=groups[group];const active=group===current;return <div key={group} className={'workspace-tool-host workspace-tool-'+group} hidden={!active} inert={!active} aria-hidden={!active||undefined} tabIndex={-1}><WorkspaceToolShellContext.Provider value={{...shell,active}}><Component/></WorkspaceToolShellContext.Provider></div>;})}</>;
}

export default memo(WorkspaceTools);
