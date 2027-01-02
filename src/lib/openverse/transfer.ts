/** Narrow public Freesound preview retrieval, authorized by a short-lived
 * search-issued capability. No credentials, redirects, generic URL proxy,
 * original download endpoints, music or background fetching. */
import {createHmac,timingSafeEqual} from 'node:crypto';
import {AssetError,type AssetResult} from './search';
import {sourceBoundMedia,mediaDescriptor,validMagic} from './client-media';
const TTL=15*60*1000;
export const MAX_PREVIEW_BYTES=3*1024*1024;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail=(status:number,message:string):never=>{throw new AssetError(status,message)};
type Capability={v:1;owner:string;id:string;url:string;sourceUrl:string;license:'cc0'|'by';licenseVersion:string;licenseUrl:string;expires:number};
function signingKey(){
 const raw=process.env.MEGAN_KEY_ENCRYPTION_KEY;
 if(!raw)return null;
 const key=Buffer.from(raw,'base64');if(key.length!==32)return null;
 return createHmac('sha256',key).update('megan-openverse-preview-capability-v1').digest();
}
function hmac(key:Buffer,label:string,input:string){return createHmac('sha256',key).update(label).update('\0').update(input).digest();}
function ownerBinding(key:Buffer,account:string){return hmac(key,'owner',account).toString('base64url');}
function descriptor(p:Capability){
 if(!UUID.test(p.id)||p.v!==1||p.license!=='cc0'&&p.license!=='by')return;
 const licenseUrl=p.license==='cc0'&&p.licenseVersion==='1.0'?'https://creativecommons.org/publicdomain/zero/1.0/':p.license==='by'&&['1.0','2.0','2.5','3.0','4.0'].includes(p.licenseVersion)?'https://creativecommons.org/licenses/by/'+p.licenseVersion+'/':'';
 if(!licenseUrl||p.licenseUrl!==licenseUrl)return;
 return sourceBoundMedia(p.url,'audio-preview','freesound',p.sourceUrl);
}
// Only called with sanitized, positively nonmusical results emitted by
// parseOpenverseResults. A missing preview URL must never acquire a capability.
export function issuePreviewCapability(account:string,result:AssetResult,now=Date.now()){
 const key=signingKey();
 if(!key||result.kind!=='audio'||result.source!=='freesound'||result.downloadKind!=='audio-preview'||!result.previewUrl||result.downloadUrl!==result.previewUrl||(result.license!=='cc0'&&result.license!=='by'))return;
 const p:Capability={v:1,owner:ownerBinding(key,account),id:result.id,url:result.previewUrl,sourceUrl:result.sourceUrl,license:result.license,licenseVersion:result.licenseVersion,licenseUrl:result.licenseUrl,expires:now+TTL};
 if(!descriptor(p))return;
 const body=Buffer.from(JSON.stringify(p)).toString('base64url');
 if(body.length>4000)return;
 return body+'.'+hmac(key,'payload',body).toString('base64url');
}
export function verifyPreviewCapability(account:string,token:unknown,now=Date.now()){
 const key=signingKey();if(!key)return fail(503,'Secure preview transfer is temporarily unavailable. Open the original source instead.');
 if(typeof token!=='string'||token.length>4100||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token))return fail(400,'Invalid preview authorization. Search for the sound again.');
 const [body,sig]=token.split('.');
 const bytes=Buffer.from(sig,'base64url'),expected=hmac(key,'payload',body);
 if(bytes.length!==expected.length||!timingSafeEqual(bytes,expected))return fail(403,'Preview authorization is invalid. Search for the sound again.');
 let p:Capability;try{p=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));}catch{return fail(403,'Preview authorization is invalid. Search for the sound again.')}
 if(!p||p.owner!==ownerBinding(key,account)||!Number.isSafeInteger(p.expires)||p.expires<=now||p.expires>now+TTL)return fail(403,'Preview authorization expired or belongs to another account. Search for the sound again.');
 const desc=descriptor(p);if(!desc)return fail(403,'Unsupported preview authorization.');
 return desc;
}
/** Warm-instance, fail-closed bounds (not a distributed billing guarantee).
 * At most 36 x 3 MiB/day global and 12 x 3 MiB/day per account.
 * Concurrent requests reserve their full request budget before download. */
export function createPreviewLimiter(now=Date.now){
 let day='',total=0;const users=new Map<string,{count:number;last:number}>();
 return (id:string)=>{const stamp=now(),today=new Date(stamp).toISOString().slice(0,10);if(day!==today){day=today;total=0;users.clear();}
  const previous=users.get(id);
  if(total>=36||(previous?.count||0)>=12||previous&&stamp-previous.last<500)return false;
  total++;users.set(id,{count:(previous?.count||0)+1,last:stamp});return true;
 };
}
export async function retrievePreview(desc:ReturnType<typeof verifyPreviewCapability>,signal:AbortSignal,transport:typeof fetch=fetch){
 const checked=mediaDescriptor(desc.url,'audio-preview');
 if(!checked||checked.mime!==desc.mime||checked.extension!==desc.extension)return fail(403,'Unsupported preview format.');
 const combined=AbortSignal.any([signal,AbortSignal.timeout(12_000)]);
 if(combined.aborted)return fail(408,'Preview transfer cancelled.');
 let r:Response;try{r=await transport(checked.url,{method:'GET',headers:{Accept:checked.mime,'User-Agent':'Megan-Openverse-Preview/1.0'},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:combined});}
 catch{return fail(503,'The public Freesound preview could not be reached. Try the original source.')}
 const reject=async(code:number,message:string)=>{await r.body?.cancel().catch(()=>{});return fail(code,message)};
 if(r.status===401||r.status===402||r.status===403)return reject(403,'Freesound declined this preview request. Open the original source; no access bypass or paid fallback was attempted.');
 if(r.status===429)return reject(429,'Freesound preview limit reached. Try later.');
 if(r.status!==200||r.redirected||r.url&&r.url!==checked.url)return reject(502,'This preview is no longer available at its verified address. Open the original source.');
 const type=r.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase(),length=r.headers.get('Content-Length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_PREVIEW_BYTES))return reject(413,'The public preview exceeds the 3 MiB transfer limit. Open the original source.');
 if(type!==checked.mime||!r.body)return reject(415,'Freesound returned an unsupported preview format. Open the original source.');
 const reader=r.body.getReader();const chunks:Uint8Array<ArrayBuffer>[]=[];const header=new Uint8Array(16);let headerSize=0,size=0;
 try{
  for(;;){if(combined.aborted)return fail(408,'Preview transfer cancelled.');const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>MAX_PREVIEW_BYTES)return fail(413,'The public preview exceeds the 3 MiB transfer limit. Open the original source.');
   if(headerSize<header.length){const part=value.subarray(0,header.length-headerSize);header.set(part,headerSize);headerSize+=part.length;}
   chunks.push(new Uint8Array(value));
  }
  if(combined.aborted)return fail(408,'Preview transfer cancelled.');
  if(!size||!validMagic(header.subarray(0,headerSize),checked.mime))return fail(415,'Preview bytes do not match the declared audio format.');
  return new Blob(chunks,{type:checked.mime});
 }catch(e){if(e instanceof AssetError)throw e;return fail(503,'The Freesound preview transfer stopped before the file completed. Try again later.')}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
