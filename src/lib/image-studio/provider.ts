import {createPublicMetadataCache} from '../public-metadata-cache';
import {createHash} from 'node:crypto';
import {ChatError,readBounded} from '../intelligence/protocol';
import {IMAGE_BYTES_MAX,IMAGE_PROMPT_MAX,IMAGE_RATIOS,type ImageCatalog,type ImageModel,type ImageQuote,type ImageRatio,type ImageSpec} from './types';

const BASE='https://openrouter.ai/api/v1/images';
const MAX_META=2_000_000;
const MODEL_ID=/^[A-Za-z0-9_.-]{1,80}\/[A-Za-z0-9_.-]{1,100}(?::free)?$/;
const PROVIDER_TAG=/^[A-Za-z0-9_.-]{1,80}(?:\/[A-Za-z0-9_.-]{1,80})?$/;
type RecordValue=Record<string,unknown>;
const record=(v:unknown):RecordValue|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as RecordValue:null;
const str=(v:unknown,max=120)=>typeof v==='string'&&v.length<=max?v:null;
const enumValues=(v:unknown)=>{const x=record(v);return x?.type==='enum'&&Array.isArray(x.values)?x.values.filter((s):s is string=>typeof s==='string'):null;};
const range=(v:unknown)=>{const x=record(v);return x?.type==='range'&&typeof x.min==='number'&&typeof x.max==='number'?{min:x.min,max:x.max}:null;};
const modal=(v:unknown,type:string)=>(Array.isArray(v)&&v.some((x)=>record(x)?.type===type));
const safeText=(v:unknown)=>typeof v==='string'?v.slice(0,100):'';
const endpointPath=(model:string)=>model.split('/').map(encodeURIComponent).join('/');
export function validImageModelId(v:unknown):v is string{return typeof v==='string'&&MODEL_ID.test(v)&&v.length<=184&&!v.split('/').some(part=>part==='.'||part==='..')}

export function validateImageSpec(raw:unknown):ImageSpec {
 const x=record(raw);
 if(!x||!validImageModelId(x.modelId)||typeof x.prompt!=='string'||!x.prompt.trim()||x.prompt.length>IMAGE_PROMPT_MAX||!IMAGE_RATIOS.includes(x.ratio as ImageRatio)||typeof x.freeOnly!=='boolean')throw new ChatError(400,'Choose an image model, aspect ratio and prompt of 1–2,000 characters.');
 if(x.freeOnly&&!x.modelId.endsWith(':free'))throw new ChatError(400,'Free-only mode requires a live :free image model.');
 return {modelId:x.modelId,prompt:x.prompt.trim(),ratio:x.ratio as ImageRatio,freeOnly:x.freeOnly};
}

export function parseImageModels(raw:unknown):ImageModel[]{
 const r=record(raw);
 if(!Array.isArray(r?.data))throw new ChatError(502,'OpenRouter image catalog unavailable.');
 const seen=new Set<string>(), result:ImageModel[]=[];
 for(const v of r.data.slice(0,200)){
  const m=record(v);if(!m||!validImageModelId(m.id)||seen.has(m.id))continue;
  // The dedicated endpoint must independently advertise genuine image output, not vision input.
  if(!modal(m.input_modalities,'text')||!modal(m.output_modalities,'image'))continue;
  const s=record(m.supported_parameters);if(!s)continue;
  const refs=range(s.input_references);if(refs&&refs.min>0)continue;
  const ratios=enumValues(s.aspect_ratio);
  const supported=IMAGE_RATIOS.filter(ratio=>ratios?.includes(ratio));
  if(!supported.length)continue;
  seen.add(m.id);
  result.push({id:m.id,name:safeText(m.name)||m.id,freeVariant:m.id.endsWith(':free'),ratios:supported});
 }
 // Free variants first, then documented, selected simple fixed-price choices; all others remain quoteable.
 const priority=['bytedance-seed/seedream-4.5','sourceful/riverflow-v2.7-pro'];
 const rank=(id:string)=>{const p=priority.indexOf(id);return p<0?99:p};
 return result.sort((a,b)=>Number(b.freeVariant)-Number(a.freeVariant)||rank(a.id)-rank(b.id)||a.name.localeCompare(b.name));
}

async function jsonGet(url:string,fetcher:typeof fetch,signal?:AbortSignal):Promise<unknown>{
 const timeout=AbortSignal.timeout(12_000);
 const response=await fetcher(url,{cache:'no-store',redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout,headers:{accept:'application/json'}});
 if(!response.ok)throw new ChatError(502,'Live image model metadata unavailable. Try refreshing the catalog.');
 try{return JSON.parse(await readBounded(response.body,MAX_META))}catch{throw new ChatError(502,'Invalid image model metadata. No generation was started.')}
}

