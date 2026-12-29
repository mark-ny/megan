import {generateImage,validateImageSpec} from '@/lib/image-studio/provider';
import {authorizeImage,imageJson,imageHeaders,imageError} from '@/lib/image-studio/http';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {validProviderKey} from '@/lib/accounts/key-format';
import {ChatError} from '@/lib/intelligence/protocol';
export const dynamic='force-dynamic';
export const maxDuration=300;
export async function POST(req:Request){
 try{
  await authorizeImage(req,true);
  const body=await imageJson(req);const spec=validateImageSpec(body);
  let key:string|undefined;
  if(body.useSavedKey===true){
   if(typeof body.accountId!=='string'||!body.accountId||body.accountId.length>100||body.apiKey!==undefined)throw new ChatError(400,'Choose one verified account key or a session key.');
   key=await getAccountProviderKey('openrouter',body.accountId);
  }else if(body.useSavedKey===false&&typeof body.apiKey==='string')key=body.apiKey.trim();
  if(!validProviderKey('openrouter',key))throw new ChatError(401,'Connect a valid-format OpenRouter key, or sign in and save one in Connections.');
  // Neither guest nor signed-in account may use the legacy workspace owner key.
  const result=await generateImage(spec,key,body.approval,fetch,req.signal);
  return new Response(result.bytes,{headers:{...imageHeaders,'Content-Type':result.mime,'Content-Disposition':'inline','X-Megan-Estimated-Cost-USD':String(result.quote.estimatedUsd),...(result.actualUsd===undefined?{}:{'X-Megan-Actual-Cost-USD':String(result.actualUsd)})}});
 }catch(e){return imageError(e)}
}
