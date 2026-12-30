import {sameOrigin} from '../accounts/origin';
import {ChatError,readBounded} from '../intelligence/protocol';
import {MAX_PACKAGE,MAX_PACKAGES,object,validatePackage,type ExternalPlugin,type RemoteServer} from './format';
import {validateBearer,type RemoteTool} from './mcp';
import type {ExternalState} from './store';
type Deps={account:()=>Promise<{id:string}|null>;read:(id:string)=>Promise<ExternalState>;save:(id:string,revision:number,plugins:ExternalPlugin[])=>Promise<ExternalState>;reserve:(id:string)=>Promise<boolean>;discover:(s:RemoteServer,t:string,signal:AbortSignal)=>Promise<RemoteTool[]>;call:(s:RemoteServer,t:string,tool:unknown,fingerprint:unknown,args:unknown,signal:AbortSignal)=>Promise<{text:string;truncated:boolean;isError:boolean}>};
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
 if(b.action==='remove'&&Object.keys(b).every(k=>['action','revision','approved','id'].includes(k))&&typeof b.id==='string'&&state.plugins.some(p=>p.id===b.id))return reply(await deps.save(id,state.revision,state.plugins.filter(p=>p.id!==b.id)));
 throw new ChatError(400,'Invalid installation action.');}catch(e){return fail(e)}},
 POST:async(req:Request)=>{try{
 const account=await identity(req,true),b=await payload(req);if(!['discover','call'].includes(String(b.action))||b.approved!==true||Object.keys(b).some(k=>!['action','approved','pluginId','serverId','token','tool','fingerprint','args','endpoint'].includes(k)))throw new ChatError(400,'Review and approve the exact remote action first.');
 const state=await deps.read(account),server=state.plugins.find(p=>p.id===b.pluginId)?.servers.find(s=>s.id===b.serverId);
 if(!server||b.endpoint!==server.url)throw new ChatError(409,'MCP server is not installed, or its endpoint changed. Review again.');
 let token:string;try{token=validateBearer(b.token)}catch(e){throw new ChatError(400,(e as Error).message)}
 if(server.auth!=='none'&&!token)throw new ChatError(400,'This endpoint requires a scoped bearer token or its own OAuth authorization.');
 if(b.action==='call'&&(typeof b.tool!=='string'||typeof b.fingerprint!=='string'||!b.args||typeof b.args!=='object'||Array.isArray(b.args)))throw new ChatError(400,'Select a tool and supply its approved JSON arguments.');
 if(!await deps.reserve(account))throw new ChatError(429,'Daily external MCP allowance reached (20 discovery or call requests).');
 const signal=AbortSignal.any([req.signal,AbortSignal.timeout(27_000)]);
 try{
 const value=b.action==='discover'?{tools:await deps.discover(server,token,signal)}:{result:await deps.call(server,token,b.tool,b.fingerprint,b.args,signal)};
 if(token&&JSON.stringify(value).includes(token))throw Error('The remote server echoed its credential. Result withheld.');
 // Refuse stale responses if authentication or installed endpoint changed in flight.
 const latestAccount=await deps.account();if(latestAccount?.id!==account)throw new ChatError(409,'Your sign-in changed. Result withheld.');
 return reply(value);
 }catch(e){if(e instanceof ChatError)throw e;return reply({error:e instanceof Error?e.message:'External MCP request failed. Check the remote service before retrying.'},502)}
 }catch(e){return fail(e)}}
 };
}
