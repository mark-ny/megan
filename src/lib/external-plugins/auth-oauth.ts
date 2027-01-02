import {createHash,randomBytes} from 'node:crypto';
import {request} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {approvedAddress} from './transport';
import {remoteUrl,object} from './format';
import {validateBearer} from './mcp';

export const externalPluginPath='/api/account/third-party-plugins';
export const callbackPath=externalPluginPath+'?operation=oauth-callback';
export const clientMetadataPath=externalPluginPath;
export const oauthLifetime=10*60*1000;
const validScope=/^[\x21\x23-\x5b\x5d-\x7e]{1,100}$/;
const safeCode=/^[\x21-\x7e]{1,4096}$/;
export type OAuthDiscovery={resource:string;issuer:string;authorizationEndpoint:string;tokenEndpoint:string;clientId:string;redirectUri:string;scopes:string[]};
export type OAuthFlow=OAuthDiscovery&{verifier:string;expires:number;pluginId:string;serverId:string;endpoint:string;libraryRevision:number;expectedRevision:number};
export type OAuthTokens={access:string;refresh?:string;expiresAt:number;scopes:string[]};
export type OAuthTransport=(url:string,method:'GET'|'POST',body:string|undefined,contentType:string|undefined,signal:AbortSignal)=>Promise<{status:number;headers:Record<string,string>;body:unknown}>;
export function canonicalOrigin(){const raw=process.env.MEGAN_PUBLIC_ORIGIN;if(!raw)throw Error('OAuth requires a configured public HTTPS Megan origin.');const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||u.origin!==raw.replace(/\/$/,''))throw Error('OAuth requires a configured public HTTPS Megan origin.');return u.origin;}
export function clientMetadata(origin=canonicalOrigin()){return {client_id:origin+clientMetadataPath,client_name:'Megan',client_uri:origin,redirect_uris:[origin+callbackPath],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'};}
/** Safe metadata and token transport. Public IPv4 DNS pin for every socket, original host TLS, identity encoding, no redirects. Never returns body for errors. */
export const oauthTransport:OAuthTransport=async(url,method,body,contentType,signal)=>{
 const {u,address}=await approvedAddress(url,undefined,signal);if(body&&Buffer.byteLength(body)>20_000)throw Error('OAuth request exceeded its size limit.');
 return new Promise((resolve,reject)=>{
  let done=false;let timer:ReturnType<typeof setTimeout>;const settle=(f:()=>void)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);f()};
  const req=request({hostname:address,port:443,path:u.pathname,method,servername:u.hostname,checkServerIdentity:(_,cert)=>checkServerIdentity(u.hostname,cert),rejectUnauthorized:true,agent:false,maxHeaderSize:16*1024,headers:{Host:u.host,Accept:'application/json','Accept-Encoding':'identity',...(body&&contentType?{'Content-Type':contentType,'Content-Length':Buffer.byteLength(body)}:{})}},res=>{
   const status=res.statusCode??502,headers:Record<string,string>={};for(const key of ['www-authenticate','content-type'])if(typeof res.headers[key]==='string')headers[key]=String(res.headers[key]);
   if(status>=300&&status<400){settle(()=>reject(Error('OAuth metadata and token redirects are not allowed.')));res.destroy();req.destroy();return}
   if(status!==200){settle(()=>resolve({status,headers,body:null}));res.destroy();req.destroy();return}
   if(res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){settle(()=>reject(Error('Compressed OAuth metadata is not supported.')));res.destroy();return}
   let bytes=0,chunks:Buffer[]=[];res.on('data',(chunk:Buffer)=>{if(done)return;bytes+=chunk.length;if(bytes>64*1024){settle(()=>reject(Error('OAuth response exceeded its size limit.')));res.destroy();req.destroy();return}chunks.push(chunk)});
   res.on('end',()=>{if(done)return;let value:unknown;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{settle(()=>reject(Error('OAuth server returned invalid JSON.')));return}settle(()=>resolve({status,headers,body:value}))});
   res.on('error',()=>settle(()=>reject(Error('OAuth response interrupted.'))));
  });
  const abort=()=>{settle(()=>reject(Error('OAuth request cancelled or timed out.')));req.destroy()};timer=setTimeout(abort,8000);signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return};req.on('error',()=>settle(()=>reject(Error('OAuth connection failed.'))));req.end(body);
 });
};
function scopes(value:unknown):string[]{if(value===undefined)return [];const list=typeof value==='string'?value.split(' ').filter(Boolean):value;if(!Array.isArray(list)||list.length>20||list.some(v=>typeof v!=='string'||!validScope.test(v)))throw Error('Unsupported OAuth scopes.');return [...new Set(list as string[])].sort();}
function cleanUrl(v:unknown){return remoteUrl(v);}
function urlAsIssuer(raw:unknown){if(typeof raw!=='string')throw Error('Missing OAuth issuer.');const u=cleanUrl(raw);if(raw!==u&&raw!==u.replace(/\/$/,''))throw Error('Noncanonical OAuth issuer.');return raw;}
function resourceEqual(a:string,b:string){return a===b||new URL(a).pathname==='/'&&new URL(b).pathname==='/'&&new URL(a).origin===new URL(b).origin;}
/** Only support the simple single Bearer challenge; reject unsupported rather than infer malformed headers. */
export function parseChallenge(value:string|undefined):{metadata?:string;scopes?:string[]}{
 if(!value)return {};if(value.length>4000||!/^Bearer(?:\s|$)/i.test(value))throw Error('Unsupported OAuth authentication challenge.');
 const params=new Map<string,string>();const tail=value.slice(6).trim();
 if(tail){const item=/([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(?:"([^"\\\r\n]*)"|([^,\s"]+))\s*(,\s*|$)/y;let offset=0;while(offset<tail.length){item.lastIndex=offset;const m=item.exec(tail);if(!m||item.lastIndex<=offset||m[4]&&item.lastIndex===tail.length)throw Error('Unsupported OAuth challenge.');const key=m[1].toLowerCase();if(params.has(key))throw Error('Duplicate OAuth challenge parameter.');params.set(key,m[2]??m[3]);offset=item.lastIndex;}}
 const raw=params.get('resource_metadata');return {...(raw?{metadata:cleanUrl(raw)}:{}),...(params.has('scope')?{scopes:scopes(params.get('scope'))}:{})};
}
async function getDocument(urls:string[],transport:OAuthTransport,signal:AbortSignal){for(const url of [...new Set(urls)]){signal.throwIfAborted();const r=await transport(url,'GET',undefined,undefined,signal);if(r.status===200)return object(r.body);if(r.status!==404&&r.status!==405)throw Error('OAuth metadata is not available.');}throw Error('OAuth metadata is not available.');}
export async function discoverOAuth(endpoint:string,signal:AbortSignal,transport:OAuthTransport=oauthTransport,origin=canonicalOrigin(),verifyPublic:((url:string,signal:AbortSignal)=>Promise<unknown>)=(url,signal)=>approvedAddress(url,undefined,signal)):Promise<OAuthDiscovery>{
 const resource=cleanUrl(endpoint),u=new URL(resource);const probe=await transport(resource,'GET',undefined,undefined,signal);if(probe.status!==401&&probe.status!==200&&probe.status!==405&&probe.status!==404)throw Error('MCP authorization metadata is unavailable.');
 const challenge=probe.status===401?parseChallenge(probe.headers['www-authenticate']):{};
 // Explicitly constrain resource metadata to resource origin. Cross-origin metadata requires separate review.
 if(challenge.metadata&&new URL(challenge.metadata).origin!==u.origin)throw Error('Cross-origin protected resource metadata is not supported.');
 const path=u.pathname==='/'?'':u.pathname;
 const rm=await getDocument(challenge.metadata?[challenge.metadata]:[u.origin+'/.well-known/oauth-protected-resource'+path,u.origin+'/.well-known/oauth-protected-resource'],transport,signal);
 if(!resourceEqual(resource,cleanUrl(rm.resource))||!Array.isArray(rm.authorization_servers)||rm.authorization_servers.length!==1)throw Error('OAuth requires exact resource metadata and one authorization issuer.');
 const issuer=urlAsIssuer(rm.authorization_servers[0]),id=new URL(issuer),issuerPath=id.pathname==='/'?'':id.pathname;
 const as=await getDocument([id.origin+'/.well-known/oauth-authorization-server'+issuerPath,id.origin+'/.well-known/openid-configuration'+issuerPath,id.origin+issuerPath.replace(/\/$/,'')+'/.well-known/openid-configuration'],transport,signal);
 if(as.issuer!==issuer||!Array.isArray(as.code_challenge_methods_supported)||!as.code_challenge_methods_supported.includes('S256')||!Array.isArray(as.response_types_supported)||!as.response_types_supported.includes('code')||as.authorization_response_iss_parameter_supported!==true)throw Error('Provider must advertise exact issuer, S256 PKCE, code response and issuer response validation.');
 if(!Array.isArray(as.token_endpoint_auth_methods_supported)||!as.token_endpoint_auth_methods_supported.includes('none'))throw Error('Provider requires unsupported client authentication.');
 if(as.grant_types_supported!==undefined&&(!Array.isArray(as.grant_types_supported)||!as.grant_types_supported.includes('authorization_code')))throw Error('Provider does not support authorization code flow.');
 const authorizationEndpoint=cleanUrl(as.authorization_endpoint),tokenEndpoint=cleanUrl(as.token_endpoint);if(new URL(authorizationEndpoint).origin!==id.origin||new URL(tokenEndpoint).origin!==id.origin)throw Error('Cross-origin OAuth authorization endpoints are not supported.');
 // Check the user-navigation destination before releasing it. No credentials are sent in DNS requests.
 await verifyPublic(authorizationEndpoint,signal);await verifyPublic(tokenEndpoint,signal);
 let clientId:string;let map:Record<string,unknown>={};if(process.env.MEGAN_MCP_OAUTH_CLIENTS)try{map=object(JSON.parse(process.env.MEGAN_MCP_OAUTH_CLIENTS))}catch{throw Error('OAuth public client configuration is invalid.');}
 if(Object.hasOwn(map,issuer)){const configured=map[issuer];if(typeof configured!=='string'||!safeCode.test(configured)||configured.length>256)throw Error('OAuth public client configuration is invalid.');clientId=configured;}
 else if(as.client_id_metadata_document_supported===true)clientId=clientMetadata(origin).client_id;
 else throw Error('Provider must support a Client ID Metadata Document or a configured public client. Automatic client registration is not available. Use a scoped bearer token if supported.');
 let requested=scopes(challenge.scopes??rm.scopes_supported);const supported=scopes(as.scopes_supported);if(supported.includes('offline_access')&&!requested.includes('offline_access'))requested=[...requested,'offline_access'].sort();if(requested.length>20)throw Error('Too many OAuth scopes.');
 return {resource,issuer,authorizationEndpoint,tokenEndpoint,clientId,redirectUri:origin+callbackPath,scopes:requested};
}
export function createFlow(discovery:OAuthDiscovery,pin:Pick<OAuthFlow,'pluginId'|'serverId'|'endpoint'|'libraryRevision'|'expectedRevision'>,now=Date.now()){
 const state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url');const flow:OAuthFlow={...discovery,...pin,verifier,expires:now+oauthLifetime};const query=new URLSearchParams({client_id:flow.clientId,redirect_uri:flow.redirectUri,response_type:'code',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',resource:flow.resource});if(flow.scopes.length)query.set('scope',flow.scopes.join(' '));return {state,flow,authorizationUrl:flow.authorizationEndpoint+'?'+query};
}
export const hashState=(state:string)=>createHash('sha256').update(state).digest('hex');
export function verifyOAuthCallback(flow:OAuthFlow,params:URLSearchParams,now=Date.now()){
 if(flow.expires<=now||flow.expires>now+oauthLifetime||params.getAll('iss').length!==1||params.get('iss')!==flow.issuer)throw Error('OAuth response expired or issuer changed.');if(params.has('error'))throw Error('OAuth authorization was denied.');if(params.getAll('code').length!==1||!safeCode.test(params.get('code')??''))throw Error('OAuth authorization code invalid.');return params.get('code')!;
}
export function validateOAuthTokens(raw:unknown,requested:string[],priorRefresh?:string,now=Date.now()):OAuthTokens{
 const r=object(raw);if(typeof r.token_type!=='string'||r.token_type.toLowerCase()!=='bearer')throw Error('OAuth did not issue a bearer token.');const access=validateBearer(r.access_token);if(!access)throw Error('OAuth access token missing.');const refresh=r.refresh_token===undefined?priorRefresh:validateBearer(r.refresh_token);const seconds=r.expires_in;if(typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<30||seconds>365*24*3600)throw Error('OAuth requires a supported finite expiry.');
 const granted=r.scope===undefined?requested:scopes(r.scope);if(granted.some(scope=>!requested.includes(scope)))throw Error('OAuth granted unexpected scopes.');return {access,...(refresh?{refresh}:{}),expiresAt:now+Math.round(seconds*1000),scopes:granted};
}
async function tokenRequest(config:OAuthDiscovery,params:Record<string,string>,signal:AbortSignal,transport:OAuthTransport){const r=await transport(config.tokenEndpoint,'POST',new URLSearchParams({...params,client_id:config.clientId,resource:config.resource}).toString(),'application/x-www-form-urlencoded',signal);if(r.status!==200)throw Error('OAuth token request failed. Reconnect through the provider.');return r.body;}
export async function exchangeOAuth(flow:OAuthFlow,code:string,signal:AbortSignal,transport:OAuthTransport=oauthTransport){return validateOAuthTokens(await tokenRequest(flow,{grant_type:'authorization_code',code,code_verifier:flow.verifier,redirect_uri:flow.redirectUri},signal,transport),flow.scopes);}
export async function refreshOAuth(config:OAuthDiscovery,tokens:OAuthTokens,signal:AbortSignal,transport:OAuthTransport=oauthTransport){if(!tokens.refresh)throw Error('OAuth login expired. Reconnect.');return validateOAuthTokens(await tokenRequest(config,{grant_type:'refresh_token',refresh_token:tokens.refresh,...(tokens.scopes.length?{scope:tokens.scopes.join(' ')}:{})},signal,transport),tokens.scopes,tokens.refresh);}
