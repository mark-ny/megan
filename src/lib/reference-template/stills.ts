/** Locally encode a single original photo as a seekable silent VP8 video for a
 * template's primary-video lane. No provider, network, media upload, or audio.
 * Encode dense 24fps native VP8 presentation frames with periodic keyframes
 * and small interframes. A bounded native WebP keyframe path is available
 * without WebCodecs. Both produce real WebM with explicit timestamps,
 * per-frame durations and seek cues. No realtime recording is necessary. */
import {disposeMedia,inspectMedia,inspectStillRaster,validateStoredAssets,type LocalAsset} from '../manual-editor/media';
import {assetKind,MAX_ASSETS,MAX_TOTAL_BYTES,MAX_TRACK_ASSET_BYTES,sanitizeName,validateAssets,type AssetMetadata,type Aspect} from '../manual-editor/timeline';

export const STILL_MAX_DIMENSION=720,STILL_MAX_BYTES=25*1024*1024,STILL_MAX_DURATION_MS=60000;
const PRIMARY_FPS=24,FALLBACK_FPS=12,MAX_ENCODE_MS=15000,MAX_CODEC_WALL_MS=45000;
type Options={signal?:AbortSignal;onProgress?:(fraction:number)=>void;transient?:boolean};
const aborted=()=>new DOMException('Photo conversion cancelled.','AbortError');
function check(signal?:AbortSignal){if(signal?.aborted)throw aborted()}
function timed<T>(start:(done:(value:T)=>void,fail:(error:Error)=>void)=>void,signal:AbortSignal|undefined,message:string):Promise<T>{
 return new Promise((resolve,reject)=>{
  let settled=false;const finish=(error:Error|null,value?:T)=>{if(settled)return;settled=true;clearTimeout(timeout);signal?.removeEventListener('abort',cancel);error?reject(error):resolve(value as T)};
  const cancel=()=>finish(aborted()),timeout=setTimeout(()=>finish(Error(message)),MAX_ENCODE_MS);
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted){cancel();return}
  try{start(v=>finish(null,v),e=>finish(e))}catch(e){finish(e instanceof Error?e:Error(message))}
 });
}
function rgbaDimensions(width:number,height:number,max=STILL_MAX_DIMENSION){
 const scale=Math.min(1,max/Math.max(width,height));
 // VP8 can represent odd dimensions, but even dimensions are widely decoded
 // and keep downstream pixel-format/export pipelines predictable.
 return {width:Math.max(2,Math.min(STILL_MAX_DIMENSION,2*Math.round(width*scale/2))),height:Math.max(2,Math.min(STILL_MAX_DIMENSION,2*Math.round(height*scale/2)))};
}
function ascii(bytes:Uint8Array,p:number,s:string){return p>=0&&p+s.length<=bytes.length&&Array.from(s).every((c,i)=>bytes[p+i]===c.charCodeAt(0))}
/** Use only the raw VP8 keyframe produced by a native lossy canvas WebP.
 * Reject PNG fallback, VP8L, alpha/animation and malformed RIFF. */
