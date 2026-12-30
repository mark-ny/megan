'use client';
import {createContext,useContext,type AnchorHTMLAttributes,type MouseEvent} from 'react';
import {workspaceDestination,workspaceHref,type WorkspaceView} from '@/lib/workspace-navigation';
export type ToolAccount={configured:boolean;user:{id:string;email:string}|null;keys:{openrouter:boolean;google:boolean;tavily:boolean;cloudflare:boolean};vaultAvailable?:boolean};
export type WorkspaceToolShellValue={active:boolean;account:ToolAccount|null;view:WorkspaceView;onNavigate:(view:WorkspaceView)=>void;onDialog:(dialog:'connections'|'signin')=>void};
export const WorkspaceToolShellContext=createContext<WorkspaceToolShellValue|null>(null);
export const useWorkspaceToolShell=()=>useContext(WorkspaceToolShellContext);
/** Application-owned routes stay in the shell on normal activation. External and modified links keep browser behavior. */
export function WorkspaceToolLink({href='',onClick,target,...props}:AnchorHTMLAttributes<HTMLAnchorElement>){
 const shell=useWorkspaceToolShell();const destination=shell&&workspaceDestination(href);const internalHref=destination&&destination.view?workspaceHref(destination.view):href;
 function click(e:MouseEvent<HTMLAnchorElement>){onClick?.(e);if(e.defaultPrevented||!shell||!destination||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();if(destination.dialog)shell.onDialog(destination.dialog);else if(destination.view)shell.onNavigate(destination.view);}
 return <a {...props} href={internalHref} target={destination?undefined:target} onClick={click}/>;
}
