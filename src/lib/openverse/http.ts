import {AssetError,boundedText,validateAssetSearch,searchOpenverse} from './search';
import {issuePreviewCapability,verifyPreviewCapability,retrievePreview} from './transfer';
import type {Account} from '@/lib/accounts/auth';
/** Warm-instance cap only. Openverse also enforces its own anonymous quotas globally. */
export function createAssetLimiter(now=Date.now){
 let day='',total=0;const users=new Map<string,number>();let lastSearch=0;
 return (id:string)=>{const stamp=now(),today=new Date(stamp).toISOString().slice(0,10);if(day!==today){day=today;total=0;users.clear();lastSearch=0;}
  if(total>=8||(users.get(id)||0)>=4||lastSearch&&stamp-lastSearch<1800)return false;
  total++;users.set(id,(users.get(id)||0)+1);lastSearch=stamp;return true;};
}
const HEADERS={'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
export function createAssetHandler(d:{account:()=>Promise<Account|null>;checkOrigin:(r:Request,required:boolean)=>boolean;allow:(id:string)=>boolean;search:typeof searchOpenverse;allowPreview?:(id:string)=>boolean;preview?:typeof retrievePreview}){
 return async(req:Request)=>{
  const response=(body:object,status=200)=>Response.json(body,{status,headers:HEADERS});
  try{
   if(!d.checkOrigin(req,true))return response({error:'Invalid request origin.'},403);
   const user=await d.account();if(!user)return response({error:'Sign in to use Openverse asset search.'},401);
   if(!req.headers.get('content-type')?.startsWith('application/json'))return response({error:'Expected a JSON request.'},415);
   let data:unknown;try{data=JSON.parse(await boundedText(req.body,6144));}catch{return response({error:'Invalid or oversized search request.'},400);}
   if(data&&typeof data==='object'&&!Array.isArray(data)&&'action' in data){
    const a=data as Record<string,unknown>;
    if(Object.keys(a).sort().join(',')!=='action,expectedAccountId,token'||a.action!=='transfer-preview')return response({error:'Invalid preview transfer request.'},400);
    if(a.expectedAccountId!==user.id)return response({error:'Your account changed. Search for the sound again.'},409);
    if(!d.allowPreview||!d.preview)return response({error:'Secure preview transfer is not configured.'},503);
    const desc=verifyPreviewCapability(user.id,a.token);
    if(!d.allowPreview(user.id))return response({error:'Free preview transfer budget or cooldown reached. Try later or use the original source.'},429);
    const bytes=await d.preview(desc,req.signal);
    return new Response(bytes,{headers:{...HEADERS,'Content-Type':desc.mime,'Content-Length':String(bytes.size)}});
   }
   const input=validateAssetSearch(data);
   if(!d.allow(user.id))return response({error:'Free search budget or cooldown reached. Try later or use Openverse directly.'},429);
   const result=await d.search(input,req.signal);
   return response({...result,results:result.results.map(asset=>{
    const token=d.allowPreview&&d.preview?issuePreviewCapability(user.id,asset):undefined;
    return token?{...asset,previewTransferToken:token}:asset;
   })});
  }catch(e){return e instanceof AssetError?response({error:e.message},e.status):response({error:'Asset search failed. Try later.'},503);}
 };
}
