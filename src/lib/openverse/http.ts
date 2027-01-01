import {AssetError,boundedText,validateAssetSearch,searchOpenverse} from './search';
import type {Account} from '@/lib/accounts/auth';
/** Warm-instance cap only. Openverse also enforces its own anonymous quotas globally. */
export function createAssetLimiter(now=Date.now){
 let day='',total=0;const users=new Map<string,number>();let lastSearch=0;
 return (id:string)=>{const stamp=now(),today=new Date(stamp).toISOString().slice(0,10);if(day!==today){day=today;total=0;users.clear();lastSearch=0;}
  if(total>=8||(users.get(id)||0)>=4||lastSearch&&stamp-lastSearch<1800)return false;
  total++;users.set(id,(users.get(id)||0)+1);lastSearch=stamp;return true;};
}
const HEADERS={'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
export function createAssetHandler(d:{account:()=>Promise<Account|null>;checkOrigin:(r:Request,required:boolean)=>boolean;allow:(id:string)=>boolean;search:typeof searchOpenverse}){
 return async(req:Request)=>{
  const response=(body:object,status=200)=>Response.json(body,{status,headers:HEADERS});
  try{
   if(!d.checkOrigin(req,true))return response({error:'Invalid request origin.'},403);
   const user=await d.account();if(!user)return response({error:'Sign in to use Openverse asset search.'},401);
   if(!req.headers.get('content-type')?.startsWith('application/json'))return response({error:'Expected a JSON request.'},415);
   let data:unknown;try{data=JSON.parse(await boundedText(req.body,2048));}catch{return response({error:'Invalid or oversized search request.'},400);}
   const input=validateAssetSearch(data);
   if(!d.allow(user.id))return response({error:'Free search budget or cooldown reached. Try later or use Openverse directly.'},429);
   return response(await d.search(input,req.signal));
  }catch(e){return e instanceof AssetError?response({error:e.message},e.status):response({error:'Asset search failed. Try later.'},503);}
 };
}
