import {sameOrigin} from '../accounts/origin';
import {readBounded,ChatError} from '../intelligence/protocol';
import {validSearchKey,validSearchQuery,type WebEvidence} from './sources';
type SearchDependencies={
 workspaceAuthorized:(req:Request)=>Promise<boolean>;
 workspaceIsPrivate:()=>boolean;
 getStoredSearchKey:(accountId:string)=>Promise<string|undefined>;
 webSearch:(key:string,query:string,signal:AbortSignal)=>Promise<WebEvidence>;
};
const headers={'Cache-Control':'private, no-store','Vary':'Origin, Cookie','X-Content-Type-Options':'nosniff'};
const error=(message:string,status:number)=>Response.json({error:message},{headers,status});
export function createSearchHandler(deps:SearchDependencies){
 return async function POST(req:Request){
  if(!sameOrigin(req,true))return error('Cross-origin search requests are not allowed.',403);
  if(deps.workspaceIsPrivate()&&!await deps.workspaceAuthorized(req))return error('Private workspace sign-in required.',401);
  if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return error('Expected JSON.',415);
  let payload:unknown;
  try{payload=JSON.parse(await readBounded(req.body,5000));}catch{return error('Invalid or oversized search request.',400);}
  if(!payload||typeof payload!=='object'||Array.isArray(payload))return error('Invalid search request.',400);
  const body=payload as Record<string,unknown>;
  if(!validSearchQuery(body.query))return error('Enter a short public search query, without secrets.',400);
  try{
   let key:string|undefined;
   if('accountId' in body){
    if(Object.keys(body).some(k=>!['query','accountId'].includes(k))||typeof body.accountId!=='string'||!body.accountId||body.accountId.length>100)return error('Invalid stored-key search request.',400);
    // This helper independently verifies the current account and persisted free-plan assertion.
    key=await deps.getStoredSearchKey(body.accountId);
    if(!validSearchKey(key))return error('Save a Tavily free-plan key in Connections before searching.',401);
   }else{
    if(Object.keys(body).some(k=>!['query','key','freePlanConfirmed'].includes(k)))return error('Invalid search request.',400);
    if(body.freePlanConfirmed!==true)return error('Confirm the Tavily free Researcher plan with pay-as-you-go disabled first.',400);
    if(!validSearchKey(body.key))return error('Enter a valid Tavily API key.',400);
    key=body.key;
   }
   // Only the explicitly entered query reaches Tavily; never messages or attachments.
   return Response.json(await deps.webSearch(key,body.query,AbortSignal.any([req.signal,AbortSignal.timeout(18000)])),{headers});
  }catch(e){return error(e instanceof ChatError?e.message:'Search temporarily unavailable.',e instanceof ChatError?e.status:502);}
 };
}
