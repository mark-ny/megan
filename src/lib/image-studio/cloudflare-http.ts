import {ChatError} from '../intelligence/protocol';
import {parseCloudflareCredential} from '../accounts/key-format';
import {authorizeImage,imageJson,imageHeaders,imageError} from './http';
import {generateCloudflareImage} from './cloudflare';
type Dependencies={
 resolveSavedCredential:(expectedAccountId:string)=>Promise<string|undefined>;
 generate:(body:Record<string,unknown>,fetcher:typeof fetch,signal?:AbortSignal)=>ReturnType<typeof generateCloudflareImage>;
 transport?:typeof fetch;
};
export function createCloudflareImageHandler(deps:Dependencies){
 return async function POST(req:Request){
  try{
   await authorizeImage(req,true);
   const body=await imageJson(req);
   if(body.confirmFreePlan!==true||body.confirmRemainingAllowance!==true)throw new ChatError(409,'Confirm the Workers Free plan and remaining daily allowance before generating.');
   if(typeof body.prompt!=='string'||!body.prompt.trim()||body.prompt.length>2000)throw new ChatError(400,'Enter an image prompt up to 2,000 characters.');
   const common=['accountId','prompt','confirmFreePlan','confirmRemainingAllowance','useSavedKey'];
   let credentials:{accountId:unknown;apiToken:unknown};
   if(body.useSavedKey===true){
    if(Object.keys(body).some(k=>!common.includes(k))||typeof body.accountId!=='string'||!body.accountId||body.accountId.length>100)throw new ChatError(400,'Choose one saved Cloudflare connection or session credential.');
    const value=await deps.resolveSavedCredential(body.accountId);
    const resolved=parseCloudflareCredential(value);
    if(!resolved)throw new ChatError(401,'Save your Cloudflare account ID and token in Connections first.');
    credentials=resolved;
   }else{
    if((body.useSavedKey!==undefined&&body.useSavedKey!==false)||Object.keys(body).some(k=>![...common,'apiToken'].includes(k)))throw new ChatError(400,'Choose one saved Cloudflare connection or session credential.');
    credentials={accountId:body.accountId,apiToken:body.apiToken};
   }
   const result=await deps.generate({...credentials,prompt:body.prompt,confirmFreePlan:true,confirmRemainingAllowance:true},deps.transport||fetch,req.signal);
   return new Response(result.bytes,{headers:{...imageHeaders,'Content-Type':result.mime,'Content-Disposition':'inline'}});
  }catch(e){return imageError(e)}
 };
}
