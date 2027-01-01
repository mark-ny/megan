import {MAX_ASSETS,MAX_ASSET_BYTES,MAX_TOTAL_BYTES,MAX_SOURCE_DURATION_MS,MEDIA_MIMES,newId,sanitizeName,validateAssetMetadata,validateAssets,type AssetMetadata} from './timeline';

export type StoredAsset={meta:AssetMetadata;blob:Blob};
export type LocalAsset=StoredAsset&{url:string};
function mediaMime(blob:Blob,name:string):string{
 const type=blob.type.toLowerCase().split(';',1)[0].trim();
 if((MEDIA_MIMES as readonly string[]).includes(type))return type;
 // Browsers sometimes leave a local file's MIME empty or generic. Extension is
 // only a hint; actual video metadata and a decoded video frame are mandatory.
 if(type&&type!=='application/octet-stream'&&type!=='application/mp4')throw Error('Select a local MP4, WebM or MOV video file.');
 const lower=name.toLowerCase();
 if(lower.endsWith('.mp4'))return 'video/mp4';
 if(lower.endsWith('.webm'))return 'video/webm';
 if(lower.endsWith('.mov'))return 'video/quicktime';
 throw Error('Select a local MP4, WebM or MOV video file.');
}
export function validateStoredAssets(input:unknown):StoredAsset[]{
 if(!Array.isArray(input)||input.length>MAX_ASSETS)throw Error('Invalid local project media list.');
 const assets:StoredAsset[]=input.map(a=>{
  if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!['meta','blob','url'].includes(k))||
     !(a.blob instanceof Blob))throw Error('A saved local media file is missing or invalid.');
  const meta=validateAssetMetadata(a.meta);
  if(a.blob.size!==meta.size||a.blob.type.toLowerCase()!==meta.mime)throw Error('Saved video bytes do not match their local metadata.');
  return {meta,blob:a.blob};
 });
 validateAssets(assets.map(a=>a.meta));
 return assets;
}
function abortError(){return new DOMException('Media import was cancelled.','AbortError')}
/** Select a local video; inspect actual decoded metadata and a video frame before returning.
 * Caller owns the returned object URL and must dispose it on removal/account change. */
export async function inspectMedia(file:Blob,existing:readonly AssetMetadata[],options:{name?:string;signal?:AbortSignal}={}):Promise<LocalAsset>{
 const current=validateAssets(existing);
 if(!(file instanceof Blob)||file.size<=0||file.size>MAX_ASSET_BYTES)throw Error('Each local video must be between 1 byte and 100 MiB.');
 if(current.length>=MAX_ASSETS||current.reduce((sum,a)=>sum+a.size,0)+file.size>MAX_TOTAL_BYTES)throw Error('Local editor supports eight files and 200 MiB total.');
 const originalName=options.name??(typeof File!=='undefined'&&file instanceof File?file.name:'Imported video');
 const name=sanitizeName(originalName,'Imported video'),mime=mediaMime(file,originalName);
 if(options.signal?.aborted)throw abortError();
 if(typeof document==='undefined'||typeof URL.createObjectURL!=='function')throw Error('This browser cannot inspect local video files.');
 const blob=file.type===mime?file:file.slice(0,file.size,mime);
 const url=URL.createObjectURL(blob);
 const video=document.createElement('video');video.preload='auto';video.muted=true;video.playsInline=true;
 let accepted=false;
 try{
  const meta=await new Promise<AssetMetadata>((resolve,reject)=>{
   let done=false,attemptedEndSeek=false,decoded=false;
   const timer=setTimeout(()=>finish(Error('Local video inspection timed out. Try a shorter, browser-compatible video.')),15000);
   const events=['loadedmetadata','loadeddata','durationchange','seeked','canplay'] as const;
   function finish(error?:Error,value?:AssetMetadata){
    if(done)return;done=true;clearTimeout(timer);
    for(const event of events)video.removeEventListener(event,check);
    video.removeEventListener('error',onError);options.signal?.removeEventListener('abort',onAbort);
    if(error)reject(error);else resolve(value!);
   }
   const onError=()=>finish(Error('This browser could not decode the local video. Try a compatible MP4 or WebM.'));
   const onAbort=()=>finish(abortError());
   function check(){
    if(done)return;
    if(video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0)decoded=true;
    // Browser-generated WebM may omit duration. Try a bounded local seek once
    // to obtain its real end, then accept only a finite observed duration.
    if(decoded&&video.duration===Infinity&&!attemptedEndSeek){
      attemptedEndSeek=true;
      try{video.currentTime=MAX_SOURCE_DURATION_MS/1000+1}catch{finish(Error('Could not determine a finite video duration.'));}
      return;
    }
    if(!decoded||!Number.isFinite(video.duration))return;
    try{
     const value=validateAssetMetadata({id:newId(),name,durationMs:Math.floor(video.duration*1000),width:video.videoWidth,height:video.videoHeight,mime,size:blob.size});
     finish(undefined,value);
    }catch(e){finish(e instanceof Error?e:Error('Invalid local video metadata.'));}
   }
   for(const event of events)video.addEventListener(event,check);
   video.addEventListener('error',onError);options.signal?.addEventListener('abort',onAbort,{once:true});
   if(options.signal?.aborted){onAbort();return;}
   video.src=url;video.load();
  });
  validateAssets([...current,meta]);
  accepted=true;return {meta,blob,url};
 }finally{
  video.pause();video.removeAttribute('src');video.load();
  if(!accepted)URL.revokeObjectURL(url);
 }
}
/** Recreate an object URL for previously validated browser-local bytes. */
export function restoreMedia(asset:StoredAsset):LocalAsset{
 const [valid]=validateStoredAssets([asset]);
 if(typeof URL.createObjectURL!=='function')throw Error('This browser cannot preview local files.');
 return {...valid,url:URL.createObjectURL(valid.blob)};
}
export function disposeMedia(asset:LocalAsset):void{
 if(typeof asset.url==='string'&&asset.url.startsWith('blob:'))URL.revokeObjectURL(asset.url);
}