export async function getImageCatalog(fetcher:typeof fetch=fetch,signal?:AbortSignal):Promise<ImageCatalog>{
 const models=parseImageModels(await jsonGet(BASE+'/models',fetcher,signal));
 return {checkedAt:new Date().toISOString(),models,freeCount:models.filter(m=>m.freeVariant).length};
}

// Display-only catalog, never use this snapshot for any quote or generation.
const publicImageCatalog=createPublicMetadataCache(signal=>getImageCatalog(fetch,signal),20_000,12_000);
export async function readPublicImageCatalog(signal?:AbortSignal){
 return (await publicImageCatalog.read(signal)).value;
}

type Candidate={providerTag:string;providerName:string;estimatedUsd:number;resolution?:string;format?:'png'|'jpeg'|'webp'};

function candidate(v:unknown,spec:ImageSpec):Candidate|null{
 const e=record(v);if(!e||typeof e.provider_tag!=='string'||!PROVIDER_TAG.test(e.provider_tag)||!modal(e.input_modalities,'text')||!modal(e.output_modalities,'image'))return null;
 const s=record(e.supported_parameters);if(!s)return null;
 if(!enumValues(s.aspect_ratio)?.includes(spec.ratio))return null;
 const refs=range(s.input_references);if(refs&&refs.min>0)return null;
 const n=range(s.n);if(!n||n.min>1||n.max<1)return null; // one output only
 const res=enumValues(s.resolution);
 // Prefer the smallest documented standard resolution. Variable-resolution pricing is excluded.
 const resolution=res?.find(v=>v.toUpperCase()==='1K');
 if(s.resolution!==undefined&&!resolution)return null;
 const formats=enumValues(s.output_format);
 const format= (['png','jpeg','webp'] as const).find(f=>formats?.includes(f));
 if(s.output_format!==undefined&&!format)return null;
 if(!Array.isArray(e.pricing)||!e.pricing.length||e.pricing.length>30)return null;
 let cost:number|undefined,baseCost:number|undefined,variantCost:number|undefined;
 for(const raw of e.pricing){
  const p=record(raw);
  if(!p||typeof p.billable!=='string'||typeof p.unit!=='string'||typeof p.cost_usd!=='number'||!Number.isFinite(p.cost_usd)||p.cost_usd<0||p.cost_usd>100)return null;
  if(p.billable==='output_image'){
   if(p.unit!=='image')return null; // megapixel, token or other variable billing excluded
   if(p.variant===undefined||p.variant===null){
    if(baseCost!==undefined)return null;
    baseCost=p.cost_usd;
   }else if(typeof p.variant==='string'&&resolution&&p.variant.toLowerCase()===resolution.toLowerCase()){
    if(variantCost!==undefined)return null;
    variantCost=p.cost_usd;
   }else if(typeof p.variant!=='string'||!resolution)return null;
  }else if(p.billable==='input_image'&&p.unit==='image'){
   // This release is text-to-image only: source images are never sent.
   continue;
  }else if(p.cost_usd!==0)return null; // don't estimate unbounded input/output tokens, requests, or unknown charges
 }
 cost=variantCost??baseCost;
 if(cost===undefined)return null;
 if((spec.freeOnly||spec.modelId.endsWith(':free'))&&cost!==0)return null;
 // A free label requires both a live free variant and a zero-price endpoint.
 if(cost===0&&!spec.modelId.endsWith(':free'))return null;
 return {providerTag:e.provider_tag,providerName:safeText(e.provider_name)||e.provider_tag,estimatedUsd:cost,resolution,format};
}

export function chooseImageEndpoint(raw:unknown,spec:ImageSpec):Candidate|null{
 const r=record(raw);if(!r||r.id!==spec.modelId||!Array.isArray(r.endpoints))return null;
 const tags=new Map<string,number>();
 for(const v of r.endpoints){const tag=record(v)?.provider_tag;if(typeof tag==='string')tags.set(tag,(tags.get(tag)||0)+1);}
 const eligible=r.endpoints.map(v=>candidate(v,spec)).filter((v):v is Candidate=>!!v&&tags.get(v.providerTag)===1);
 return eligible.sort((a,b)=>a.estimatedUsd-b.estimatedUsd||a.providerTag.localeCompare(b.providerTag))[0]??null;
}

