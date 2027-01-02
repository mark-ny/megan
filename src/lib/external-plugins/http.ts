import {sameOrigin} from '../accounts/origin';
import {ChatError,readBounded} from '../intelligence/protocol';
import {MAX_PACKAGE,MAX_PACKAGES,object,validatePackage,type ExternalPlugin,type RemoteServer} from './format';
import {validateBearer,type RemoteTool} from './mcp';
import {suggestionIntent,validateSuggestion,type ToolSuggestion} from './suggest';
import type {ExternalState} from './store';
type Deps={savedToken?:(account:string,pluginId:string,server:RemoteServer,signal:AbortSignal)=>Promise<string>;account:()=>Promise<{id:string}|null>;read:(id:string)=>Promise<ExternalState>;save:(id:string,revision:number,plugins:ExternalPlugin[],removedId?:string)=>Promise<ExternalState>;reserve:(id:string)=>Promise<boolean>;discover:(s:RemoteServer,t:string,signal:AbortSignal)=>Promise<RemoteTool[]>;call:(s:RemoteServer,t:string,tool:unknown,fingerprint:unknown,args:unknown,signal:AbortSignal)=>Promise<{text:string;truncated:boolean;isError:boolean}>;suggest?:(accountId:string,tools:RemoteTool[],intent:string,forbidden:readonly string[],signal:AbortSignal)=>Promise<ToolSuggestion>};
export function externalHandlers(deps:Deps){
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
 const fail=(e:unknown)=>e instanceof ChatError?reply({error:e.message},e.status):reply({error:'Third-party plugin library unavailable. No data was overwritten.'},503);
 async function identity(req:Request,write=false){if(!sameOrigin(req,write)||req.headers.get('sec-fetch-site')==='cross-site')throw new ChatError(403,'Cross-origin request rejected.');const a=await deps.account();if(!a)throw new ChatError(401,'Sign in to import and use external plugins.');if(new URL(req.url).searchParams.get('accountId')!==a.id)throw new ChatError(409,'Your sign-in changed. Refresh Megan.');return a.id}
 async function payload(req:Request){if(!req.headers.get('content-type')?.startsWith('application/json'))throw new ChatError(415,'Expected JSON.');try{return object(JSON.parse(await readBounded(req.body,MAX_PACKAGE+12000)))}catch{throw new ChatError(400,'Invalid or oversized plugin request.')}}
 function validate(raw:unknown){try{return validatePackage(raw)}catch(e){throw new ChatError(400,e instanceof Error?e.message:'Invalid package.')}}
 return {
 GET:async(req:Request)=>{try{return reply(await deps.read(await identity(req)))}catch(e){return fail(e)}},
 PUT:async(req:Request)=>{try{const id=await identity(req,true),b=await payload(req),state=await deps.read(id);if(b.revision!==state.revision)throw new ChatError(409,'Plugin library changed. Refresh before editing.');if(b.approved!==true)throw new ChatError(400,'Review and approve this change.');
 if(b.action==='install'&&Object.keys(b).every(k=>['action','revision','approved','plugin'].includes(k))){const plugin=validate(b.plugin);if(state.plugins.some(p=>p.id===plugin.id))throw new ChatError(409,'A package with this name is already installed. Remove it first.');if(state.plugins.length>=MAX_PACKAGES)throw new ChatError(400,'Library limit reached: 10 packages.');return reply(await deps.save(id,state.revision,[...state.plugins,plugin]))}
 if(b.action==='remove'&&Object.keys(b).every(k=>['action','revision','approved','id'].includes(k))&&typeof b.id==='string'&&state.plugins.some(p=>p.id===b.id))return reply(await deps.save(id,state.revision,state.plugins.filter(p=>p.id!==b.id),b.id));
 throw new ChatError(400,'Invalid installation action.');}catch(e){return fail(e)}},
 POST:async(req:Request)=>{try{
 const account=await identity(req,true),b=await payload(req);if(!['discover','call','discover-suggest'].includes(String(b.action))||b.approved!==true||Object.keys(b).some(k=>!['action','approved','pluginId','serverId','token','tool','fingerprint','args','endpoint',...(b.action==='discover-suggest'?['intent','shareMetadata']:[])].includes(k)))throw new ChatError(400,'Review and approve the exact remote action first.');
 const state=await deps.read(account),server=state.plugins.find(p=>p.id===b.pluginId)?.servers.find(s=>s.id===b.serverId);
 if(!server||b.endpoint!==server.url)throw new ChatError(409,'MCP server is not installed, or its endpoint changed. Review again.');
 let token:string;try{token=validateBearer(b.token)}catch(e){throw new ChatError(400,(e as Error).message)}
 if(server.auth!=='none'&&!token&&!deps.savedToken)throw new ChatError(400,'This endpoint requires a scoped bearer token or its own OAuth authorization.');
 let intent:string|undefined;
 if(b.action==='discover-suggest'){
  if(b.shareMetadata!==true||Object.keys(b).some(k=>!['action','approved','pluginId','serverId','token','endpoint','intent','shareMetadata'].includes(k)))throw new ChatError(400,'Review discovery and explicitly approve sending tool metadata and intent to a verified free model.');
  try{intent=suggestionIntent(b.intent,[server.url,token]);if(token&&intent.includes(token))throw Error('Credential.');}
  catch{throw new ChatError(400,'Use a short non-sensitive read intent, without endpoint URLs or credentials.');}
 }
 if(b.action==='call'&&(typeof b.tool!=='string'||typeof b.fingerprint!=='string'||!b.args||typeof b.args!=='object'||Array.isArray(b.args)))throw new ChatError(400,'Select a tool and supply its approved JSON arguments.');
 if(!await deps.reserve(account))throw new ChatError(429,'Daily external MCP allowance reached (20 discovery, call, or package preview requests).');
 const signal=AbortSignal.any([req.signal,AbortSignal.timeout(27_000)]);
 if(!token&&server.auth!=='none'&&deps.savedToken){try{token=validateBearer(await deps.savedToken(account,String(b.pluginId),server,signal))}catch(e){if(e instanceof ChatError)throw e;throw new ChatError(503,'Saved MCP login is unavailable. Reconnect or enter a scoped token.');}}
 if(server.auth!=='none'&&!token)throw new ChatError(401,'This endpoint requires a saved login or scoped bearer token.');
 if(intent&&token&&intent.includes(token))throw new ChatError(400,'Remove credentials from the read intent.');
 try{
 const value=b.action==='call'?{result:await deps.call(server,token,b.tool,b.fingerprint,b.args,signal)}:{tools:await deps.discover(server,token,signal)};
 if(token&&JSON.stringify(value).includes(token))throw Error('The remote server echoed its credential. Result withheld.');
 // Refuse stale responses if authentication or installed endpoint changed in flight.
 const latestAccount=await deps.account();if(latestAccount?.id!==account)throw new ChatError(409,'Your sign-in changed. Result withheld.');
 if(b.action==='discover-suggest'&&'tools' in value){
   // Fresh account-scoped install read before sharing metadata with the model; do not contact another endpoint.
   const checkInstalled=async()=>{
     const latest=await deps.account();if(latest?.id!==account)throw new ChatError(409,'Your sign-in changed. Result withheld.');
     const current=(await deps.read(account)).plugins.find(p=>p.id===b.pluginId)?.servers.find(s=>s.id===b.serverId);
     if(!current||current.url!==server.url||current.protocol!==server.protocol||current.auth!==server.auth)throw new ChatError(409,'MCP server installation changed. Review discovery again.');
   };
   await checkInstalled();
   let suggestion:ToolSuggestion|undefined;
   try{
     if(deps.suggest&&intent)suggestion=validateSuggestion(await deps.suggest(account,value.tools!,intent,[server.url,token],AbortSignal.any([req.signal,AbortSignal.timeout(12000)])),value.tools!,[server.url,token]);
   }catch{/* Model output, provider errors and credentials never reach browser. Manual selection remains available. */}
   await checkInstalled();
   if(suggestion)return reply({...value,suggestion});
   return reply({...value,suggestionError:'No compatible verified free-model suggestion is available. Review and select a tool manually. Nothing was called.'});
 }
 return reply(value);
 }catch(e){if(e instanceof ChatError)throw e;return reply({error:e instanceof Error?e.message:'External MCP request failed. Check the remote service before retrying.'},502)}
 }catch(e){return fail(e)}}
 };
}
