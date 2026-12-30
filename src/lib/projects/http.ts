import {sameOrigin} from '../accounts/origin';
import {ChatError,readBounded} from '../intelligence/protocol';
import {WORKSPACE_MAX,parseWorkspace,type ProjectWorkspace} from './format';
type State={revision:number;data:ProjectWorkspace};
export function projectHandlers(deps:{account:()=>Promise<{id:string}|null>;read:(id:string)=>Promise<State>;save:(id:string,revision:number,data:ProjectWorkspace)=>Promise<State>}){
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
 async function identity(req:Request,write=false){if(!sameOrigin(req,write)||req.headers.get('sec-fetch-site')==='cross-site')throw new ChatError(403,'Cross-origin request rejected.');const a=await deps.account();if(!a)throw new ChatError(401,'Sign in to access private projects.');if(new URL(req.url).searchParams.get('accountId')!==a.id)throw new ChatError(409,'Your sign-in changed. Refresh Megan.');return a.id;}
 const failure=(e:unknown)=>e instanceof ChatError?reply({error:e.message},e.status):reply({error:'Project storage unavailable. No data was overwritten.'},503);
 return {GET:async(req:Request)=>{try{return reply(await deps.read(await identity(req)))}catch(e){return failure(e)}},PUT:async(req:Request)=>{try{const id=await identity(req,true);if(!req.headers.get('content-type')?.startsWith('application/json'))throw new ChatError(415,'Expected JSON.');let b;try{b=JSON.parse(await readBounded(req.body,WORKSPACE_MAX+1000))}catch{throw new ChatError(400,'Invalid project request.')}if(!b||!Number.isInteger(b.revision)||b.revision<0||b.revision>=2147483646)throw new ChatError(400,'Invalid revision.');return reply(await deps.save(id,b.revision,parseWorkspace(b.data)))}catch(e){return failure(e)}}};
}
