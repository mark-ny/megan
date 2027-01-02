import {MAX_ASSETS,MAX_ASSET_BYTES,MAX_TOTAL_BYTES,MAX_SOURCE_DURATION_MS,MAX_DURATION_MS,MAX_TRACK_ASSET_BYTES,MAX_AUDIO_SOURCE_DURATION_MS,MAX_SOURCE_DIMENSION,MAX_USED_IMAGE_PIXELS,MEDIA_MIMES,TRACK_MIMES,newId,sanitizeName,validateAssetMetadata,validateAssets,type AssetMetadata} from './timeline';
import {validMagic} from '../openverse/client-media';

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
  if(a.blob.size!==meta.size||a.blob.type.toLowerCase()!==meta.mime)throw Error('Saved media bytes do not match their local metadata.');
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
function trackMime(blob:Blob,name:string):string{
 const type=blob.type.toLowerCase().split(';',1)[0].trim();
 const normalized=type==='audio/x-wav'||type==='audio/wave'||type==='audio/vnd.wave'?'audio/wav':type==='audio/mp3'?'audio/mpeg':type;
 if((TRACK_MIMES as readonly string[]).includes(normalized))return normalized;
 if(type&&type!=='application/octet-stream')throw Error('Select a local PNG, JPEG, WebP, MP3, OGG or WAV file.');
 const extension=name.toLowerCase().split('.').at(-1);
 const choices:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',mp3:'audio/mpeg',ogg:'audio/ogg',oga:'audio/ogg',wav:'audio/wav'};
 const mime=extension&&Object.hasOwn(choices,extension)?choices[extension]:undefined;
 if(!mime)throw Error('Select a local PNG, JPEG, WebP, MP3, OGG or WAV file.');
 return mime;
}
function ascii(bytes:Uint8Array,offset:number,value:string){
 return offset>=0&&offset+value.length<=bytes.length&&Array.from(value).every((c,i)=>bytes[offset+i]===c.charCodeAt(0));
}
/** Check bounded raster metadata before native decoding, and reject animation:
 * an overlay is a still image, not a silently animated timeline. */
export function inspectStillRaster(bytes:Uint8Array,mime:string):{width:number;height:number}{
 const bad=()=>Error('Expected a valid, non-animated PNG, JPEG or WebP image.');
 if(!bytes.length||bytes.length>MAX_TRACK_ASSET_BYTES||!validMagic(bytes,mime))throw bad();
 const n=bytes.length,d=new DataView(bytes.buffer,bytes.byteOffset,n);
 let width=0,height=0;
 if(mime==='image/png'){
  if(n<45||d.getUint32(8)!==13||!ascii(bytes,12,'IHDR'))throw bad();
  width=d.getUint32(16);height=d.getUint32(20);
  let p=8,data=false,end=false,chunks=0;
  while(p+12<=n&&++chunks<=100000){
   const len=d.getUint32(p);if(len>n-p-12)throw bad();
   if(ascii(bytes,p+4,'acTL')||ascii(bytes,p+4,'fcTL')||ascii(bytes,p+4,'fdAT')||(p!==8&&ascii(bytes,p+4,'IHDR')))throw bad();
   if(ascii(bytes,p+4,'IDAT')&&len>0)data=true;
   if(ascii(bytes,p+4,'IEND')){end=len===0&&p+12===n;break;}
   p+=12+len;
  }
  if(!data||!end)throw bad();
 }else if(mime==='image/jpeg'){
  if(n<10||bytes[n-2]!==255||bytes[n-1]!==217)throw bad();
  let p=2,scan=false,segments=0;const sof=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
  while(p<n-2&&++segments<=100000){
   if(bytes[p++]!==255)throw bad();while(p<n&&bytes[p]===255)p++;
   if(p>=n-2)throw bad();const marker=bytes[p++];
   if(marker===0xd8||marker===0xd9||marker===0||marker===1||(marker>=0xd0&&marker<=0xd7)||p+2>n)throw bad();
   const size=d.getUint16(p);if(size<2||size>n-p)throw bad();
   if(sof.has(marker)){if(size<8||width||height)throw bad();height=d.getUint16(p+3);width=d.getUint16(p+5);}
   if(marker===0xda){scan=true;break;}p+=size;
  }
  if(!scan)throw bad();
 }else if(mime==='image/webp'){
  if(n<20||d.getUint32(4,true)!==n-8)throw bad();
  let p=12,canvasW=0,canvasH=0,found=false,chunks=0;
  while(p+8<=n&&++chunks<=100000){
   const size=d.getUint32(p+4,true),at=p+8;
   if(size>n-at||size+(size%2)>n-at||ascii(bytes,p,'ANIM')||ascii(bytes,p,'ANMF'))throw bad();
   if(ascii(bytes,p,'VP8X')){
    if(size!==10||p!==12||(bytes[at]&2))throw bad();
    canvasW=1+bytes[at+4]+(bytes[at+5]<<8)+(bytes[at+6]<<16);
    canvasH=1+bytes[at+7]+(bytes[at+8]<<8)+(bytes[at+9]<<16);
   }else if(ascii(bytes,p,'VP8 ')){
    if(size<10||found||(bytes[at]&1)||bytes[at+3]!==0x9d||bytes[at+4]!==1||bytes[at+5]!==0x2a)throw bad();
    width=d.getUint16(at+6,true)&0x3fff;height=d.getUint16(at+8,true)&0x3fff;found=true;
   }else if(ascii(bytes,p,'VP8L')){
    if(size<5||found||bytes[at]!==0x2f)throw bad();
    const bits=d.getUint32(at+1,true);if(bits>>>29)throw bad();
    width=1+(bits&0x3fff);height=1+((bits>>>14)&0x3fff);found=true;
   }
   p=at+size+(size%2);
  }
  if(p!==n||!found||(canvasW&&canvasW!==width)||(canvasH&&canvasH!==height))throw bad();
 }else throw bad();
 if(!width||!height||width>MAX_SOURCE_DIMENSION||height>MAX_SOURCE_DIMENSION||width*height>MAX_USED_IMAGE_PIXELS)
  throw Error('Images must be within 4096 pixels on either side and 16 million pixels total.');
 return {width,height};
}
function trackAudioMagic(bytes:Uint8Array,mime:string){
 return mime==='audio/wav'?bytes.length>=12&&ascii(bytes,0,'RIFF')&&ascii(bytes,8,'WAVE'):validMagic(bytes,mime);
}
/** Decode and retain a supplemental local still/sound. No fetched URL, worker
 * or provider. Source bytes remain unchanged, MIME normalization only. */
