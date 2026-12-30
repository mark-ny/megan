import {sameOrigin} from './origin';
import {validProviderKey,providerKeyFormatError,cloudflareCredential,type KeyProvider} from './key-format';
import {readBounded} from '../intelligence/protocol';
import type {KeyStatus} from './vault';
type Dependencies={
 currentAccount:()=>Promise<{id:string}|null>;
 saveAccountKeys:(accountId:string,keys:Partial<Record<KeyProvider,string|null>>,tavilyFreePlanConfirmed?:boolean)=>Promise<KeyStatus>;
};
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
const error=(message:string,status:number)=>Response.json({error:message},{headers,status});
export function createConnectionsHandler(deps:Dependencies){
 return async function POST(req:Request){
  if(!sameOrigin(req,true))return error('Cross-origin request rejected.',403);
  if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return error('Expected JSON.',415);
  const account=await deps.currentAccount();if(!account)return error('Sign in with a verified account.',401);
  let body:unknown;try{body=JSON.parse(await readBounded(req.body,3000));}catch{return error('Invalid request.',400)}
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['openrouter','google','tavily','tavilyFreePlanConfirmed','accountId','cloudflare'].includes(k)))return error('Invalid request.',400);
  const record=body as Record<string,unknown>;
  if(record.accountId!==account.id)return error('Your sign-in changed. Refresh Megan.',409);
  const keys:Partial<Record<KeyProvider,string|null>>={};
  for(const p of ['openrouter','google','tavily'] as const){
   if(!(p in record))continue;
   const v=record[p];if(v===null)keys[p]=null;else if(validProviderKey(p,v))keys[p]=v;else return error(providerKeyFormatError(p),400);
  }
  if('cloudflare' in record){
   if(record.cloudflare===null)keys.cloudflare=null;
   else {const value=cloudflareCredential(record.cloudflare);if(!value)return error(providerKeyFormatError('cloudflare'),400);keys.cloudflare=value;}
  }
  const confirming=typeof keys.tavily==='string';
  if(confirming&&record.tavilyFreePlanConfirmed!==true)return error('Confirm the Tavily free Researcher plan with pay-as-you-go disabled first.',400);
  if(!confirming&&record.tavilyFreePlanConfirmed!==undefined)return error('Free-plan confirmation applies only when saving a Tavily key.',400);
  try{return Response.json({keys:await deps.saveAccountKeys(account.id,keys,confirming)},{headers});}
  catch{return error('Could not update the private vault.',503)}
 };
}
