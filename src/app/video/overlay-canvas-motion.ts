import {MIN_IMAGE_OVERLAY_SCALE,MAX_IMAGE_OVERLAY_SCALE,type ClipVisual} from '@/lib/manual-editor/timeline';

export type Point={x:number;y:number};
export type CanvasRect={left:number;top:number;width:number;height:number};
export type CanvasGestureMode='move'|'resize'|'rotate';
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
const rounded=(v:number,step=1000)=>Math.round(v*step)/step;
export function contentRect(width:number,height:number,frameWidth:number,frameHeight:number):CanvasRect{
 if(![width,height,frameWidth,frameHeight].every(n=>Number.isFinite(n)&&n>0))return {left:0,top:0,width:0,height:0};
 const fit=Math.min(width/frameWidth,height/frameHeight),w=frameWidth*fit,h=frameHeight*fit;
 return {left:(width-w)/2,top:(height-h)/2,width:w,height:h};
}
export function rotatedPoint(cx:number,cy:number,x:number,y:number,rotation:number):Point{
 const angle=rotation*Math.PI/180;return {x:cx+x*Math.cos(angle)-y*Math.sin(angle),y:cy+x*Math.sin(angle)+y*Math.cos(angle)};
}
export function safeHandle(point:Point,width:number,height:number,padding=15):Point{
 const px=Math.min(padding,width/2),py=Math.min(padding,height/2);
 return {x:clamp(point.x,px,width-px),y:clamp(point.y,py,height-py)}
}
export function normalizeOverlayRotation(value:number){
 const rotation=((value+180)%360+360)%360-180;return rounded(rotation,10)
}
export function gestureVisual(start:ClipVisual,mode:CanvasGestureMode,origin:Point,current:Point,center:Point,width:number,height:number):ClipVisual{
 if(width<=0||height<=0)return start;
 if(mode==='move')return {...start,x:rounded(clamp(start.x+(current.x-origin.x)/width,-1,1)),y:rounded(clamp(start.y+(current.y-origin.y)/height,-1,1))};
 if(mode==='resize'){
  const initial=Math.hypot(origin.x-center.x,origin.y-center.y);
  const distance=Math.max(0,Math.hypot(current.x-center.x,current.y-center.y));
  return {...start,scale:rounded(clamp(start.scale*(1+(distance-initial)/Math.max(12,initial)),MIN_IMAGE_OVERLAY_SCALE,MAX_IMAGE_OVERLAY_SCALE))};
 }
 const a=Math.atan2(origin.y-center.y,origin.x-center.x),b=Math.atan2(current.y-center.y,current.x-center.x);
 if(Math.hypot(current.x-center.x,current.y-center.y)<4)return start;
 return {...start,rotation:normalizeOverlayRotation(start.rotation+(b-a)*180/Math.PI)};
}
export function keyboardVisual(visual:ClipVisual,mode:CanvasGestureMode,key:string,shift:boolean):ClipVisual|null{
 const step=shift?.05:.01;
 if(mode==='move'){
  if(key==='ArrowLeft')return {...visual,x:rounded(clamp(visual.x-step,-1,1))};
  if(key==='ArrowRight')return {...visual,x:rounded(clamp(visual.x+step,-1,1))};
  if(key==='ArrowUp')return {...visual,y:rounded(clamp(visual.y-step,-1,1))};
  if(key==='ArrowDown')return {...visual,y:rounded(clamp(visual.y+step,-1,1))};
 }
 if(mode==='resize'||mode==='move'){
  const dir=key==='+'||key==='='||mode==='resize'&&['ArrowUp','ArrowRight'].includes(key)?1:key==='-'||key==='_'||mode==='resize'&&['ArrowDown','ArrowLeft'].includes(key)?-1:0;
  if(dir)return {...visual,scale:rounded(clamp(visual.scale+dir*(shift?.2:.05),MIN_IMAGE_OVERLAY_SCALE,MAX_IMAGE_OVERLAY_SCALE))};
 }
 if(mode==='rotate'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key)){
  const dir=key==='ArrowLeft'||key==='ArrowDown'?-1:1;
  return {...visual,rotation:normalizeOverlayRotation(visual.rotation+dir*(shift?15:5))};
 }
 return null;
}
export function sameOverlayVisual(a:ClipVisual,b:ClipVisual){return a.scale===b.scale&&a.x===b.x&&a.y===b.y&&a.rotation===b.rotation}
