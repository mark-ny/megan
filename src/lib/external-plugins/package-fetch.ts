import {resolve4} from 'node:dns/promises';
import {request} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {approvedAddress} from './transport';
import {MAX_ARCHIVE,MAX_PACKAGE,parsePackageJson,validatePackage,type ExternalPlugin} from './format';
import {readPluginArchive} from './archive';
import {packageSource,type PackageSource} from './marketplace';

type PackageBytes=Uint8Array;
/** Exact-file GET, not a generic HTTP proxy. Verify and pin each DNS answer set, preserve TLS SNI and
 * certificate verification of raw.githubusercontent.com, no cookies or bearer credentials, no redirects. */
export async function fetchPackageBytes(input:PackageSource,signal:AbortSignal):Promise<PackageBytes>{
 // Revalidate despite type; callers must never bypass the import source boundary.
 const source=packageSource(input.url);
 if(source.url!==input.url||source.kind!==input.kind||source.fileName!==input.fileName)throw Error('Package source changed.');
 const limit=source.kind==='zip'?MAX_ARCHIVE:MAX_PACKAGE;
 const {u,address}=await approvedAddress(source.url,resolve4,signal);
 signal.throwIfAborted();
 return new Promise((resolve,reject)=>{
  let finished=false, timer:ReturnType<typeof setTimeout>|undefined;
  function finish(err?:Error,bytes?:Uint8Array){if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);if(err)reject(err);else resolve(bytes!);}
  const req=request({hostname:address,port:443,path:u.pathname,method:'GET',servername:u.hostname,checkServerIdentity:(_,cert)=>checkServerIdentity(u.hostname,cert),rejectUnauthorized:true,agent:false,maxHeaderSize:16*1024,headers:{Host:u.host,Accept:'application/json, application/zip, application/octet-stream, text/plain','Accept-Encoding':'identity','User-Agent':'Megan-Plugin-Preview/1'}},res=>{
    function fail(message:string){finish(Error(message));res.destroy();req.destroy();}
    if(res.statusCode!==200){fail('Package source did not return a file (redirects and private repositories are not supported).');return;}
    if(res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){fail('Compressed download responses are not supported.');return;}
    const mediaType=(res.headers['content-type']||'').split(';')[0].trim().toLowerCase();
    const allowed=source.kind==='json'?['application/json','application/octet-stream','text/plain']:['application/zip','application/x-zip-compressed','application/octet-stream'];
    if(!allowed.includes(mediaType)){fail('Package source returned an unsupported content type.');return;}
    const len=res.headers['content-length'];
    if(len&&(!/^\d+$/.test(len)||Number(len)>limit)){fail('Package exceeds its download size limit.');return;}
    const chunks:Buffer[]=[];let size=0;
    res.on('data',(chunk:Buffer)=>{if(finished)return;size+=chunk.length;if(size>limit){fail('Package exceeds its download size limit.');return;}chunks.push(chunk)});
    res.on('end',()=>{if(finished)return;if(!size){fail('Package file is empty.');return;}finish(undefined,new Uint8Array(Buffer.concat(chunks,size)));});
    res.on('error',()=>fail('Package download was interrupted.'));
    res.on('aborted',()=>fail('Package download was interrupted.'));
  });
  function cancel(){finish(Error('Package download cancelled or timed out.'));req.destroy();}
  timer=setTimeout(cancel,10_000);signal.addEventListener('abort',cancel,{once:true});
  req.on('error',()=>finish(Error('Could not reach the public GitHub package source securely.')));
  if(signal.aborted){cancel();return;}req.end();
 });
}

export type PackageFetch=(source:PackageSource,signal:AbortSignal)=>Promise<Uint8Array>;
export async function previewPackage(source:PackageSource,signal:AbortSignal,load:PackageFetch=fetchPackageBytes):Promise<ExternalPlugin>{
 const verified=packageSource(source.url);if(verified.kind!==source.kind||verified.fileName!==source.fileName||verified.url!==source.url)throw Error('Package source changed.');
 const bytes=await load(verified,signal);signal.throwIfAborted();
 if(!bytes.length||bytes.length>(verified.kind==='zip'?MAX_ARCHIVE:MAX_PACKAGE))throw Error('Package exceeds its download size limit.');
 let plugin:ExternalPlugin;
 try{
  plugin=verified.kind==='zip'?await readPluginArchive(bytes):parsePackageJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes),verified.fileName);
  plugin=validatePackage(plugin);
 }catch{/* Never reflect arbitrary downloaded text, header values or credentials. */throw Error('The file is not a supported declarative Megan plugin. Check its JSON/ZIP manifest and remove secrets or executable-only components.');}
 signal.throwIfAborted();return plugin;
}
