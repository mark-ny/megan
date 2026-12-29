'use client';
import {useState} from 'react';
import {Pause, Play} from 'lucide-react';

/** The original landing visual is reused locally; no extra external requests. */
export default function WorkspaceVisual(){
  const [paused,setPaused]=useState(false);
  return <div className="workspace-visual" data-paused={paused}>
    <img className="core-poster" alt="" src="/megan-template/hero.jpg"/>
    <span className="visual-index" aria-hidden="true">01 / ONE WORKSPACE</span>
    <button className="visual-motion" onClick={()=>setPaused(v=>!v)} aria-pressed={paused} aria-label={paused?'Resume workspace motion':'Pause workspace motion'}>{paused?<Play size={14}/>:<Pause size={14}/>}</button>
  </div>;
}
