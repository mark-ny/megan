import {json} from './fetch';
import {clean,ConnectorError,type Connector,type Item} from './protocol';
const google='https://www.googleapis.com';
const gmail='https://gmail.googleapis.com/gmail/v1/users/me';
function url(base:string,params:Record<string,string>={}){const u=new URL(base);u.search=new URLSearchParams(params).toString();return u}
function rows(value:unknown):any[]{return Array.isArray(value)?value:[]}
export async function readItems(connector:Connector,token:string,query:string,transport:typeof fetch=fetch):Promise<Item[]>{
 const get=(u:URL|string)=>json(u,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:connector==='github'?'application/vnd.github+json':'application/json',...(connector==='github'?{'X-GitHub-Api-Version':'2022-11-28'}:{})}},transport);
 if(connector==='google-drive'){
  const escaped=query.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  const r=await get(url(google+'/drive/v3/files',{q:"trashed = false"+(query?" and name contains '"+escaped+"'":''),fields:'files(id,name,mimeType,modifiedTime),nextPageToken',pageSize:'15',orderBy:'modifiedTime desc'}));
  return rows(r.files).slice(0,15).map(f=>({title:clean(f.name),detail:clean(f.mimeType,120)+' · '+clean(f.modifiedTime,60),source:typeof f.id==='string'&&/^[\w-]{1,200}$/.test(f.id)?'https://drive.google.com/open?id='+f.id:undefined}));
 }
 if(connector==='gmail'){
  const r=await get(url(gmail+'/messages',{maxResults:'5',...(query?{q:query}:{})}));
  const ids=rows(r.messages).slice(0,5).map(x=>x.id).filter((i):i is string=>typeof i==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(i));
  return Promise.all(ids.map(async id=>{const u=url(gmail+'/messages/'+id,{format:'metadata'});for(const name of ['Subject','From','Date'])u.searchParams.append('metadataHeaders',name);const m=await get(u);const header=(name:string)=>clean(rows(m.payload?.headers).find(x=>x.name?.toLowerCase()===name)?.value,250);return {title:header('subject')||'(No subject)',detail:[header('from'),header('date'),clean(m.snippet,350)].filter(Boolean).join(' · '),source:'https://mail.google.com/mail/u/0/#all/'+id}}));
 }
 if(connector==='google-calendar'){
  const now=Date.now();
  const r=await get(url(google+'/calendar/v3/calendars/primary/events',{timeMin:new Date(now).toISOString(),timeMax:new Date(now+30*864e5).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'10',fields:'items(summary,start,end,status),nextPageToken',...(query?{q:query}:{})}));
  return rows(r.items).slice(0,10).filter(x=>x.status!=='cancelled').map(x=>({title:clean(x.summary)||'(Untitled event)',detail:clean(x.start?.dateTime||x.start?.date,80)+' → '+clean(x.end?.dateTime||x.end?.date,80)}));
 }
 if(connector==='github'){
  const r=await get(url('https://api.github.com/user/repos',{per_page:'30',sort:'updated',direction:'desc',affiliation:'owner,collaborator,organization_member'}));
  return rows(r).filter(x=>!query||String(x.full_name).toLowerCase().includes(query.toLowerCase())).slice(0,15).map(x=>({title:clean(x.full_name),detail:[clean(x.description),clean(x.language,80),x.private?'Private':'Public'].filter(Boolean).join(' · '),source:typeof x.full_name==='string'&&/^[\w.-]+\/[\w.-]+$/.test(x.full_name)?'https://github.com/'+x.full_name:undefined}));
 }
 throw new ConnectorError(400,'Unknown connector.');
}