export function readStillVP8(bytes:Uint8Array,width:number,height:number):Uint8Array<ArrayBuffer>{
 const n=bytes.length,bad=()=>Error('This browser cannot create a local VP8 photo clip. Use a browser with lossy WebP encoding, or supply a video.');
 if(n<20||n>STILL_MAX_BYTES||!ascii(bytes,0,'RIFF')||!ascii(bytes,8,'WEBP'))throw bad();
 const d=new DataView(bytes.buffer,bytes.byteOffset,n);if(d.getUint32(4,true)!==n-8)throw bad();
 let key:Uint8Array<ArrayBuffer>|null=null;
 for(let p=12;p<n;){
  if(p+8>n)throw bad();
  const len=d.getUint32(p+4,true),i=p+8,next=i+len+(len%2);if(next>n)throw bad();
  if(ascii(bytes,p,'VP8 ')){
   if(key||len<10||(bytes[i]&1)||bytes[i+3]!==0x9d||bytes[i+4]!==1||bytes[i+5]!==0x2a||(d.getUint16(i+6,true)&0x3fff)!==width||(d.getUint16(i+8,true)&0x3fff)!==height)throw bad();
   key=new Uint8Array(bytes.subarray(i,i+len));
  }else if(ascii(bytes,p,'VP8X')){
   if(len!==10||p!==12||(bytes[i]&0x12))throw bad();
  }else if(ascii(bytes,p,'ALPH')||ascii(bytes,p,'ANIM')||ascii(bytes,p,'ANMF')||ascii(bytes,p,'VP8L'))throw bad();
  p=next;
 }
 if(!key)throw bad();return key;
}
type Bytes=Uint8Array<ArrayBuffer>;
type Timing={at:number;duration:number};
type Frame=Timing&{key:boolean;payload:Bytes};
type EncodedStill={width:number;height:number;fps:number;frames:Frame[]};
function timingPlan(durationMs:number,fps:number):Timing[]{
 // One precision-pad millisecond in the source avoids integer flooring.
 // Contiguous rounded timestamps stay within one millisecond of 24/12 fps.
 const sourceDuration=durationMs+1,plan:Timing[]=[];
 for(let i=0;;i++){const at=Math.round(i*1000/fps);if(at>=sourceDuration)break;plan.push({at,duration:Math.min(sourceDuration,Math.round((i+1)*1000/fps))-at})}
 return plan;
}
function verifyVP8Frame(payload:Bytes,key:boolean,width:number,height:number){
 if(payload.length<(key?10:3)||Boolean(!(payload[0]&1))!==key||!(payload[0]&0x10))throw Error('Native VP8 encoder returned an unexpected frame.');
 if(key){const d=new DataView(payload.buffer,payload.byteOffset,payload.length);if(payload[3]!==0x9d||payload[4]!==1||payload[5]!==0x2a||(d.getUint16(6,true)&0x3fff)!==width||(d.getUint16(8,true)&0x3fff)!==height)throw Error('Native VP8 keyframe dimensions differ.')}
}
function payloadBudget(allowed:number,count:number){return allowed-65536-count*256}
async function encodeNativeStill(canvas:HTMLCanvasElement,durationMs:number,allowed:number,signal:AbortSignal|undefined,report:(p:number)=>void):Promise<EncodedStill|null>{
 if(typeof VideoEncoder==='undefined'||typeof VideoFrame==='undefined'||typeof VideoEncoder.isConfigSupported!=='function')return null;
 const {width,height}=canvas,fps=PRIMARY_FPS,plan=timingPlan(durationMs,fps),limit=payloadBudget(allowed,plan.length);
 if(limit<1)return null;
 const config:VideoEncoderConfig={codec:'vp8',width,height,framerate:fps,bitrate:Math.max(100000,Math.min(1600000,Math.floor(limit*8*1000/(durationMs+1)))),latencyMode:'realtime',hardwareAcceleration:'prefer-software'};
 const supported=await timed<VideoEncoderSupport>((done,fail)=>VideoEncoder.isConfigSupported(config).then(done,fail),signal,'Native VP8 encoder check timed out.');
 check(signal);if(!supported.supported)return null;
 const out=new Map<number,Frame>(),wanted=new Map(plan.map(t=>[t.at*1000,t]));let failure:Error|null=null,total=0;
 const encoder=new VideoEncoder({output:chunk=>{
  // Handle errors inside the callback: never keep extra native chunks or
  // throw unhandled errors from browser encoder delivery.
  if(failure)return;try{const t=wanted.get(chunk.timestamp);if(!t||out.has(t.at)||chunk.byteLength<1||chunk.byteLength>limit-total)throw Error('Native VP8 output exceeds its bounded size or frame plan.');
   const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);const key=chunk.type==='key';
   verifyVP8Frame(data,key,width,height);total+=data.byteLength;out.set(t.at,{...t,key,payload:data});
  }catch(e){failure=e instanceof Error?e:Error('Native VP8 encoding failed.')}
 },error:e=>{failure=e instanceof Error?e:Error('Native VP8 encoding failed.')}});
 let base:VideoFrame|undefined;const started=performance.now();
 try{
  encoder.configure(config);base=new VideoFrame(canvas,{timestamp:0});
  // Hold one native image; close each timestamped wrapper after submit and
  // flush in small batches so a 60-second still never queues 1441 frames.
  for(let i=0;i<plan.length;i+=16){
   check(signal);if(failure)throw failure;
   if(performance.now()-started>MAX_CODEC_WALL_MS)throw Error('Native photo encoding exceeded its local time bound.');
   for(let j=i;j<Math.min(i+16,plan.length);j++){
    const t=plan[j],frame=new VideoFrame(base,{timestamp:t.at*1000,duration:t.duration*1000});
    try{encoder.encode(frame,{keyFrame:j%fps===0})}finally{frame.close()}
   }
   await timed<void>((done,fail)=>encoder.flush().then(()=>done(),fail),signal,'Native VP8 frame batch timed out.');
   check(signal);if(failure)throw failure;report(.25+.45*Math.min(1,(i+16)/plan.length));
  }
  const frames=plan.map(t=>{const f=out.get(t.at);if(!f)throw Error('Native VP8 encoder omitted a presentation frame.');return f});
  let lastKey=-1000;for(const f of frames){if(f.key)lastKey=f.at;if(f.at-lastKey>=1000)throw Error('Native VP8 encoder omitted a required seek point.')}
  if(!frames[0]?.key)throw Error('Native VP8 source lacks an opening keyframe.');
  return {width,height,fps,frames};
 }finally{base?.close();if(encoder.state!=='closed')encoder.close()}
}
async function encodeWebPStill(canvas:HTMLCanvasElement,img:HTMLImageElement,durationMs:number,allowed:number,signal:AbortSignal|undefined,report:(p:number)=>void):Promise<EncodedStill>{
 // Browser fallback still uses dense 24/12fps *real* frames, never a timing
 // shortcut. Lower quality/resolution only if the repeated keyframes cannot
 // fit the exact project budget; no excessive memory or sparse 1s frames.
 const attempted=new Set<string>();
 for(const max of [STILL_MAX_DIMENSION,540,420,360,240]){
  const dim=rgbaDimensions(img.naturalWidth,img.naturalHeight,max),size=dim.width+'x'+dim.height;
  if(attempted.has(size))continue;attempted.add(size);check(signal);
  if(canvas.width!==dim.width||canvas.height!==dim.height){canvas.width=dim.width;canvas.height=dim.height;const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Local canvas unavailable.');ctx.fillStyle='#000';ctx.fillRect(0,0,dim.width,dim.height);ctx.drawImage(img,0,0,dim.width,dim.height)}
  for(const quality of [.92,.78,.65]){
   const webp=await timed<Blob>((done,fail)=>canvas.toBlob(b=>b?done(b):fail(Error('Could not encode the original photo.')),'image/webp',quality),signal,'Local photo encoding timed out.');
   check(signal);if(webp.type!=='image/webp'||webp.size>STILL_MAX_BYTES)throw Error('This browser cannot locally encode a VP8 photo clip. Supply a compatible video.');
   const key=readStillVP8(new Uint8Array(await webp.arrayBuffer()),dim.width,dim.height);check(signal);
   for(const fps of [PRIMARY_FPS,FALLBACK_FPS]){
    const plan=timingPlan(durationMs,fps);
    if(key.length*plan.length<=payloadBudget(allowed,plan.length)){report(.7);return {...dim,fps,frames:plan.map(t=>({...t,key:true,payload:key}))}}
   }
  }
 }
 throw Error('Not enough local media space for dense photo playback. Free space, shorten the shot or choose a smaller photo.');
}
type Chunk={parts:Bytes[];length:number};
const bytes=(...n:number[]):Bytes=>new Uint8Array(n);
function unsigned(n:number,fixed?:number):Bytes{
 if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid local WebM integer.');
 let len=fixed??1;if(!fixed)while(n>=256**len)len++;
 const b=new Uint8Array(len);for(let i=len-1;i>=0;i--){b[i]=n%256;n=Math.floor(n/256)}if(n)throw Error('Local WebM integer overflow.');return b
}
function vint(n:number):Bytes{
 if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid local WebM element size.');
 let len=1;while(n>=2**(7*len)-1)len++;
 if(len>4)throw Error('Local WebM exceeds the bounded size.');
 const b=unsigned(n,len);b[0]|=1<<(8-len);return b;
}
function raw(v:Bytes):Chunk{return {parts:[v],length:v.byteLength}}
function node(id:number,...children:Chunk[]):Chunk{
 const n=children.reduce((sum,x)=>sum+x.length,0),head=unsigned(id),size=vint(n);return {parts:[head,size,...children.flatMap(x=>x.parts)],length:head.length+size.length+n}
}
const uint=(id:number,n:number,fixed?:number)=>node(id,raw(unsigned(n,fixed)));
const string=(id:number,text:string)=>node(id,raw(new TextEncoder().encode(text)));
function float64(id:number,n:number){const b=new Uint8Array(8);new DataView(b.buffer).setFloat64(0,n,false);return node(id,raw(b))}
function seekHead(info:number,tracks:number,cues:number){
 const item=(id:number,pos:number)=>node(0x4dbb,node(0x53ab,raw(unsigned(id))),uint(0x53ac,pos,8));
 return node(0x114d9b74,item(0x1549a966,info),item(0x1654ae6b,tracks),item(0x1c53bb6b,cues));
}
function cuePoint(time:number,pos:number){return node(0xbb,uint(0xb3,time),node(0xb7,uint(0xf7,1),uint(0xf1,pos,8)))}
function clipTags(image:AssetMetadata){
 // Tags preserve attribution if the original is later removed from the bin.
 // They describe source provenance only and are never interpreted as URLs.
 const a=image.attribution;
 const items=[['TITLE','Still from '+image.name],['DESCRIPTION','Locally derived still-image clip; original photo unchanged.'],...(a?[
  ['ARTIST',a.creator],['COPYRIGHT',a.license+' '+a.licenseVersion],['COMMENT',a.credit],['SOURCE',a.sourceUrl??a.source],['LICENSE_URL',a.licenseUrl??'']
 ]:[])].filter(x=>x[1]);
 return node(0x1254c367,node(0x7373,node(0x63c0),...items.map(([k,v])=>node(0x67c8,string(0x45a3,k),string(0x4487,v)))));
}
function packStillWebM(encoded:EncodedStill,durationMs:number,budget:number,image:AssetMetadata):Blob{
 const sourceDuration=durationMs+1,allowed=Math.min(STILL_MAX_BYTES,budget),{frames,width,height}=encoded;
 const clusters:Chunk[]=[],times:number[]=[];
 let start=-1,blocks:Chunk[]=[],previous=-1;
 function flush(){if(blocks.length){times.push(start);clusters.push(node(0x1f43b675,uint(0xe7,start),...blocks));blocks=[]}}
 for(const frame of frames){
  if(frame.key){flush();start=frame.at}
  if(start<0||frame.at-start>32767)throw Error('Invalid local VP8 seek interval.');
  const relative=frame.at-start,block=node(0xa1,raw(bytes(0x81,(relative>>8)&255,relative&255,0)),raw(frame.payload));
  // A BlockGroup's lack of ReferenceBlock indicates a keyframe. VP8 deltas
  // retain the preceding-frame reference; cues point only to key clusters.
  const diff=previous-frame.at;
  const ref=frame.key?[]:[node(0xfb,raw(bytes((diff>>8)&255,diff&255)))];
  blocks.push(node(0xa0,block,uint(0x9b,frame.duration),...ref));previous=frame.at;
 }
 flush();if(!clusters.length)throw Error('Local VP8 encoder produced no frames.');
 const header=node(0x1a45dfa3,uint(0x4286,1),uint(0x42f7,1),uint(0x42f2,4),uint(0x42f3,8),string(0x4282,'webm'),uint(0x4287,4),uint(0x4285,2));
 const info=node(0x1549a966,uint(0x2ad7b1,1000000),float64(0x4489,sourceDuration),string(0x4d80,'Megan'),string(0x5741,'Megan local photo clip'));
 const tracks=node(0x1654ae6b,node(0xae,uint(0xd7,1),uint(0x73c5,1),uint(0x83,1),uint(0x9c,0),string(0x86,'V_VP8'),node(0xe0,uint(0xb0,width),uint(0xba,height))));
 const tags=clipTags(image);
 const mockHead=seekHead(0,0,0),mockCues=node(0x1c53bb6b,...times.map(at=>cuePoint(at,0)));
 const infoAt=mockHead.length,tracksAt=infoAt+info.length,cuesAt=tracksAt+tracks.length;
 let offset=cuesAt+mockCues.length+tags.length;
 const cues=node(0x1c53bb6b,...clusters.map((c,i)=>{const p=cuePoint(times[i],offset);offset+=c.length;return p}));
 const head=seekHead(infoAt,tracksAt,cuesAt);
 if(head.length!==mockHead.length||cues.length!==mockCues.length)throw Error('Local WebM cue sizing failed.');
 const segment=node(0x18538067,head,info,tracks,cues,tags,...clusters),length=header.length+segment.length;
 if(length>allowed)throw Error('Photo clip would exceed the local media byte budget.');
 return new Blob([...header.parts,...segment.parts],{type:'video/webm'});
}
function sourceName(name:string){return sanitizeName('Still from '+name.replace(/\.(png|jpe?g|webp)$/i,'').slice(0,99)+'.webm','Template still.webm')}
/** Derive ONE local video for a photo, sized to the longest assigned shot.
 * Keep original LocalAsset alongside it. Use 1x and inMs=0 when binding a
 * photo. The returned LocalAsset is already verified via normal native media
 * inspection; caller owns its object URL and can dispose it on aborted apply. */
export async function convertTemplateStill(image:LocalAsset,durationMs:number,aspect:Aspect,existing:readonly AssetMetadata[],options:Options={}):Promise<LocalAsset>{
 const {signal,onProgress}=options;check(signal);let reported=0;const report=(p:number)=>{if(p>reported){reported=p;onProgress?.(p)}};
 if(!Number.isSafeInteger(durationMs)||durationMs<100||durationMs>STILL_MAX_DURATION_MS)throw Error('Photo clips support 0.1–60 seconds.');
 if(!['9:16','16:9','1:1'].includes(aspect))throw Error('Invalid template canvas.');
 const current=validateAssets(existing),[source]=validateStoredAssets([image]);
 if(assetKind(source.meta)!=='image')throw Error('Choose a local PNG, JPEG or WebP image.');
 if(!options.transient&&!current.some(a=>a.id===source.meta.id&&JSON.stringify(a)===JSON.stringify(source.meta)))throw Error('Keep the original photo in the local media bin before conversion.');
 if(current.length>=MAX_ASSETS)throw Error('The editor supports eight local media files. Free a slot for the derived photo clip.');
 const budget=MAX_TOTAL_BYTES-current.reduce((n,a)=>n+a.size,0);
 if(budget<=65536)throw Error('The editor has no remaining space for this photo clip.');
 if(typeof document==='undefined'||typeof URL.createObjectURL!=='function')throw Error('Photo conversion needs a browser with local canvas encoding.');
 report(.05);
 if(source.blob.size>MAX_TRACK_ASSET_BYTES)throw Error('Photo source exceeds 25 MiB.');
 const native=inspectStillRaster(new Uint8Array(await source.blob.arrayBuffer()),source.meta.mime);check(signal);
 const url=URL.createObjectURL(source.blob),img=document.createElement('img'),canvas=document.createElement('canvas');let result:LocalAsset|undefined;
 try{
  await timed<void>((done,fail)=>{img.onload=()=>done();img.onerror=()=>fail(Error('The original photo could not be decoded.'));img.src=url},signal,'Photo decoding timed out.');
  check(signal);const width=img.naturalWidth,height=img.naturalHeight;
  if(width!==source.meta.width||height!==source.meta.height||!((width===native.width&&height===native.height)||(source.meta.mime==='image/jpeg'&&width===native.height&&height===native.width)))throw Error('Decoded photo dimensions differ from the validated source.');
  const dim=rgbaDimensions(width,height);canvas.width=dim.width;canvas.height=dim.height;
  const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Local canvas unavailable.');
  // Preserve native photo aspect rather than bake the selected canvas into
  // the video. Existing clip Fit/Fill and position controls stay editable.
  ctx.fillStyle='#000';ctx.fillRect(0,0,dim.width,dim.height);ctx.drawImage(img,0,0,dim.width,dim.height);report(.25);
  check(signal);let encoded:EncodedStill|null=null;const allowed=Math.min(STILL_MAX_BYTES,budget);
  try{encoded=await encodeNativeStill(canvas,durationMs,allowed,signal,report)}catch(e){check(signal);/* Native encoder unavailable or bounded failure; use real WebP keyframes. */}
  if(!encoded)encoded=await encodeWebPStill(canvas,img,durationMs,allowed,signal,report);
  check(signal);report(.8);const blob=packStillWebM(encoded,durationMs,budget,source.meta);check(signal);
  result=await inspectMedia(blob,current,{name:sourceName(source.meta.name),signal});
  check(signal);if(result.meta.durationMs<durationMs||result.meta.durationMs>durationMs+2||result.meta.width!==encoded.width||result.meta.height!==encoded.height)throw Error('Native photo clip did not retain its required duration or dimensions.');
  report(1);return result;
 }catch(e){if(result)disposeMedia(result);throw e}
 finally{img.onload=null;img.onerror=null;img.removeAttribute('src');URL.revokeObjectURL(url);canvas.width=0;canvas.height=0;}
}