export async function inspectTrackMedia(file:Blob,existing:readonly AssetMetadata[],options:{name?:string;signal?:AbortSignal}={}):Promise<LocalAsset>{
 const current=validateAssets(existing);
 if(!(file instanceof Blob)||file.size<=0||file.size>MAX_TRACK_ASSET_BYTES)throw Error('Each local image or sound must be between 1 byte and 25 MiB.');
 if(current.length>=MAX_ASSETS||current.reduce((sum,a)=>sum+a.size,0)+file.size>MAX_TOTAL_BYTES)throw Error('Local editor supports eight files and 200 MiB total.');
 const originalName=options.name??(typeof File!=='undefined'&&file instanceof File?file.name:'Imported asset'),mime=trackMime(file,originalName),isImage=mime.startsWith('image/');
 const name=sanitizeName(originalName,isImage?'Imported image':'Imported audio');
 if(options.signal?.aborted)throw abortError();
 if(typeof document==='undefined'||typeof URL.createObjectURL!=='function')throw Error('This browser cannot inspect local assets.');
 const blob=file.type===mime?file:file.slice(0,file.size,mime);
 const prefix=new Uint8Array(await (isImage?blob:blob.slice(0,16)).arrayBuffer());
 if(options.signal?.aborted)throw abortError();
 const dimensions=isImage?inspectStillRaster(prefix,mime):undefined;
 if(!isImage&&!trackAudioMagic(prefix,mime))throw Error('The audio file signature does not match its format.');
 const url=URL.createObjectURL(blob);
 const base={id:newId(),name,mime,size:blob.size};
 let accepted=false;
 try{
  let meta:AssetMetadata;
  if(dimensions){
   const image=document.createElement('img');
   try{
    await new Promise<void>((resolve,reject)=>{
     let done=false;const timer=setTimeout(()=>finish(Error('Image decoding timed out.')),15000);
     function finish(error?:Error){
      if(done)return;done=true;clearTimeout(timer);image.onload=null;image.onerror=null;options.signal?.removeEventListener('abort',cancel);
      error?reject(error):resolve();
     }
     const cancel=()=>finish(abortError());
     image.onload=()=>finish();image.onerror=()=>finish(Error('This browser could not decode the selected image.'));
     options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted){cancel();return;}
     image.src=url;
    });
    // A JPEG's EXIF orientation may swap the decoded dimensions, never expand.
    const width=image.naturalWidth,height=image.naturalHeight;
    if(!((width===dimensions.width&&height===dimensions.height)||(mime==='image/jpeg'&&width===dimensions.height&&height===dimensions.width)))
     throw Error('Decoded image dimensions differ from the inspected source.');
    meta=validateAssetMetadata({...base,width,height,durationMs:MAX_DURATION_MS});
   }finally{image.removeAttribute('src');}
  }else{
   const audio=document.createElement('audio');audio.preload='auto';audio.muted=true;
   try{
    meta=await new Promise<AssetMetadata>((resolve,reject)=>{
     let done=false;const timer=setTimeout(()=>finish(Error('Audio decoding timed out.')),15000);
     const events=['loadedmetadata','loadeddata','durationchange','canplay'] as const;
     function finish(error?:Error,value?:AssetMetadata){
      if(done)return;done=true;clearTimeout(timer);
      for(const event of events)audio.removeEventListener(event,check);audio.removeEventListener('error',bad);options.signal?.removeEventListener('abort',cancel);
      error?reject(error):resolve(value!);
     }
     const cancel=()=>finish(abortError()),bad=()=>finish(Error('This browser could not decode the selected audio.'));
     function check(){
      if(done)return;
      if(Number.isFinite(audio.duration)&&audio.duration*1000>MAX_AUDIO_SOURCE_DURATION_MS+1e-6){
       finish(Error('Audio sources are limited to two minutes. Trim the file before importing.'));return;
      }
      if(audio.readyState<2||!Number.isFinite(audio.duration))return;
      try{finish(undefined,validateAssetMetadata({...base,width:1,height:1,durationMs:Math.floor(audio.duration*1000)}));}
      catch(e){finish(e instanceof Error?e:Error('Invalid local audio dimensions or duration.'));}
     }
     for(const event of events)audio.addEventListener(event,check);audio.addEventListener('error',bad);options.signal?.addEventListener('abort',cancel,{once:true});
     if(options.signal?.aborted){cancel();return;}audio.src=url;audio.load();
    });
   }finally{audio.pause();audio.removeAttribute('src');audio.load();}
  }
  if(options.signal?.aborted)throw abortError();
  validateAssets([...current,meta]);accepted=true;return {meta,blob,url};
 }finally{if(!accepted)URL.revokeObjectURL(url);}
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
