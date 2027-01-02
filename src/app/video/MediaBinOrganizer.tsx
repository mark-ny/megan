'use client';
import {useState,type ReactNode} from 'react';
import {Search} from 'lucide-react';
import type {LocalAsset} from '@/lib/manual-editor/media';
import {organizeMedia,type MediaBinFilter,type MediaBinSort} from '@/lib/manual-editor/media-bin';
import styles from './media-bin-organizer.module.css';

export default function MediaBinOrganizer({assets,disabled,children}:{assets:readonly LocalAsset[];disabled:boolean;children:(visible:readonly LocalAsset[])=>ReactNode}){
 const [query,setQuery]=useState(''),[filter,setFilter]=useState<MediaBinFilter>('all'),[sort,setSort]=useState<MediaBinSort>('imported');
 const visible=organizeMedia(assets,query,filter,sort);
 const reset=()=>{setQuery('');setFilter('all');setSort('imported')};
 return <>
  {!!assets.length&&<div className={styles.controls} role="group" aria-label="Organize media">
   <div className={styles.search}><Search size={14} aria-hidden="true"/><input type="search" aria-label="Search media by name" placeholder="Search media…" maxLength={120} value={query} disabled={disabled} onChange={e=>setQuery(e.target.value)}/></div>
   <div className={styles.selectors}>
    <label>Type<select aria-label="Filter media type" value={filter} onChange={e=>setFilter(e.target.value as MediaBinFilter)} disabled={disabled}><option value="all">All media</option><option value="video">Videos</option><option value="audio">Audio</option><option value="image">Images</option></select></label>
    <label>Sort<select aria-label="Sort media" value={sort} onChange={e=>setSort(e.target.value as MediaBinSort)} disabled={disabled}><option value="imported">Imported</option><option value="name-asc">Name A–Z</option><option value="name-desc">Name Z–A</option><option value="size-desc">Largest files</option></select></label>
   </div>
   <div className={styles.count}><small aria-live="polite">{visible.length} of {assets.length} media files</small>{(query||filter!=='all'||sort!=='imported')&&<button type="button" disabled={disabled} onClick={reset}>Reset</button>}</div>
  </div>}
  {assets.length>0&&!visible.length?<p className={styles.empty}>No matching media. Clear search or change the type.</p>:children(visible)}
 </>
}
