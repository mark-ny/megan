import {sameOrigin} from '../accounts/origin';
import {readBounded} from '../intelligence/protocol';
import {packageSource} from './marketplace';
import {previewPackage,type PackageFetch} from './package-fetch';
type Deps={account:()=>Promise<{id:string}|null>;reserve:(id:string)=>Promise<boolean>;load?:PackageFetch};

/** Signed-in preview only; installation still uses the existing revisioned, separately approved PUT. */
export function packageImportHandler(deps:Deps){
 const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
 return async(req:Request)=>{
  try{
   if(!sameOrigin(req,true))return reply({error:'Cross-origin preview requests are rejected.'},403);
   const account=await deps.account();if(!account)return reply({error:'Sign in to preview a plugin.'},401);
   if(new URL(req.url).searchParams.get('accountId')!==account.id)return reply({error:'Your sign-in changed. Refresh Megan.'},409);
   if(!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Expected JSON.'},415);
   let b:any;
   try{b=JSON.parse(await readBounded(req.body,4096));}catch{return reply({error:'Invalid or oversized preview request.'},400);}
   if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==2||b.approved!==true||typeof b.url!=='string')return reply({error:'Review and approve this exact public package download first.'},400);
   let source;try{source=packageSource(b.url);}catch(e){return reply({error:(e as Error).message},400);}
   if(source.url!==b.url)return reply({error:'Approve the normalized raw file URL before previewing.'},400);
   if(!await deps.reserve(account.id))return reply({error:'Daily remote preview and MCP allowance reached.'},429);
   const signal=AbortSignal.any([req.signal,AbortSignal.timeout(16_000)]);
   let plugin;try{plugin=await previewPackage(source,signal,deps.load);}catch(e){return reply({error:e instanceof Error?e.message:'Unable to preview this package.'},502);}
   if(signal.aborted)return reply({error:'Package preview cancelled.'},409);
   if((await deps.account())?.id!==account.id)return reply({error:'Your sign-in changed. Preview discarded.'},409);
   return reply({plugin,source:source.url});
  }catch{return reply({error:'Plugin preview unavailable. Nothing was installed.'},503);}
 };
}
