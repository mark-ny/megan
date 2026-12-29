import {readBounded,ChatError} from '../intelligence/protocol';
import {parseProviderResults,validSearchKey,validSearchQuery,type WebEvidence} from './sources';

export async function webSearch(key:string,query:string,signal:AbortSignal,transport:typeof fetch=fetch):Promise<WebEvidence>{
 if(!validSearchKey(key)||!validSearchQuery(query))throw new ChatError(400,'Enter a valid Tavily key and a short public search query.');
 let r:Response;
 try{
  r=await transport('https://api.tavily.com/search',{
   method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,Accept:'application/json'},
   body:JSON.stringify({query,search_depth:'basic',auto_parameters:false,max_results:5,include_answer:false,include_raw_content:false,include_images:false,include_usage:true}),
   redirect:'error',cache:'no-store',signal
  });
 }catch{throw new ChatError(502,'Web search could not connect. No search result was attached. Try again when available.');}
 if(!r.ok){
  void r.body?.cancel().catch(()=>{});
  if(r.status===401||r.status===403)throw new ChatError(401,'Tavily rejected the key. Check your free-plan API key.');
  if(r.status===402||r.status===429||r.status===432||r.status===433)throw new ChatError(429,'Search credit or rate limit reached. Check your free Tavily allowance; no paid fallback was attempted.');
  throw new ChatError(502,'Web search is temporarily unavailable. No search result was attached.');
 }
 try{
  const data:unknown=JSON.parse(await readBounded(r.body,250_000));
  const evidence=parseProviderResults(data,query);
  if(!evidence.sources.length)throw new ChatError(404,'No usable sources were found. Try a more specific public query.');
  return evidence;
 }catch(e){
  if(e instanceof ChatError)throw e;
  throw new ChatError(502,'Search returned invalid results. No search result was attached.');
 }
}
