'use client';
import {useEffect,useState} from 'react';
import {buildInteractivePreview} from '@/lib/execution/interactive';
import type {Artifact} from '@/lib/execution/artifacts';
import {SUBSET_LIMITS} from '@/lib/execution/subset';
export default function ArtifactRunFrame({artifact,className,onStop}:{artifact:Artifact;className?:string;onStop:()=>void}){
 const [preview,setPreview]=useState<{html:string;removed:number}|null>(null),[error,setError]=useState('');
 useEffect(()=>{try{setPreview(buildInteractivePreview(artifact,document));setError('');}catch(e){setPreview(null);setError(e instanceof Error?e.message:'Could not compile JavaScript subset.');}const timer=setTimeout(onStop,SUBSET_LIMITS.lifetimeMs);return()=>clearTimeout(timer);},[artifact,onStop]);
 return error?<div role="alert">{error}<br/>Only the documented JavaScript subset runs. Edit the source or return to static preview.</div>:preview?<iframe title="Isolated limited JavaScript run" className={className} sandbox="allow-scripts" referrerPolicy="no-referrer" allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; payment 'none'; usb 'none'; serial 'none'; fullscreen 'none'" srcDoc={preview.html}/>:<p role="status">Preparing isolated run…</p>;
}
