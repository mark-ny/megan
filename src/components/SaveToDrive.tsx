'use client';
import {useEffect,useRef,useState} from 'react';
import {ExternalLink,HardDrive} from 'lucide-react';
import {WorkspaceToolLink} from '@/components/WorkspaceToolShell';
export type SaveToDriveProps={
 filename:string;
 mimeType:string;
 /** Actual user-visible text or an actual verified image Blob, never a remote URL. */
 content:string|Blob;
 /** The account whose workspace displays this file. Pass when known. */
 accountId?:string|null;
 disabled?:boolean;
};
type Status={signedIn:boolean;accountId:string|null;googleConfigured:boolean;driveSaveConnected?:boolean};
type Receipt={name:string;id:string;url:string;mimeType:string};
export default function SaveToDrive({filename,mimeType,content,accountId,disabled}:SaveToDriveProps){
 const [open,setOpen]=useState(false),[status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[receipt,setReceipt]=useState<Receipt|null>(null);
 const request=useRef<AbortController|null>(null);
 function reset(){request.current?.abort();request.current=null;setOpen(false);setStatus(null);setBusy(false);setNotice('');setReceipt(null);}
 useEffect(()=>{reset();return()=>request.current?.abort()},[accountId,filename,mimeType,content]);
 async function toggle(){
  if(busy)return;
  if(open){reset();return}
  setOpen(true);setReceipt(null);setStatus(null);setNotice('');
  if(accountId===null)return;
  const c=new AbortController();request.current?.abort();request.current=c;setBusy(true);
  try{
   const r=await fetch('/api/connectors',{cache:'no-store',signal:c.signal});if(!r.ok)throw Error('Unable to check Drive availability. Try again.');
   const next:Status=await r.json();
   if(accountId!==undefined&&next.accountId!==accountId)throw Error('Your account changed. Reopen the file after signing in.');
   if(!c.signal.aborted)setStatus(next);
  }catch(e){if(!c.signal.aborted)setNotice(e instanceof Error?e.message:'Connection unavailable.')}
  finally{if(!c.signal.aborted)setBusy(false)}
 }
 async function save(){
  if(busy||disabled||!status?.signedIn||!status.accountId||!status.googleConfigured||!status.driveSaveConnected)return;
  if(accountId!==undefined&&accountId!==status.accountId){setNotice('Your account changed. Sign in and reopen the export.');return;}
  const isImage=mimeType.startsWith('image/');
  if(isImage&&(!(content instanceof Blob)||content.type!==mimeType)){setNotice('Open the actual image before exporting it.');return;}
  if(!isImage&&typeof content!=='string'){setNotice('The selected text is unavailable.');return;}
  const size=typeof content==='string'?new TextEncoder().encode(content).length:content.size;
  if(size===0||size>(isImage?3*1024*1024:512*1024)){setNotice('File is empty or too large for Drive export (512 KiB text, 3 MiB images).');return;}
  const c=new AbortController();request.current?.abort();request.current=c;setBusy(true);setNotice('');
  try{
   const r=await fetch('/api/connectors/drive-save',{method:'POST',headers:{'Content-Type':mimeType,'x-megan-account':status.accountId,'x-megan-drive-save':'approved','x-megan-filename':encodeURIComponent(filename)},body:content,cache:'no-store',signal:c.signal});
   const d=await r.json();if(!r.ok){setNotice((typeof d.error==='string'?d.error:'Save could not be confirmed.')+(d.outcome==='rejected'?' This selected file was not uploaded.':' Check Drive before trying again.')+(d.folderReady===true?' The Megan folder was prepared before the upload.':''));return;}
   const saved=d.saved as Receipt;
   if(typeof saved?.id!=='string'||! /^[\w-]{1,200}$/.test(saved.id)||saved.url!=='https://drive.google.com/open?id='+saved.id||saved.name!==filename||saved.mimeType!==mimeType)throw Error('Save could not be confirmed. Check Drive before trying again.');
   if(!c.signal.aborted)setReceipt(saved);
  }catch{if(!c.signal.aborted)setNotice('Save could not be confirmed. Check Drive before trying again.')}
  finally{if(!c.signal.aborted)setBusy(false)}
 }
 return <div className="drive-save-action" style={{display:'inline-flex',flexDirection:'column',alignItems:'flex-start',maxWidth:'100%',minWidth:0}}>
 <button type="button" className="copy-button" aria-expanded={open} disabled={disabled||busy} onClick={()=>void toggle()}><HardDrive size={14}/> Save to Drive</button>
 {open&&<div style={{display:'grid',gap:'8px',border:'1px solid var(--line)',padding:'12px',borderRadius:'12px',fontSize:'12px',maxWidth:'100%',overflowWrap:'anywhere'}} aria-label="Save selected file to Google Drive">
  <strong>{filename}</strong>
  {busy&&<span role="status">{status?'Saving selected file…':'Checking Google Drive connection…'}</span>}
  {receipt?<><span role="status">Saved to the Megan folder in your Google Drive.</span><a href={receipt.url} target="_blank" rel="noopener noreferrer">Open saved file <ExternalLink size={12}/></a></>:accountId===null||status&&!status.signedIn?<><span>Sign in to Megan before connecting Google Drive.</span><WorkspaceToolLink href="/workspace?signin=1">Sign in</WorkspaceToolLink></>:status&&!status.googleConfigured?<span>Google OAuth setup is required by the site administrator.</span>:status&&!status.driveSaveConnected?<><span>Authorize Google Drive Save separately from read-only search.</span><WorkspaceToolLink href="/connectors">Manage connected apps</WorkspaceToolLink></>:status?.driveSaveConnected&&<><span>Create one copy of this selected file in your Google Drive’s Megan folder. The folder is created if needed. Nothing else from this conversation is sent.</span><button className="secondary-button" type="button" disabled={busy||disabled} onClick={()=>void save()}>Save file to Drive</button></>}
  {notice&&<><span role="alert">{notice}</span><WorkspaceToolLink href="/connectors">Manage or test Google Drive Save</WorkspaceToolLink></>}
  <button type="button" className="copy-button" disabled={busy} onClick={reset}>{receipt?'Done':'Cancel'}</button>
 </div>}
 </div>;
}
