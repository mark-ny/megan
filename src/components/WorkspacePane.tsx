import type {ReactNode} from 'react';
import type {WorkspaceView} from '@/lib/workspace-navigation';

/** The sole view owner. Cached work stays mounted without entering layout, focus or accessibility.
 * Inline display suppression also protects the shell while lazy page CSS is loading.
 */
export function WorkspacePane({view,active,className='',children,tabIndex}:{view:WorkspaceView;active:boolean;className?:string;children:ReactNode;tabIndex?:number}){return <div data-workspace-page={view} className={`workspace-page ${className}`} hidden={!active} inert={!active} aria-hidden={!active||undefined} style={active?undefined:{display:'none'}} tabIndex={tabIndex}>{children}</div>;}
