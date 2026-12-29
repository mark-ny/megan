'use client';
import {ArrowUpRight} from 'lucide-react';
import {parseWebEvidence} from '@/lib/web-search/sources';
import './WebSearchPanel.css';

/** Render only parsed HTTPS source links. Excerpts are inert plain text. */
export function WebSourceList({text,compact=false}:{text:string;compact?:boolean}){
 const e=parseWebEvidence(text);
 if(!e)return <p>Search sources unavailable.</p>;
 return <div className="web-source-list"><p className="web-source-meta">{e.sources.length} sources · {new Date(e.checkedAt).toLocaleString()}</p>
  {e.sources.map(s=><div className="web-source" key={s.id}><a href={s.url} target="_blank" rel="noreferrer noopener"><span>[S{s.id}]</span> {s.title} <ArrowUpRight size={13}/></a><small>{new URL(s.url).hostname}</small>{!compact&&<p>{s.excerpt}</p>}</div>)}</div>;
}
