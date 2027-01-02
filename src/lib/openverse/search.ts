/** User-initiated metadata search. Only sanitized records may receive a separate preview retrieval capability. */
export type AssetKind='audio'|'image';
export type AssetLicense='cc0'|'pdm'|'by';
export type AssetSearch={kind:AssetKind;query:string;license:'cc0'|'commercial'};
export type AssetResult={id:string;kind:AssetKind;title:string;creator:string;source:string;license:AssetLicense;licenseVersion:string;licenseUrl:string;sourceUrl:string;openverseUrl:string;credit:string;durationMs?:number;thumbnail?:string;previewUrl?:string;downloadUrl?:string;downloadKind?:'audio-preview'|'image-original';previewTransferToken?:string};
export class AssetError extends Error {constructor(public readonly status:number,message:string){super(message)}}
const fail=(status:number,message:string):never=>{throw new AssetError(status,message)};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const clean=(v:unknown,max:number)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function validateAssetSearch(v:unknown):AssetSearch{
 if(!obj(v)||Object.keys(v).sort().join(',')!=='kind,license,query'||(v.kind!=='audio'&&v.kind!=='image')||(v.license!=='cc0'&&v.license!=='commercial')||typeof v.query!=='string'||v.query.length>120||v.query.trim().length<2||/[\u0000-\u001f\u007f]/.test(v.query))return fail(400,'Enter a search of 2–120 characters and choose an asset license.');
 return {kind:v.kind,query:v.query.trim(),license:v.license};
}
function verifiedLanding(v:unknown,kind:AssetKind){
 if(typeof v!=='string'||v.length>1500)return;
 try{
  const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname==='localhost'||!u.hostname.includes('.')||/^[\d.]+$/.test(u.hostname)||/\.(?:local|internal|test|localhost|invalid|example)$/.test(u.hostname))return;
  if(kind==='audio'&&(!['freesound.org','www.freesound.org'].includes(u.hostname)||!/^\/people\/[^/]+\/sounds\/\d+\/?$/.test(u.pathname)||u.search||u.hash))return;
  return u.href;
 }catch{return}
}
function licenseRecord(v:Record<string,unknown>,filter:AssetSearch['license']){
 const license=v.license,version=v.license_version;
 if(license==='cc0'&&version==='1.0')return {license,licenseVersion:version,licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/'} as const;
 if(filter==='commercial'&&license==='pdm'&&version==='1.0')return {license,licenseVersion:version,licenseUrl:'https://creativecommons.org/publicdomain/mark/1.0/'} as const;
 if(filter==='commercial'&&license==='by'&&typeof version==='string'&&['1.0','2.0','2.5','3.0','4.0'].includes(version))return {license,licenseVersion:version,licenseUrl:`https://creativecommons.org/licenses/by/${version}/`} as const;
}
const musicSignal=/(?:^|[^a-z0-9])(?:music|musical|musicloop|song|soundtrack|remix|melody|instrumental|karaoke|chord(?:s| progression)?|drum[ _-]loop|beat[ _-]loop|synth[ _-]loop|piano|guitar|orchestral|singing|chorus|vocals|rap|hip[ _-]hop)(?:$|[^a-z0-9])/i;
/** Require a positive SFX/field-recording indication before offering playable CDN media.
 * Index metadata and the claimed license are not guarantees of recording authenticity.
 * Ambiguous Freesound records may still link to the source for manual inspection. */
const soundEffectSignal=/(?:^|[^a-z0-9])(?:sfx|sound[ _-]effect(?:s)?|foley|field[ _-]recording|door(?:s)?|click(?:s|ing)?|knock(?:s|ing)?|slam(?:s|ming)?|latch|footstep(?:s)?|whoosh(?:es)?|swoosh|swish|zipper|engine(?:s)?|car(?:s)?|vehicle(?:s)?|tyre|tire|brake(?:s)?|screech|traffic|water|rain|thunder|wind|waves?|river|birds?|insect(?:s)?|forest|ambient[ _-]noise|ambience|room[ _-]tone|crackle|crash|impact(?:s)?|explosion|glass|rustle|paper|metal|mechanical|switch|bell|alarm|beep|buzzer|pop|snap|typing|keyboard|clap|applause|breathing|cough|heartbeat|hiss|buzz|rumble|scrape|drip|splash|drone[ _-]motor)(?:$|[^a-z0-9])/i;
function directURL(value:unknown){
 if(typeof value!=='string'||value.length>1500||value.includes('?')||value.includes('#'))return;
 try{const u=new URL(value);
  if(value!==u.href||u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)return;
  return u;
 }catch{return}
}
function numericId(value:string){return /^[1-9]\d{0,11}$/.test(value);}
function metadataText(v:Record<string,unknown>){
 const tags=Array.isArray(v.tags)?v.tags.slice(0,1000).filter(obj).map(t=>clean(t.name,120)).join(' '):'';
 return [clean(v.title,1000),tags,clean(v.description,2000),clean(v.alt_text,1000)].join(' ').replace(/([a-z])([A-Z])/g,'$1 $2');
}
function audioPreview(v:Record<string,unknown>,sourceUrl:string,metadata:string,input:AssetSearch){
 if(v.category!=='sound_effect'&&!soundEffectSignal.test(metadata))return;
 if(musicSignal.test(input.query)||musicSignal.test(metadata))return;
 // A large/malformed tag collection can hide evidence; keep it source-link-only.
 if(v.tags!==undefined&&(!Array.isArray(v.tags)||v.tags.length>1000||v.tags.some(t=>!obj(t)||typeof t.name!=='string'||t.name.length>120)))return;
 if((typeof v.title==='string'&&v.title.length>1000)||(typeof v.description==='string'&&v.description.length>2000)||(typeof v.alt_text==='string'&&v.alt_text.length>1000))return;
 const u=directURL(v.url);
 if(!u||u.hostname!=='cdn.freesound.org')return;
 const soundId=/^\/people\/[^/]+\/sounds\/(\d+)\/?$/.exec(new URL(sourceUrl).pathname)?.[1];
 const m=/^\/previews\/(\d{1,9})\/(\d{1,12})_([1-9]\d{0,11})-(?:hq|lq)\.(mp3|ogg)$/.exec(u.pathname);
 if(!soundId||!numericId(soundId)||!m||soundId!==m[2]||m[1]!==String(Math.floor(Number(soundId)/1000))||v.filetype!==m[4])return;
 return u.href;
}
function safeFilename(value:string){
 try{
  const decoded=decodeURIComponent(value);
  if(!decoded||decoded.length>500||/[\/\\%?#\u0000-\u001f\u007f]/.test(decoded)||! /\.(?:jpg|jpeg|png|webp)$/i.test(decoded))return;
  return decoded.replace(/ /g,'_').normalize('NFC');
 }catch{return}
}
function imageDownload(v:Record<string,unknown>,source:string,sourceUrl:string){
 const media=directURL(v.url),landing=directURL(sourceUrl);
 if(!media||!landing)return;
 if(source==='flickr'&&['flickr.com','www.flickr.com'].includes(landing.hostname)&&
   (media.hostname==='live.staticflickr.com'||/^farm(?:[1-9]|[1-9]\d)\.staticflickr\.com$/.test(media.hostname))){
  const photoId=/^\/photos\/[^/]+\/(\d+)\/?$/.exec(landing.pathname)?.[1];
  const m=/^\/\d{1,12}\/(\d{1,20})_[a-z0-9]{8,32}(?:_(?:o|b|c|z|m|n|s|q|t|k|h|l|3k|4k|5k|6k))?\.(?:jpg|jpeg|png|webp)$/i.exec(media.pathname);
  if(photoId&&m&&photoId===m[1])return media.href;
 }
 if(source==='wikimedia'&&landing.hostname==='commons.wikimedia.org'&&media.hostname==='upload.wikimedia.org'){
  const title=/^\/wiki\/File(?::|%3[aA])([^/]+)$/.exec(landing.pathname)?.[1];
  const m=/^\/wikipedia\/commons\/([a-f0-9])\/([a-f0-9]{2})\/([^/]+)$/.exec(media.pathname);
  if(title&&m&&m[2].startsWith(m[1])){
   const filename=safeFilename(title);
   if(filename&&filename===safeFilename(m[3]))return media.href;
  }
 }
}
export function parseOpenverseResults(payload:unknown,input:AssetSearch):AssetResult[]{
 if(!obj(payload)||!Array.isArray(payload.results))return fail(502,'Openverse returned an unexpected search response.');
 const out:AssetResult[]=[],seen=new Set<string>();
 for(const v of payload.results.slice(0,10)){
  if(!obj(v)||typeof v.id!=='string'||!UUID.test(v.id)||seen.has(v.id)||v.mature!==false)continue;
  const l=licenseRecord(v,input.license),title=clean(v.title,180),creator=clean(v.creator,120),source=clean(v.source,60),sourceUrl=verifiedLanding(v.foreign_landing_url,input.kind);
  if(!l||!title||!source||!sourceUrl||l.license==='by'&&!creator)continue;
  // Refuse unexpected license URLs, not merely a label supplied by the index.
  if(typeof v.license_url!=='string'||v.license_url.replace(/^http:/,'https:').replace(/\/$/,'')!==l.licenseUrl.replace(/\/$/,''))continue;
  let previewUrl:string|undefined,downloadUrl:string|undefined;
  if(input.kind==='audio'){
   // Freesound has historically left category null. Explicit music metadata is excluded.
   const metadata=metadataText(v);
   if(source!=='freesound'||!(v.category===null||v.category===undefined||v.category==='sound_effect')||musicSignal.test(metadata)||typeof v.duration!=='number'||!Number.isFinite(v.duration)||v.duration<=0||v.duration>120000)continue;
   previewUrl=audioPreview(v,sourceUrl,metadata,input);
   downloadUrl=previewUrl;
  }else downloadUrl=imageDownload(v,source,sourceUrl);

  const openverseUrl=`https://openverse.org/${input.kind==='audio'?'audio':'image'}/${v.id}`;
  const credit=`${title} by ${creator||'unknown creator'} · ${l.license.toUpperCase()} ${l.licenseVersion} (${l.licenseUrl}) · ${sourceUrl}`;
  const thumbnail=input.kind==='image'&&v.thumbnail===`https://api.openverse.org/v1/images/${v.id}/thumb/`?v.thumbnail:undefined;
  out.push({id:v.id,kind:input.kind,title,creator:creator||'Unknown creator',source,...l,sourceUrl,openverseUrl,credit,...(input.kind==='audio'?{durationMs:v.duration as number}:{}),...(thumbnail?{thumbnail}:{}),...(previewUrl?{previewUrl}:{}),...(downloadUrl?{downloadUrl,downloadKind:input.kind==='audio'?'audio-preview':'image-original'}:{})});seen.add(v.id);
 }
 return out;
}
export function openverseSearchURL(input:AssetSearch){
 const u=new URL(`https://api.openverse.org/v1/${input.kind==='audio'?'audio':'images'}/`);
 u.searchParams.set('q',input.query);u.searchParams.set('license',input.license==='cc0'?'cc0':'cc0,pdm,by');u.searchParams.set('mature','false');u.searchParams.set('page_size','8');
 if(input.kind==='audio')u.searchParams.set('source','freesound');
 return u;
}
export async function boundedText(body:ReadableStream<Uint8Array>|null,limit:number){
 if(!body)throw new AssetError(502,'Openverse returned an empty response.');
 const reader=body.getReader(),dec=new TextDecoder();let bytes=0,result='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>limit)throw new AssetError(502,'Openverse response too large.');result+=dec.decode(value,{stream:true});}return result+dec.decode();}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function searchOpenverse(input:AssetSearch,signal:AbortSignal,fetcher:typeof fetch=fetch){
 // Fixed API origin, no redirect, no authentication secrets or user identity.
 let r:Response;try{r=await fetcher(openverseSearchURL(input),{method:'GET',headers:{Accept:'application/json','User-Agent':'Megan-Openverse-AssetSearch/1.0'},cache:'no-store',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});}catch{return fail(503,'Openverse is temporarily unavailable. Try again later or open its website.');}
 if(r.status===429)return fail(429,'Openverse free search limit reached. Try later or search on Openverse directly.');
 if(r.status===402||r.status===403)return fail(503,'Openverse did not allow this free request. No paid fallback was attempted.');
 if(!r.ok)return fail(503,'Openverse is temporarily unavailable. Try again later.');
 try{const payload=JSON.parse(await boundedText(r.body,512000));return {results:parseOpenverseResults(payload,input),remaining:clean(r.headers.get('x-ratelimit-available-anon_search'),16)||null};}
 catch(e){if(e instanceof AssetError)throw e;return fail(502,'Openverse returned invalid data.');}
}
