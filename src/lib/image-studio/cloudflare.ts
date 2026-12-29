import {ChatError,readBounded} from '../intelligence/protocol';
import {decodeImageResponse} from './provider';
export const CF_IMAGE_MODEL='@cf/black-forest-labs/flux-1-schnell';
export function validateCloudflareImage(raw:Record<string,unknown>){
 const accountId=raw.accountId,token=raw.apiToken,prompt=raw.prompt;
 if(typeof accountId!=='string'||!/^[0-9a-f]{32}$/i.test(accountId)||typeof token!=='string'||!(/^[A-Za-z0-9_-]{20,200}$/).test(token)||typeof prompt!=='string'||!prompt.trim()||prompt.length>2000)throw new ChatError(400,'Enter a valid-format Cloudflare account ID, scoped token and prompt.');
 if(raw.confirmFreePlan!==true||raw.confirmRemainingAllowance!==true)throw new ChatError(409,'Confirm the Workers Free plan and remaining daily allowance before generating.');
 return {accountId,token,prompt:prompt.trim()};
}
export async function generateCloudflareImage(raw:Record<string,unknown>,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 const {accountId,token,prompt}=validateCloudflareImage(raw);
 const timeout=AbortSignal.timeout(265_000);
 // Fixed provider, fixed model, fixed diffusion steps; no user-supplied URL, no gateway, no retry or fallback.
 const response=await fetcher('https://api.cloudflare.com/client/v4/accounts/'+accountId+'/ai/run/'+CF_IMAGE_MODEL,{method:'POST',redirect:'error',cache:'no-store',signal:signal?AbortSignal.any([signal,timeout]):timeout,headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({prompt,steps:4})});
 if(!response.ok)throw new ChatError(response.status===401||response.status===403?401:response.status===429?429:502,'Cloudflare refused the request or returned a quota/error response. Check the provider dashboard; no fallback occurred.');
 const body=JSON.parse(await readBounded(response.body,6_000_000));
 if(body?.success!==true||typeof body?.result?.image!=='string')throw new ChatError(502,'Cloudflare did not return an inline image. Check account usage before retrying.');
 return decodeImageResponse({data:[{b64_json:body.result.image}]});
}
