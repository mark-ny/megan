import {currentAccount} from '@/lib/accounts/auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {validProviderKey} from '@/lib/accounts/key-format';
import {sameOrigin} from '@/lib/accounts/origin';
import {workspaceAuthorized, workspaceIsPrivate} from '@/lib/workspace-auth';
import {readBounded} from '@/lib/intelligence/protocol';
import {VideoError} from './catalog';
import {createVideoService,readPublicVideoCatalog} from './service';
import {nonce,type Owner} from './security';
const COOKIE='megan-video-guest';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function configuredSecret(){
  const value=process.env.MEGAN_KEY_ENCRYPTION_KEY||'';
  if(Buffer.from(value,'base64').length!==32)throw new VideoError(503,'Video Studio requires the private vault configuration.');
  return value;
}
function errorResponse(e:unknown){
  const error=e instanceof VideoError?e:new VideoError(503,'Video Studio is temporarily unavailable.');
  return Response.json({error:error.message,ambiguous:error.ambiguous},{status:error.status,headers});
}
async function privateAccess(req:Request){
  if(workspaceIsPrivate()&&!await workspaceAuthorized(req))throw new VideoError(401,'Private workspace sign-in required.');
}
function readGuest(req:Request) {
  const value=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  return value&&/^[A-Za-z0-9_-]{32}$/.test(value)?value:undefined;
}
export async function videoModels(req:Request){
  try{
    await privateAccess(req);
    configuredSecret();const catalog=await readPublicVideoCatalog(req.signal);
    return Response.json({...catalog,paid:true,provider:'OpenRouter'},{headers});
  }catch(e){return errorResponse(e);}
}
type Action='quote'|'submit'|'status'|'download';
async function ownerFor(req:Request,body:Record<string,unknown>,action:Action):Promise<{owner:Owner,cookie?:string}>{
  const account=await currentAccount();
  if((account?.id??null)!==(body.accountId??null))throw new VideoError(401,'Your sign-in changed. Refresh Video Studio.');
  let key:unknown=body.apiKey;
  if(key===undefined||key===''){
    if(!account)throw new VideoError(401,'Enter your own OpenRouter key for this tab.');
    key=await getAccountProviderKey('openrouter',account.id);
  }
  if(!validProviderKey('openrouter',key))throw new VideoError(400,'A valid OpenRouter key is required. No shared account key is used.');
  if(account)return {owner:{namespace:'account:'+account.id,key}};
  let guest=readGuest(req),cookie:string|undefined;
  if(!guest){
    if(action!=='quote')throw new VideoError(401,'Your guest session expired. Do not create another job if a paid submission was unresolved.');
    guest=nonce();cookie=COOKIE+'='+guest+'; Path=/api/video; Max-Age=86400; HttpOnly; SameSite=Strict'+(process.env.NODE_ENV==='production'?'; Secure':'');
  }
  return {owner:{namespace:'browser:'+guest,key},cookie};
}
export async function videoAction(req:Request,action:Action) {
  try {
    await privateAccess(req);
    if(!sameOrigin(req,true))throw new VideoError(403,'Same-origin video request required.');
    if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new VideoError(415,'Expected JSON.');
    const allowed=['apiKey','accountId',...(action==='quote'?['input']:action==='submit'?['input','quote','confirmed']:['job'])];
    const max=action==='quote'||action==='submit'?2_250_000:12_000;
    if(Number(req.headers.get('content-length')||0)>max)throw new VideoError(413,'Video request is too large.');
    let body:unknown;
    try{body=JSON.parse(await readBounded(req.body,max));}catch{throw new VideoError(400,'Invalid or oversized video request.');}
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!allowed.includes(k)))throw new VideoError(400,'Unexpected video request fields.');
    const b=body as Record<string,unknown>;
    if(b.accountId!==undefined&&b.accountId!==null&&(typeof b.accountId!=='string'||b.accountId.length>120))throw new VideoError(400,'Invalid account reference.');
    const secret=configuredSecret(),{owner,cookie}=await ownerFor(req,b,action);
    const service=createVideoService(fetch,secret);
    if(action==='download'){
      const stream=await service.download(b.job,owner);
      return new Response(stream,{headers:{...headers,'Content-Type':'video/mp4','Content-Disposition':'attachment; filename="megan-video.mp4"'}});
    }
    const result=action==='quote'?await service.quote(b.input,owner):action==='submit'?await service.submit(b.input,b.quote,b.confirmed,owner):await service.status(b.job,owner);
    return Response.json(result,{status:action==='submit'?202:200,headers:{...headers,...(cookie?{'Set-Cookie':cookie}:{})}});
  }catch(e){return errorResponse(e);}
}
