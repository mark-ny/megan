/** User-initiated search only. We never retrieve or proxy asset bytes. */
export type AssetKind='audio'|'image';
export type AssetLicense='cc0'|'pdm'|'by';
export type AssetSearch={kind:AssetKind;query:string;license:'cc0'|'commercial'};
export type AssetResult={id:string;kind:AssetKind;title:string;creator:string;source:string;license:AssetLicense;licenseVersion:string;licenseUrl:string;sourceUrl:string;openverseUrl:string;credit:string;durationMs?:number;thumbnail?:string};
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
const musicSignal=/(?:^|[^a-z0-9])(?:music|song|soundtrack|remix|melody|instrumental|karaoke|chord progression|drum loop|beat loop|piano cover|guitar cover)(?:$|[^a-z0-9])/i;
export function parseOpenverseResults(payload:unknown,input:AssetSearch):AssetResult[]{
 if(!obj(payload)||!Array.isArray(payload.results))return fail(502,'Openverse returned an unexpected search response.');
 const out:AssetResult[]=[],seen=new Set<string>();
 for(const v of payload.results.slice(0,10)){
  if(!obj(v)||typeof v.id!=='string'||!UUID.test(v.id)||seen.has(v.id)||v.mature!==false)continue;
  const l=licenseRecord(v,input.license),title=clean(v.title,180),creator=clean(v.creator,120),source=clean(v.source,60),sourceUrl=verifiedLanding(v.foreign_landing_url,input.kind);
  if(!l||!title||!source||!sourceUrl||l.license==='by'&&!creator)continue;
  // Refuse unexpected license URLs, not merely a label supplied by the index.
  if(typeof v.license_url!=='string'||v.license_url.replace(/^http:/,'https:').replace(/\/$/,'')!==l.licenseUrl.replace(/\/$/,''))continue;
  if(input.kind==='audio'){
   // Freesound has historically left category null. Exclude explicit music categories/tags;
   // metadata is not a guarantee that a clip is a field recording, so link to source only.
   const tags=Array.isArray(v.tags)?v.tags.slice(0,40).filter(obj).map(t=>clean(t.name,50)).join(' '):'';
   if(source!=='freesound'||!(v.category===null||v.category===undefined||v.category==='sound_effect')||musicSignal.test(title+' '+tags)||typeof v.duration!=='number'||!Number.isFinite(v.duration)||v.duration<=0||v.duration>120000)continue;
  }
  const openverseUrl=`https://openverse.org/${input.kind==='audio'?'audio':'image'}/${v.id}`;
  const credit=`${title} by ${creator||'unknown creator'} · ${l.license.toUpperCase()} ${l.licenseVersion} (${l.licenseUrl}) · ${sourceUrl}`;
  const thumbnail=input.kind==='image'&&v.thumbnail===`https://api.openverse.org/v1/images/${v.id}/thumb/`?v.thumbnail:undefined;
  out.push({id:v.id,kind:input.kind,title,creator:creator||'Unknown creator',source,...l,sourceUrl,openverseUrl,credit,...(input.kind==='audio'?{durationMs:v.duration as number}:{}),...(thumbnail?{thumbnail}:{})});seen.add(v.id);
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
