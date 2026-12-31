import {ChatError} from '../intelligence/protocol';
import {IMAGE_BYTES_MAX} from './types';

export type ImageMime='image/png'|'image/jpeg'|'image/webp';
export const IMAGE_DIMENSION_MAX=4096;
export const IMAGE_PIXELS_MAX=16_000_000;
export const imageMimes=['image/png','image/jpeg','image/webp'] as const;
export const imageExtension=(mime:ImageMime)=>mime==='image/jpeg'?'jpg':mime.slice(6);

export function inspectRaster(bytes:Uint8Array,claimed:unknown):{mime:ImageMime;width:number;height:number}{
 if(!bytes.length||bytes.length>IMAGE_BYTES_MAX)throw new ChatError(413,'Choose an image within 4 MB.');
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),n=bytes.length;
 const ascii=(at:number,value:string)=>at+value.length<=n&&Array.from(value).every((c,i)=>bytes[at+i]===c.charCodeAt(0));
 const bad=()=>new ChatError(415,'Expected a supported, non-animated PNG, JPEG or WebP image.');
 let width=0,height=0,mime:ImageMime;
 if(n>=45&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)){
  mime='image/png';
  if(d.getUint32(8)!==13||!ascii(12,'IHDR'))throw bad();
  width=d.getUint32(16);height=d.getUint32(20);
  // Bound chunk traversal, require a real data section and exact terminal marker.
  let pos=8,data=false,end=false;
  while(pos+12<=n){
   const size=d.getUint32(pos);if(size>n-pos-12)throw bad();
   if(ascii(pos+4,'acTL')||ascii(pos+4,'fcTL')||ascii(pos+4,'fdAT'))throw bad();
   if(ascii(pos+4,'IHDR')&&pos!==8)throw bad();
   if(ascii(pos+4,'IDAT')&&size>0)data=true;
   if(ascii(pos+4,'IEND')){if(size!==0||pos+12!==n)throw bad();end=true;break;}
   pos+=size+12;
  }
  if(!data||!end)throw bad();
 }else if(n>=10&&bytes[0]===255&&bytes[1]===216&&bytes[n-2]===255&&bytes[n-1]===217){
  mime='image/jpeg';let pos=2,scan=false;
  const sof=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
  while(pos<n-2){
   if(bytes[pos++]!==255)throw bad();
   while(pos<n&&bytes[pos]===255)pos++;
   if(pos>=n-2)throw bad();const marker=bytes[pos++];
   if(marker===0xd8||marker===0xd9||marker===0||marker===1||(marker>=0xd0&&marker<=0xd7))throw bad();
   if(pos+2>n)throw bad();const size=d.getUint16(pos);
   if(size<2||size>n-pos)throw bad();
   if(sof.has(marker)){
    if(size<8||width||height)throw bad();
    height=d.getUint16(pos+3);width=d.getUint16(pos+5);
   }
   if(marker===0xda){scan=true;break;}
   pos+=size;
  }
  if(!scan)throw bad();
 }else if(n>=20&&ascii(0,'RIFF')&&ascii(8,'WEBP')&&d.getUint32(4,true)===n-8){
  mime='image/webp';let pos=12,canvasW=0,canvasH=0,found=false;
  while(pos+8<=n){
   const size=d.getUint32(pos+4,true),at=pos+8;if(size>n-at||size+(size%2)>n-at)throw bad();
   if(ascii(pos,'ANIM')||ascii(pos,'ANMF'))throw bad();
   if(ascii(pos,'VP8X')){
    if(size!==10||pos!==12||(bytes[at]&2))throw bad();
    canvasW=1+bytes[at+4]+(bytes[at+5]<<8)+(bytes[at+6]<<16);
    canvasH=1+bytes[at+7]+(bytes[at+8]<<8)+(bytes[at+9]<<16);
   }else if(ascii(pos,'VP8 ')){
    if(size<10||found||(bytes[at]&1)||bytes[at+3]!==0x9d||bytes[at+4]!==1||bytes[at+5]!==0x2a)throw bad();
    width=d.getUint16(at+6,true)&0x3fff;height=d.getUint16(at+8,true)&0x3fff;found=true;
   }else if(ascii(pos,'VP8L')){
    if(size<5||found||bytes[at]!==0x2f)throw bad();
    const bits=d.getUint32(at+1,true);if(bits>>>29)throw bad();
    width=1+(bits&0x3fff);height=1+((bits>>>14)&0x3fff);found=true;
   }
   pos=at+size+(size%2);
  }
  if(pos!==n||!found||(canvasW&&canvasW!==width)||(canvasH&&canvasH!==height))throw bad();
 }else throw bad();
 if(mime!==claimed)throw bad();
 if(width<1||height<1||width>IMAGE_DIMENSION_MAX||height>IMAGE_DIMENSION_MAX||width*height>IMAGE_PIXELS_MAX)throw new ChatError(413,'Images must be at most 4096 pixels on each side and 16 million pixels total.');
 return {mime,width,height};
}
