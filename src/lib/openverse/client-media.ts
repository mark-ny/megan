/** Explicit browser transfers. Public audio has a signed same-origin fallback for unreadable transport only; images remain direct. */
export type DownloadKind='audio-preview'|'image-original';
export const MAX_MEDIA_BYTES=25*1024*1024;
export const MEDIA_TIMEOUT_MS=20000;
export type MediaDescriptor={url:string;kind:DownloadKind;mime:string;extension:string};
const MIME:Record<string,{mime:string;extension:string}>={jpg:{mime:'image/jpeg',extension:'jpg'},jpeg:{mime:'image/jpeg',extension:'jpg'},png:{mime:'image/png',extension:'png'},webp:{mime:'image/webp',extension:'webp'},mp3:{mime:'audio/mpeg',extension:'mp3'},ogg:{mime:'audio/ogg',extension:'ogg'}};
// Client repeats the API's narrow public-source validation before creating links or fetching.
export function mediaDescriptor(value:unknown,kind:DownloadKind):MediaDescriptor|undefined{
 if(typeof value!=='string'||value.length>1500)return;
 try{
  const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||u.href!==value)return;
  let ext:string|undefined;
  if(kind==='audio-preview'){
   const match=/^\/previews\/(\d+)\/([1-9]\d*)_[1-9]\d*-(?:lq|hq)\.(mp3|ogg)$/.exec(u.pathname);
   if(u.hostname!=='cdn.freesound.org'||!match||!Number.isSafeInteger(Number(match[2]))||Number(match[1])!==Math.floor(Number(match[2])/1000))return;
   ext=u.pathname.split('.').pop();
  }else{
   const flickr=/^(?:live|farm[1-9]\d?)\.staticflickr\.com$/.test(u.hostname)&&/^\/\d+\/\d+_[a-z0-9]{8,32}(?:_(?:o|b|c|z|m|n|s|q|t|k|h|l|3k|4k|5k|6k))?\.(jpg|jpeg|png|webp)$/i.test(u.pathname);
   const wiki=/^\/wikipedia\/commons\/([a-f0-9])\/([a-f0-9]{2})\/([^/]+\.(jpg|jpeg|png|webp))$/i.exec(u.pathname);
   if(!flickr&&!(u.hostname==='upload.wikimedia.org'&&wiki&&wiki[1].toLowerCase()===wiki[2][0].toLowerCase()&&!/[\/\\\x00-\x1f\x7f%?#]/.test(decodeURIComponent(wiki[3]))))return;
   ext=u.pathname.split('.').pop()?.toLowerCase();
  }
  const format=ext&&MIME[ext];return format?{url:u.href,kind,...format}:undefined;
 }catch{return}
}
export function sourceBoundMedia(value:unknown,kind:DownloadKind,source:string,sourceUrl:string){
 const desc=mediaDescriptor(value,kind);if(!desc)return;
 try{
  const landing=new URL(sourceUrl),media=new URL(desc.url);
  if(landing.protocol!=='https:'||landing.username||landing.password||landing.port||landing.hash||landing.search)return;
  if(kind==='audio-preview'){
   const match=/^\/people\/[^/]+\/sounds\/([1-9]\d*)\/?$/.exec(landing.pathname);
   if(source!=='freesound'||!['freesound.org','www.freesound.org'].includes(landing.hostname)||!match||media.pathname.split('/').pop()?.split('_')[0]!==match[1])return;
  }else if(media.hostname.endsWith('.staticflickr.com')){
   const match=/^\/photos\/[^/]+\/(\d+)\/?$/.exec(landing.pathname);
   if(source!=='flickr'||!['flickr.com','www.flickr.com'].includes(landing.hostname)||!match||media.pathname.split('/').pop()?.split('_')[0]!==match[1])return;
  }else{
   if(source!=='wikimedia'||landing.hostname!=='commons.wikimedia.org'||!landing.pathname.startsWith('/wiki/File:')||decodeURIComponent(landing.pathname.slice('/wiki/File:'.length)).replace(/ /g,'_').normalize('NFC')!==decodeURIComponent(media.pathname.split('/').pop()||'').replace(/ /g,'_').normalize('NFC'))return;
  }
  return desc;
 }catch{return;}
}
export function thumbnailURL(value:unknown,id:string){return typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)&&value===`https://api.openverse.org/v1/images/${id}/thumb/`?value:undefined}
export function validMagic(bytes:Uint8Array,mime:string){
 const eq=(offset:number,...values:number[])=>bytes.length>=offset+values.length&&values.every((v,i)=>bytes[offset+i]===v);
 if(mime==='image/jpeg')return eq(0,255,216,255);
 if(mime==='image/png')return eq(0,137,80,78,71,13,10,26,10);
 if(mime==='image/webp')return eq(0,82,73,70,70)&&eq(8,87,69,66,80);
 if(mime==='audio/mpeg')return (bytes.length>=10&&eq(0,73,68,51)&&bytes[3]>=2&&bytes[3]<=4)||(bytes.length>=4&&bytes[0]===255&&(bytes[1]&224)===224&&(bytes[1]&24)!==8&&(bytes[1]&6)!==0&&(bytes[2]&240)!==240&&(bytes[2]&12)!==12);
 if(mime==='audio/ogg')return eq(0,79,103,103,83,0);
 return false;
}
export type PreviewTransfer={accountId:string;token:string};
export async function fetchAsset(desc:MediaDescriptor,signal:AbortSignal,fetcher:typeof fetch=fetch,authorization?:PreviewTransfer):Promise<Blob>{
 const checked=mediaDescriptor(desc.url,desc.kind);if(!checked||checked.mime!==desc.mime||checked.extension!==desc.extension)throw Error('Unsupported direct file.');
 const fallback=checked.kind==='audio-preview'&&typeof authorization?.token==='string'&&authorization.token.length<=4100&&authorization.accountId.length>0;
 const timer=AbortSignal.timeout(fallback?8000:MEDIA_TIMEOUT_MS),directSignal=AbortSignal.any([signal,timer]);
 let response:Response,combined=directSignal,expectedURL=checked.url,limit=MAX_MEDIA_BYTES;
 if(signal.aborted)throw signal.reason;
 try{
  response=await fetcher(checked.url,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:directSignal});
 }catch(error){
  // Browser fetch rejects on network failures, CORS denial and some redirects.
  // No fallback on an explicit HTTP response (including denied access), bad
  // MIME, size or signature. The same verified URL is checked by the server
  // without credentials, redirect following or provider-block circumvention.
  if(signal.aborted)throw signal.reason;
  if(!fallback||!(error instanceof TypeError||timer.aborted))throw Error('The browser could not reach this source. Open the original source to try there.');
  const fallbackTimer=AbortSignal.timeout(MEDIA_TIMEOUT_MS);combined=AbortSignal.any([signal,fallbackTimer]);
  expectedURL=typeof location!=='undefined'?new URL('/api/assets/openverse',location.origin).href:'/api/assets/openverse';limit=3*1024*1024;
  try{response=await fetcher('/api/assets/openverse',{method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'transfer-preview',expectedAccountId:authorization!.accountId,token:authorization!.token}),signal:combined});}
  catch{throw Error('Secure preview transfer could not reach Megan. Try later or open the original source.');}
  if(!response.ok){
   const reason:Record<number,string>={400:'Preview authorization is invalid. Search again.',401:'Sign in before using preview transfer.',403:'Preview authorization or source access was denied. Search again or open the original source.',408:'Preview transfer was cancelled.',409:'Your account changed. Search for this sound again.',413:'This preview exceeds the secure transfer limit. Open the original source.',415:'Freesound returned unsupported audio. Open the original source.',429:'Free preview transfer limit reached. Try later.',502:'The public preview is unavailable at its verified address.',503:'Secure preview transfer is temporarily unavailable. Open the original source.'};
   await response.body?.cancel().catch(()=>{});throw Error(reason[response.status]||'Secure preview transfer failed. Open the original source.');
  }
 }
 if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error(response.status===401||response.status===403?'The source declined access. Open the original source; no alternate download attempted.':response.status===429?'The source rate limit was reached. Try later.':'The source file is unavailable. Open the original source.');}
 const type=response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase(),length=response.headers.get('Content-Length');
 if(response.redirected||response.url&&response.url!==expectedURL||type!==checked.mime||length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)||!response.body){await response.body?.cancel().catch(()=>{});throw Error('Source returned an unsupported format, redirect or oversized file. Open the original source.');}
 const reader=response.body.getReader(),parts:Uint8Array<ArrayBuffer>[]=[],header=new Uint8Array(16);let size=0,headerSize=0;
 try{for(;;){if(combined.aborted)throw combined.reason;const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error('Direct file exceeds '+(limit/MAX_MEDIA_BYTES===1?'25':'3')+' MiB.');if(headerSize<header.length){const first=value.subarray(0,header.length-headerSize);header.set(first,headerSize);headerSize+=first.length;}parts.push(new Uint8Array(value));}
 if(combined.aborted)throw combined.reason;
 if(!size||!validMagic(header.subarray(0,headerSize),checked.mime))throw Error('File signature does not match its declared format.');
 return new Blob(parts,{type:checked.mime});}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function assetFilename(id:string,desc:MediaDescriptor){return `openverse-${id.replace(/[^a-zA-Z0-9-]/g,'').slice(0,50)||'asset'}-${desc.kind==='audio-preview'?'preview':'image'}.${desc.extension}`;}
