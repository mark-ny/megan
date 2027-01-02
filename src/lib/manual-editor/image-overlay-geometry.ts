/** Shared output-space geometry for the renderer, selection handles and canvas hit testing.
 * Crop first in native source coordinates; fit/scale that rectangle, then translate/rotate.
 * No DOM dependency; the original image and timeline remain unchanged. */
import {DEFAULT_CLIP_VISUAL,DEFAULT_IMAGE_CROP,type ImageOverlay} from './timeline';
export type ImageOverlayGeometry={cx:number;cy:number;width:number;height:number;rotation:number;sx:number;sy:number;sw:number;sh:number};
export function imageOverlayGeometry(overlay:Pick<ImageOverlay,'visual'|'crop'>,sourceWidth:number,sourceHeight:number,frameWidth:number,frameHeight:number):ImageOverlayGeometry{
 if([sourceWidth,sourceHeight,frameWidth,frameHeight].some(n=>!Number.isFinite(n)||n<=0))throw Error('Invalid image or frame dimensions.');
 const v=overlay.visual??DEFAULT_CLIP_VISUAL,c=overlay.crop??DEFAULT_IMAGE_CROP;
 const sx=sourceWidth*c.left,sy=sourceHeight*c.top,sw=sourceWidth*(1-c.left-c.right),sh=sourceHeight*(1-c.top-c.bottom);
 if(sw<=0||sh<=0)throw Error('An image crop must retain visible source pixels.');
 const scale=(v.fit==='cover'?Math.max(frameWidth/sw,frameHeight/sh):Math.min(frameWidth/sw,frameHeight/sh))*v.scale;
 return {cx:frameWidth/2+v.x*frameWidth,cy:frameHeight/2+v.y*frameHeight,width:sw*scale,height:sh*scale,rotation:v.rotation,sx,sy,sw,sh};
}
