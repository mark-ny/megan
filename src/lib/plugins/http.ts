import {sameOrigin} from '../accounts/origin';
import {ChatError,readBounded} from '../intelligence/protocol';
import {isPluginId,type PluginId} from './catalog';
type Deps={account:()=>Promise<{id:string}|null>;list:(id:string)=>Promise<PluginId[]>;set:(id:string,plugin:PluginId,enabled:boolean)=>Promise<PluginId[]>};
export function pluginHandlers(deps:Deps){
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
 const fail=(e:unknown)=>e instanceof ChatError?reply({error:e.message},e.status):reply({error:'Plugin library unavailable. Refresh before trying again.'},503);
 async function identity(req:Request,write=false){if(!sameOrigin(req,write)||req.headers.get('sec-fetch-site')==='cross-site')throw new ChatError(403,'Cross-origin request rejected.');const a=await deps.account();if(!a)throw new ChatError(401,'Sign in to sync installed plugins.');if(new URL(req.url).searchParams.get('accountId')!==a.id)throw new ChatError(409,'Your sign-in changed. Refresh Megan.');return a.id}
 return {GET:async(req:Request)=>{try{const id=await identity(req);return reply({installed:await deps.list(id)})}catch(e){return fail(e)}},PUT:async(req:Request)=>{try{const id=await identity(req,true);if(!req.headers.get('content-type')?.startsWith('application/json'))throw new ChatError(415,'Expected JSON.');let b;try{b=JSON.parse(await readBounded(req.body,1024))}catch{throw new ChatError(400,'Invalid plugin request.')}if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>k!=='id'&&k!=='enabled')||!isPluginId(b.id)||typeof b.enabled!=='boolean')throw new ChatError(400,'Unknown plugin or invalid action.');return reply({installed:await deps.set(id,b.id,b.enabled)});}catch(e){return fail(e)}}}
}