export async function quoteImage(spec:ImageSpec,fetcher:typeof fetch=fetch,signal?:AbortSignal):Promise<ImageQuote>{
 // Do not trust client-supplied catalog, price, provider tag or URLs.
 const stop=new AbortController();
 const combined=signal?AbortSignal.any([signal,stop.signal]):stop.signal;
 // Independent credentialless metadata lookups; preserve the original catalog
 // error precedence and cancel the endpoint if the chosen model is not listed.
 const endpoint=jsonGet(BASE+'/models/'+endpointPath(spec.modelId)+'/endpoints',fetcher,combined)
  .then(value=>({ok:true as const,value}),error=>({ok:false as const,error}));
 try {
  const catalog=await getImageCatalog(fetcher,combined);
  const listed=catalog.models.find(m=>m.id===spec.modelId&&m.ratios.includes(spec.ratio));
  if(!listed)throw new ChatError(404,'This image model or aspect ratio is not currently available.');
  const meta=await endpoint;if(!meta.ok)throw meta.error;
  const c=chooseImageEndpoint(meta.value,spec);
 if(!c)throw new ChatError(422,'No verified fixed-price endpoint supports this request. Choose another image model; no generation was started.');
 const quoteId=createHash('sha256').update(JSON.stringify({spec,modelId:spec.modelId,...c})).digest('hex');
 return {quoteId,modelId:spec.modelId,ratio:spec.ratio,...c,checkedAt:new Date().toISOString(),free:c.estimatedUsd===0&&listed.freeVariant};
 } finally { stop.abort(); }
}

export function confirmImageQuote(raw:unknown,actual:ImageQuote){
 const q=record(raw);
 if(!q||q.quoteId!==actual.quoteId||q.estimatedUsd!==actual.estimatedUsd||q.confirmed!==true||(!actual.free&&q.paidConfirmed!==true)){
  throw new ChatError(409,'Quote changed or consent is missing. Review a fresh quote before generating.');
 }
}
function sniffImage(bytes:Uint8Array):'image/png'|'image/jpeg'|'image/webp'|null{
 if(bytes.length>=24&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)&&String.fromCharCode(...bytes.slice(12,16))==='IHDR')return 'image/png';
 if(bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217)return 'image/jpeg';
 if(bytes.length>=16&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
 return null;
}
export function decodeImageResponse(raw:unknown){
 const r=record(raw);if(!Array.isArray(r?.data)||r.data.length!==1)throw new ChatError(502,'Provider did not return exactly one inline image. Check your provider activity before retrying.');
 const image=record(r.data[0]);
 // Never retrieve a provider-supplied URL; only accept raster bytes in the authenticated response.
 const b64=image?.b64_json;
 if(typeof b64!=='string'||b64.length>4*Math.ceil(IMAGE_BYTES_MAX/3)||b64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))throw new ChatError(502,'Provider did not return a supported inline image within 4 MB. It may still charge for the request.');
 const bytes=Uint8Array.from(Buffer.from(b64,'base64'));
 if(bytes.length>IMAGE_BYTES_MAX)throw new ChatError(502,'Generated image exceeded the download limit. It may still be billed.');
 const mime=sniffImage(bytes);
 if(!mime||(typeof image?.media_type==='string'&&image.media_type!==mime))throw new ChatError(502,'Provider returned an unsupported image format. It may still be billed.');
 const usage=record(r.usage);
 const actualUsd=typeof usage?.cost==='number'&&Number.isFinite(usage.cost)&&usage.cost>=0?usage.cost:undefined;
 return {bytes,mime,actualUsd};
}
export async function generateImage(spec:ImageSpec,key:string,approval:unknown,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 const actual=await quoteImage(spec,fetcher,signal);confirmImageQuote(approval,actual);
 if(spec.freeOnly&&!actual.free)throw new ChatError(409,'Free-only mode will not send a paid generation.');
 const timeout=AbortSignal.timeout(265_000);const combined=signal?AbortSignal.any([signal,timeout]):timeout;
 const response=await fetcher(BASE,{method:'POST',cache:'no-store',redirect:'error',signal:combined,headers:{'content-type':'application/json',authorization:'Bearer '+key,accept:'application/json'},body:JSON.stringify({model:actual.modelId,prompt:spec.prompt,aspect_ratio:actual.ratio,n:1,response_format:'b64_json',...(actual.resolution?{resolution:actual.resolution}:{}),...(actual.format?{output_format:actual.format}:{}),provider:{only:[actual.providerTag],allow_fallbacks:false}})});
 if(!response.ok){
  const status=response.status;
  throw new ChatError(status===401||status===403?401:status===402?402:status===429?429:502,status===401||status===403?'Provider denied the key or model access.':status===402?'Insufficient provider credits.':status===429?'Provider rate or quota limit reached. No fallback was attempted.':'Image generation failed. Review provider activity before retrying.');
 }
 const result=decodeImageResponse(JSON.parse(await readBounded(response.body,6_000_000)));
 return {...result,quote:actual};
}
