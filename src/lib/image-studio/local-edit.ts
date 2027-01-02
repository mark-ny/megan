/** Browser-only nondestructive single-image editor. No provider or remote source. */
import {inspectStillRaster} from '../manual-editor/media';

export type ImageEdit={version:1;width:number;height:number;fit:'contain'|'cover';x:number;y:number;scale:number;rotation:number;opacity:number;brightness:number;contrast:number;saturation:number;background:'transparent'|'#ffffff'|'#000000'};
export const LOCAL_IMAGE_MAX_BYTES=25*1024*1024,LOCAL_IMAGE_MAX_EDGE=2048;
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const defaults={fit:'contain',x:0,y:0,scale:1,rotation:0,opacity:1,brightness:1,contrast:1,saturation:1,background:'transparent'} as const;
const keys=['version','width','height',...Object.keys(defaults)];
const finite=(v:unknown,min:number,max:number):number=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Invalid image edit value.');return v};
const dimension=(v:unknown)=>{const n=finite(v,64,LOCAL_IMAGE_MAX_EDGE);if(!Number.isInteger(n))throw Error('Canvas dimensions must be whole pixels.');return n};
export function validateImageEdit(input:unknown):ImageEdit{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k)))throw Error('Invalid local image edit.');
 const v=input as Record<string,unknown>;
 if(v.version!==1||(v.fit!=='contain'&&v.fit!=='cover')||(v.background!=='transparent'&&v.background!=='#ffffff'&&v.background!=='#000000'))throw Error('Unsupported image edit option.');
 return {version:1,width:dimension(v.width),height:dimension(v.height),fit:v.fit,x:finite(v.x,-1,1),y:finite(v.y,-1,1),scale:finite(v.scale,.1,5),rotation:finite(v.rotation,-180,180),opacity:finite(v.opacity,0,1),brightness:finite(v.brightness,0,2),contrast:finite(v.contrast,0,2),saturation:finite(v.saturation,0,2),background:v.background};
}
export function createImageEdit(width:number,height:number):ImageEdit{
 const ratio=Math.min(1,LOCAL_IMAGE_MAX_EDGE/Math.max(width,height));
 return validateImageEdit({version:1,width:Math.max(64,Math.round(width*ratio)),height:Math.max(64,Math.round(height*ratio)),...defaults});
}
export function editImage(edit:ImageEdit,patch:Partial<Omit<ImageEdit,'version'>>):ImageEdit{return validateImageEdit({...edit,...patch})}
export function moveImage(edit:ImageEdit,dx:number,dy:number):ImageEdit{return editImage(edit,{x:clamp(edit.x+dx,-1,1),y:clamp(edit.y+dy,-1,1)})}
export function scaleImage(edit:ImageEdit,ratio:number):ImageEdit{return editImage(edit,{scale:clamp(edit.scale*ratio,.1,5)})}
export function rotateImage(edit:ImageEdit,degrees:number):ImageEdit{return editImage(edit,{rotation:((edit.rotation+degrees+180)%360+360)%360-180})}
export function imageGeometry(edit:ImageEdit,width:number,height:number){
 const ratio=(edit.fit==='cover'?Math.max(edit.width/width,edit.height/height):Math.min(edit.width/width,edit.height/height))*edit.scale;
 return {cx:edit.width*(.5+edit.x),cy:edit.height*(.5+edit.y),w:width*ratio,h:height*ratio,angle:edit.rotation*Math.PI/180};
}
export function selectionHandles(edit:ImageEdit,width:number,height:number){
 const g=imageGeometry(edit,width,height),point=(x:number,y:number)=>{
  const px=g.cx+x*Math.cos(g.angle)-y*Math.sin(g.angle),py=g.cy+x*Math.sin(g.angle)+y*Math.cos(g.angle);
  return {x:clamp(px/edit.width,.035,.965),y:clamp(py/edit.height,.055,.945)};
 };
 return {resize:point(g.w/2,g.h/2),rotate:point(0,-g.h/2),center:point(0,0)};
}
export async function decodeLocalImage(blob:Blob):Promise<ImageBitmap>{
 if(typeof createImageBitmap!=='function')throw Error('This browser does not support local still-image editing.');
 if(!['image/png','image/jpeg','image/webp'].includes(blob.type)||blob.size<1||blob.size>LOCAL_IMAGE_MAX_BYTES)throw Error('Import a PNG, JPEG or WebP image up to 25 MiB.');
 const header=inspectStillRaster(new Uint8Array(await blob.arrayBuffer()),blob.type);
 const bitmap=await createImageBitmap(blob);
 const exact=bitmap.width===header.width&&bitmap.height===header.height;
 const rotated=blob.type==='image/jpeg'&&bitmap.width===header.height&&bitmap.height===header.width;
 if(!exact&&!rotated){bitmap.close();throw Error('Decoded image dimensions do not match the source.');}
 return bitmap;
}
/** Draw preview and actual export from one graph using output-coordinate geometry. */
export function drawImageEdit(ctx:CanvasRenderingContext2D,bitmap:ImageBitmap,edit:ImageEdit,opaque=false){
 const g=imageGeometry(edit,bitmap.width,bitmap.height);
 ctx.save();
 try{
  ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
  if('filter'in ctx)ctx.filter='none';
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  if(edit.background!=='transparent'||opaque){ctx.fillStyle=edit.background==='transparent'?'#ffffff':edit.background;ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height)}
  ctx.scale(ctx.canvas.width/edit.width,ctx.canvas.height/edit.height);
  ctx.translate(g.cx,g.cy);ctx.rotate(g.angle);ctx.globalAlpha=edit.opacity;
  if(edit.brightness!==1||edit.contrast!==1||edit.saturation!==1){
   if(!('filter'in ctx))throw Error('This browser does not support local image color adjustment.');
   ctx.filter='brightness('+edit.brightness+') contrast('+edit.contrast+') saturate('+edit.saturation+')';
  }
  ctx.drawImage(bitmap,-g.w/2,-g.h/2,g.w,g.h);
 }finally{ctx.restore()}
}
export async function exportImageEdit(bitmap:ImageBitmap,edit:ImageEdit,format:'image/png'|'image/jpeg'):Promise<Blob>{
 validateImageEdit(edit);
 const canvas=document.createElement('canvas');canvas.width=edit.width;canvas.height=edit.height;
 try{
  const context=canvas.getContext('2d');if(!context)throw Error('Image export is unavailable in this browser.');
  drawImageEdit(context,bitmap,edit,format==='image/jpeg');
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b&&b.type===format&&b.size?resolve(b):reject(Error('Browser could not encode the selected image format.')),format,.94));
  const actual=await createImageBitmap(blob);
  try{if(actual.width!==edit.width||actual.height!==edit.height)throw Error('Encoded image dimensions differ from your canvas.')}finally{actual.close()}
  return blob;
 }finally{canvas.width=1;canvas.height=1;}
}
