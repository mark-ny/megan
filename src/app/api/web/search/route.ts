import {sameOrigin} from '@/lib/accounts/origin';
import {workspaceAuthorized,workspaceIsPrivate} from '@/lib/workspace-auth';
import {readBounded,ChatError} from '@/lib/intelligence/protocol';
import {validSearchKey,validSearchQuery} from '@/lib/web-search/sources';
import {webSearch} from '@/lib/web-search/provider';
export const dynamic='force-dynamic';
export const maxDuration=30;
const headers={'Cache-Control':'private, no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
const error=(message:string,status:number)=>Response.json({error:message},{headers,status});
export async function POST(req:Request){
 if(!sameOrigin(req,true))return error('Cross-origin search requests are not allowed.',403);
 if(workspaceIsPrivate()&&!await workspaceAuthorized(req))return error('Private workspace sign-in required.',401);
 if(!req.headers.get('content-type')?.startsWith('application/json'))return error('Expected JSON.',415);
 let payload:unknown;
 try{payload=JSON.parse(await readBounded(req.body,5000));}catch{return error('Invalid or oversized search request.',400);}
 if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).some(k=>!['query','key','freePlanConfirmed'].includes(k)))return error('Invalid search request.',400);
 const {query,key,freePlanConfirmed}=payload as Record<string,unknown>;
 if(freePlanConfirmed!==true)return error('Confirm the Tavily free Researcher plan with pay-as-you-go disabled first.',400);
 if(!validSearchQuery(query)||!validSearchKey(key))return error('Enter a valid Tavily API key and short public query, without secrets.',400);
 try{
  return Response.json(await webSearch(key,query,AbortSignal.any([req.signal,AbortSignal.timeout(18000)])),{headers});
 }catch(e){return error(e instanceof ChatError?e.message:'Search temporarily unavailable.',e instanceof ChatError?e.status:502);}
}
