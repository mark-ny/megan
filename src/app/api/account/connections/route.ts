import {sameOrigin} from '@/lib/accounts/origin';
import {currentAccount} from '@/lib/accounts/auth';
import {saveAccountKeys} from '@/lib/accounts/vault';
import {validProviderKey,providerKeyFormatError,type KeyProvider} from '@/lib/accounts/key-format';
import {readBounded} from '@/lib/intelligence/protocol';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
const error=(message:string,status:number)=>Response.json({error:message},{headers,status});
export async function POST(req:Request){
 if(!sameOrigin(req,true))return error('Cross-origin request rejected.',403);
 if(!req.headers.get('content-type')?.startsWith('application/json'))return error('Expected JSON.',415);
 const account=await currentAccount();if(!account)return error('Sign in with a verified account.',401);
 let body:unknown;try{body=JSON.parse(await readBounded(req.body,3000));}catch{return error('Invalid request.',400)}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>k!=='openrouter'&&k!=='google'&&k!=='accountId'))return error('Invalid request.',400);
 const record=body as Record<string,unknown>;if(record.accountId!==account.id)return error('Your sign-in changed. Refresh Megan.',409);const keys:Partial<Record<KeyProvider,string|null>>={};
 for(const p of ['openrouter','google'] as const){if(!(p in record))continue;const v=record[p];if(v===null)keys[p]=null;else if(validProviderKey(p,v))keys[p]=v;else return error(providerKeyFormatError(p),400);}
 try{return Response.json({keys:await saveAccountKeys(account.id,keys)},{headers});}catch{return error('Could not update the private vault.',503)}
}
