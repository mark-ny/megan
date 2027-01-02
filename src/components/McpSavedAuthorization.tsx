'use client';
import {useEffect,useRef,useState} from 'react';
import type {RemoteServer} from '@/lib/external-plugins/format';
type Login={pluginId:string;serverId:string;endpoint:string;kind:'bearer'|'oauth';revision:number;connected:boolean;expiresAt:number|null;scopes?:string[]};
type Props={accountId:string;pluginId:string;server:RemoteServer;token:string;disabled?:boolean;onConnected:(connected:boolean)=>void;onTokenSaved:()=>void;onCredentialChanged:()=>void;onBusyChange:(busy:boolean)=>void};
export default function McpSavedAuthorization({accountId,pluginId,server,token,disabled,onConnected,onTokenSaved,onCredentialChanged,onBusyChange}:Props){
 const [login,setLogin]=useState<Login|null>(null),[available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[flow,setFlow]=useState<{url:string;issuer:string;scopes:string[]}|null>(null);
 const current=useRef<AbortController|null>(null);
 const base='/api/account/third-party-plugins?operation=auth&accountId='+encodeURIComponent(accountId);
 async function refresh(signal?:AbortSignal){
  try{const r=await fetch(base,{cache:'no-store',signal});const d=await r.json();if(!r.ok)throw Error(d.error||'Saved connections are unavailable.');if(signal?.aborted)return;
   const match=Array.isArray(d.connections)?d.connections.find((x:Login)=>x.pluginId===pluginId&&x.serverId===server.id&&x.endpoint===server.url):null;
   setLogin(match&&Number.isSafeInteger(match.revision)&&typeof match.connected==='boolean'?match:null);onConnected(Boolean(match?.connected));setAvailable(d.oauthAvailable===true)
  }catch(e){if(!signal?.aborted){setLogin(null);onConnected(false);setError(e instanceof Error?e.message:'Unable to load saved connection.');}}
 }
 useEffect(()=>{if(server.auth==='none')return;const c=new AbortController();setLogin(null);setFlow(null);setError('');setNotice('');void refresh(c.signal);return()=>{c.abort();current.current?.abort();current.current=null;onBusyChange(false)}},[accountId,pluginId,server.id,server.url,server.auth]);
 async function act(action:'save-bearer'|'disconnect'|'connect-oauth'){
  if(!login||disabled||busy||current.current)return;
  const c=new AbortController();current.current=c;setBusy(true);onBusyChange(true);setError('');setFlow(null);
  try{const r=await fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({action,pluginId,serverId:server.id,endpoint:server.url,approved:true,expectedRevision:login.revision,...(action==='save-bearer'?{token}:{})}),signal:c.signal});const d=await r.json();if(!r.ok)throw Error(d.error||'Authorization failed.');if(c.signal.aborted)return;
   if(action==='connect-oauth'){const url=new URL(d.authorizationUrl),issuer=new URL(d.issuer);if(url.protocol!=='https:'||issuer.protocol!=='https:'||url.origin!==issuer.origin||!Array.isArray(d.scopes)||d.scopes.some((s:unknown)=>typeof s!=='string'))throw Error('Unexpected OAuth authorization endpoint.');setFlow({url:url.href,issuer:issuer.href,scopes:d.scopes})}
   else{if(action==='save-bearer'){onTokenSaved();setNotice('Scoped token saved to your encrypted account.')}else{setNotice('Saved login removed from Megan. Revoke it at the provider if needed.');onConnected(false);onCredentialChanged()}await refresh(c.signal)}
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Authorization failed.')}finally{if(current.current===c){current.current=null;setBusy(false);onBusyChange(false)}}
 }
 if(server.auth==='none')return null;
 return <section aria-label="Saved MCP authorization" className="plugin-local"><strong>Saved connection</strong><p>{login?.connected?'Connected to this exact endpoint. Your saved credential stays on the server.':login?'Not connected. Save a scoped token or authorize with the provider.':'Checking saved connection…'}</p>{notice&&<p aria-live="polite">{notice}</p>}{error&&<p aria-live="polite">{error} You can still use a manual token.</p>}
 {login&&<div className="plugin-buttons"><button className="secondary-button" disabled={disabled||busy||!token.trim()} onClick={()=>void act('save-bearer')}>Save scoped token to account</button>{server.auth==='oauth'&&<button className="primary-button" disabled={disabled||busy||!available} onClick={()=>void act('connect-oauth')}>{busy?'Checking provider…':'Connect with provider OAuth'}</button>}{login.revision>0&&<button className="secondary-button" disabled={disabled||busy} onClick={()=>{if(window.confirm('Remove this saved MCP login from your Megan account?'))void act('disconnect')}}>Disconnect saved login</button>}</div>}
 {server.auth==='oauth'&&!available&&login&&<p>OAuth requires a configured public Megan origin and a compatible provider. Scoped tokens remain supported.</p>}
 {flow&&<section className="plugin-local"><strong>Review provider authorization</strong><p>Issuer: {flow.issuer}</p><p>Requested scopes: {flow.scopes.join(', ')||'Provider default'}</p><p>Continue to the provider to sign in and consent. No tool call is authorized by signing in.</p><button className="primary-button" disabled={busy||disabled} onClick={()=>window.location.assign(flow.url)}>Continue to provider</button><button className="secondary-button" onClick={()=>setFlow(null)}>Cancel</button></section>}</section>
}
