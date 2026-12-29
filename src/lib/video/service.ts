import {createPublicMetadataCache} from '../public-metadata-cache';
import {estimate,normalizeCatalog,validateInput,VideoError,type VideoInput} from './catalog';
import {digestInput,nonce,ownerBinding,seal,unseal,type Owner,type QuoteReceipt,type JobReceipt} from './security';
const origin='https://openrouter.ai';
const base=origin+'/api/v1/videos';
const quoteTTL=10*60_000,jobTTL=24*60*60_000;
export const MAX_VIDEO_BYTES=64*1024*1024;
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const jobIdPattern=/^gen-vid-[A-Za-z0-9_-]{5,140}$/;
const statuses=['pending','in_progress','completed','failed','cancelled','expired'] as const;
type Status=typeof statuses[number];
export type PublicStatus={status:Status;stage:string|null;progress:number|null;finalCostUsd:number|null;downloadable:boolean;byok:boolean;estimatedCostUsd:number;model:string;expiresAt:number|null};
function safeURL(value:unknown,id:string,content=false):string {
  try {
    if(typeof value!=='string'||!jobIdPattern.test(id))throw Error();
    const url=new URL(value);
    const expected='/api/v1/videos/'+id+(content?'/content':'');
    if(url.origin!==origin||url.username||url.password||url.hash||url.pathname!==expected||(!content&&url.search)||(content&&url.search!==''&&url.search!=='?index=0'))throw Error();
    return url.toString();
  }catch{throw new VideoError(502,'Provider returned an invalid video receipt.');}
}
async function jsonBounded(response:Response,limit=1_000_000):Promise<unknown> {
  if(!response.body)throw new VideoError(502,'Provider returned no data.');
  const reader=response.body.getReader();let n=0;
  const decoder=new TextDecoder();let text='';
  try{for(;;){const result=await reader.read();if(result.done)break;n+=result.value.byteLength;if(n>limit)throw new VideoError(502,'Provider response is too large.');text+=decoder.decode(result.value,{stream:true});}return JSON.parse(text+decoder.decode());}
  catch(error){if(error instanceof VideoError)throw error;throw new VideoError(502,'Provider returned invalid data.');}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
async function fetchVideoCatalog(transport:typeof fetch, signal:AbortSignal=AbortSignal.timeout(12_000)){
  try {
    const r=await transport(base+'/models',{cache:'no-store',redirect:'error',signal});
    if(!r.ok)throw Error();return normalizeCatalog(await jsonBounded(r));
  }catch{throw new VideoError(503,'Live video model prices are unavailable. No generation was submitted.');}
}
// Only anonymous display metadata, without a vault secret, owner, or provider key.
const publicVideoCatalog=createPublicMetadataCache(signal=>fetchVideoCatalog(fetch,signal),20_000,12_000);
export async function readPublicVideoCatalog(signal?:AbortSignal){
  const {value,checkedAt}=await publicVideoCatalog.read(signal);
  return {models:value,checkedAt:new Date(checkedAt).toISOString()};
}
export function createVideoService(transport:typeof fetch=fetch,encoded:string,now=Date.now) {
  const common={cache:'no-store',redirect:'error'} as const;
  // Quotes and submit always fetch current prices; never use the display cache.
  async function catalog(){return fetchVideoCatalog(transport);}
  async function quote(raw:unknown,owner:Owner){
    const input=validateInput(raw),{model,cost}=estimate(await catalog(),input),expires=now()+quoteTTL;
    const receipt:QuoteReceipt={v:1,kind:'quote',owner:ownerBinding(owner,encoded),expires,nonce:nonce(),digest:digestInput(input),cost};
    return {quote:seal(receipt,encoded),expiresAt:expires,model:model.name,estimatedCostUsd:cost/1e6,duration:input.duration,resolution:input.resolution,aspectRatio:input.aspectRatio,referenceImage:Boolean(input.frame),provider:'OpenRouter'};
  }
  async function submit(raw:unknown,token:unknown,confirmed:unknown,owner:Owner) {
    if(confirmed!==true)throw new VideoError(400,'Confirm the specific paid video estimate before submitting.');
    const input=validateInput(raw),receipt=unseal<QuoteReceipt>(token,'quote',owner,encoded,now());
    if(receipt.digest!==digestInput(input))throw new VideoError(409,'Video settings changed. Review a new quote.');
    const {model,cost}=estimate(await catalog(),input);
    if(receipt.cost!==cost)throw new VideoError(409,'Provider price changed. Review a new quote.');
    const body={model:input.model,prompt:input.prompt,duration:input.duration,resolution:input.resolution,aspect_ratio:input.aspectRatio,...(model.audioToggle?{generate_audio:false}:{}),...(input.frame?{frame_images:[{type:'image_url',image_url:{url:input.frame},frame_type:'first_frame'}]}:{})};
    let r:Response;
    try {
      r=await transport(base,{...common,method:'POST',headers:{Authorization:'Bearer '+owner.key,'Content-Type':'application/json','Idempotency-Key':'megan-video-'+receipt.nonce},body:JSON.stringify(body),signal:AbortSignal.timeout(20_000)});
    }catch{throw new VideoError(503,'Submission outcome is unknown. Retry only this exact confirmed quote; check OpenRouter Activity before creating another job.',true);}
    if(!r.ok){
      await r.body?.cancel().catch(()=>{});
      if(r.status>=500||r.status===409||r.status===422)throw new VideoError(503,'Submission outcome is unresolved. Recover this confirmed quote only; do not make a new paid job.',true);
      throw new VideoError(r.status===402?402:r.status===401||r.status===403?401:400,r.status===402?'OpenRouter credits or key limit are insufficient.':r.status===401||r.status===403?'OpenRouter rejected the provided key.':'Provider rejected the selected generation. Verify the model settings.');
    }
    try {
      const data=await jsonBounded(r,64_000);
      if(!record(data)||typeof data.id!=='string'||!jobIdPattern.test(data.id))throw Error();
      const pollingUrl=safeURL(data.polling_url,data.id);
      const job:JobReceipt={v:1,kind:'job',owner:ownerBinding(owner,encoded),expires:now()+jobTTL,id:data.id,pollingUrl,model:input.model,cost};
      return {job:seal(job,encoded),status:'pending' as const,model:job.model,estimatedCostUsd:cost/1e6};
    }catch{throw new VideoError(503,'Job receipt is unresolved. Recover the original confirmed quote before making any new paid job.',true);}
  }
  async function pollJob(token:unknown,owner:Owner) {
    const job=unseal<JobReceipt>(token,'job',owner,encoded,now());
    const url=safeURL(job.pollingUrl,job.id);
    let r:Response;
    try {r=await transport(url,{...common,headers:{Authorization:'Bearer '+owner.key},signal:AbortSignal.timeout(15_000)});}
    catch{throw new VideoError(503,'Status temporarily unavailable. Your existing job was not resubmitted.');}
    if(!r.ok){await r.body?.cancel().catch(()=>{});throw new VideoError(r.status===429?429:503,'Status temporarily unavailable. Retry polling the same job.');}
    const data=await jsonBounded(r,64_000);
    if(!record(data)||data.id!==job.id||!statuses.includes(data.status as Status))throw new VideoError(502,'Provider returned an invalid job status.');
    let contentUrl:string|null=null;
    if(data.status==='completed'&&Array.isArray(data.unsigned_urls)&&data.unsigned_urls.length)contentUrl=safeURL(data.unsigned_urls[0],job.id,true);
    const usage=record(data.usage)?data.usage:null;
    const rawCost=usage?.cost;
    const status:PublicStatus={status:data.status as Status,stage:['submitting','queued_at_provider','generating','finalizing'].includes(data.status_detail as string)?data.status_detail as string:null,
      progress:typeof data.progress==='number'&&Number.isFinite(data.progress)&&data.progress>=0&&data.progress<=100?data.progress:null,
      finalCostUsd:typeof rawCost==='number'&&Number.isFinite(rawCost)&&rawCost>=0?rawCost:null,
      downloadable:contentUrl!==null,byok:usage?.is_byok===true,estimatedCostUsd:job.cost/1e6,model:job.model,
      expiresAt:typeof data.expires_at==='number'&&Number.isFinite(data.expires_at)?data.expires_at*1000:null};
    return {status,contentUrl};
  }
  async function status(token:unknown,owner:Owner){return (await pollJob(token,owner)).status;}
  async function download(token:unknown,owner:Owner) {
    const p=await pollJob(token,owner);
    if(!p.contentUrl)throw new VideoError(409,'Video is not ready or has no available MP4 output.');
    let r:Response;try{r=await transport(p.contentUrl,{...common,headers:{Authorization:'Bearer '+owner.key},signal:AbortSignal.timeout(50_000)});}
    catch{throw new VideoError(503,'Unable to download. Retry the existing job.');}
    if(!r.ok||!r.body||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='video/mp4'||Number(r.headers.get('content-length')||0)>MAX_VIDEO_BYTES){await r.body?.cancel().catch(()=>{});throw new VideoError(502,'The provider did not return an MP4 within the 64 MB studio limit.');}
    // Verify the MP4 file signature before forwarding any bytes; bound streamed size.
    const reader=r.body.getReader();let first:Uint8Array;
    try{
      const parts:Uint8Array[]=[];let total=0;
      while(total<12){const part=await reader.read();if(part.done)break;parts.push(part.value);total+=part.value.byteLength;}
      first=new Uint8Array(total);let pos=0;for(const part of parts){first.set(part,pos);pos+=part.byteLength;}
      if(total<12||total>MAX_VIDEO_BYTES||String.fromCharCode(...first.subarray(4,8))!=='ftyp')throw Error();
    }catch{await reader.cancel().catch(()=>{});reader.releaseLock();throw new VideoError(502,'Invalid MP4 container from provider.');}
    let size=first.length;
    const body=new ReadableStream<Uint8Array>({
      start(c){c.enqueue(first);},
      async pull(c){try{const result=await reader.read();if(result.done){reader.releaseLock();c.close();return;}size+=result.value.byteLength;if(size>MAX_VIDEO_BYTES){await reader.cancel().catch(()=>{});reader.releaseLock();c.error(Error('Video exceeds limit'));return;}c.enqueue(result.value);}catch(e){await reader.cancel().catch(()=>{});try{reader.releaseLock()}catch{}c.error(e);}},
      async cancel(){await reader.cancel().catch(()=>{});try{reader.releaseLock()}catch{}},
    });
    return body;
  }
  return {catalog,quote,submit,status,download};
}
