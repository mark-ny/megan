import {ConnectorError} from './protocol';
async function readBounded(response:Response,limit:number){
 if(!response.body)return '';
 const reader=response.body.getReader();let size=0,text='';const decoder=new TextDecoder();
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw new ConnectorError(502,'Connector response exceeded the safe size limit.');text+=decoder.decode(value,{stream:true})}return text+decoder.decode();}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
// Only fixed Google OAuth and Drive endpoints. Never expose provider messages,
// metadata, project identifiers, credentials, or undocumented reason strings.
async function googleError(url:URL|string,response:Response){
 const u=new URL(url);
 const oauth=u.origin==='https://oauth2.googleapis.com'&&u.pathname==='/token';
 const drive=u.origin==='https://www.googleapis.com'&&(/^\/drive\/v3\/files(?:\/[A-Za-z0-9_-]{1,200})?$/.test(u.pathname)||u.pathname==='/upload/drive/v3/files');
 if(!oauth&&!drive)return null;
 let value:any;
 try{value=JSON.parse(await readBounded(response,16*1024))}catch{return null}
 const e=value?.error,status=response.status;
 // Restrict classifications to explicit rejected requests, not possible partial success.
 if(status<400||status>=500||status===408)return null;
 const rejected=(code:number,message:string)=>new ConnectorError(code,message,true,status);
 if(oauth){
  if(e==='invalid_grant')return rejected(403,'Google authorization expired or was revoked. Disconnect and reconnect the affected Google connection.');
  if(e==='invalid_client'||e==='unauthorized_client')return rejected(503,'Google OAuth client configuration was rejected. Ask the site administrator to check the client ID and secret.');
  if(e==='admin_policy_enforced')return rejected(403,'Your Google Workspace administrator has blocked this application. Ask them to allow it before reconnecting.');
  return null;
 }
 if(!e||typeof e!=='object')return null;
 const reasons=new Set<string>();
 if(Array.isArray(e.errors))for(const item of e.errors.slice(0,16))if(typeof item?.reason==='string')reasons.add(item.reason);
 if(Array.isArray(e.details))for(const item of e.details.slice(0,16))if(item?.['@type']==='type.googleapis.com/google.rpc.ErrorInfo'&&typeof item.reason==='string')reasons.add(item.reason);
 const has=(...known:string[])=>known.some(x=>reasons.has(x));
 if(has('SERVICE_DISABLED','accessNotConfigured'))return rejected(403,'Google Drive API is disabled for the OAuth project. Enable Google Drive API in the same Google Cloud project as Megan’s OAuth client, then test the connection again.');
 if(has('ACCESS_TOKEN_SCOPE_INSUFFICIENT','insufficientPermissions','insufficientFilePermissions','appNotAuthorizedToFile'))return rejected(403,'Google Drive permission is insufficient. Disconnect and reconnect Google Drive Save (not the read-only Google Drive connection) and grant access for files Megan creates.');
 if(has('storageQuotaExceeded','activeItemCreationLimitExceeded'))return rejected(403,'Google Drive storage or file creation limit reached. Check available Drive storage and file limits before saving again.');
 if(has('rateLimitExceeded','userRateLimitExceeded','dailyLimitExceeded','RATE_LIMIT_EXCEEDED','QUOTA_EXCEEDED')||status===429)return rejected(429,'Google Drive API quota reached. Wait and try later; no automatic retry was made.');
 if(has('domainPolicy','admin_policy_enforced','ORG_RESTRICTION_VIOLATION','SECURITY_POLICY_VIOLATED'))return rejected(403,'Your Google Workspace policy blocks this application’s Drive access. Ask your Google administrator to allow it.');
 if(status===401||has('authError','UNAUTHENTICATED','CREDENTIALS_MISSING'))return rejected(403,'Google Drive authorization is no longer valid. Disconnect and reconnect the affected Google Drive connection.');
 return null;
}
export async function boundedResponse(url:URL|string,init:RequestInit={},transport:typeof fetch=fetch){
 const response=await transport(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10_000)});
 if(!response.ok){
  const specific=await googleError(url,response);
  if(specific)throw specific;
  await response.body?.cancel().catch(()=>{});
  throw new ConnectorError(response.status===401||response.status===403?403:response.status===429?429:502,response.status===401||response.status===403?'Connector access denied. Reconnect or verify permissions.':response.status===429?'Connector quota reached. Try later.':'Connector provider unavailable.',response.status>=400&&response.status<500&&response.status!==408,response.status);
 }
 return {response,text:await readBounded(response,500_000)};
}
export async function json(url:URL|string,init:RequestInit={},transport:typeof fetch=fetch){const {text}=await boundedResponse(url,init,transport);return JSON.parse(text)}
