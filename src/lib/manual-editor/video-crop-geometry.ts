/** Normalize a retained rectangle to the original decoded video frame, then
 * fit the retained content in output space. Legacy full-source behavior uses
 * exactly the old scale/destination calculations. No source bytes are changed. */
import {DEFAULT_IMAGE_CROP,type ClipVisual,type ImageCrop} from './timeline';
export type VideoCropGeometry={sx:number;sy:number;sw:number;sh:number;width:number;height:number;cropped:boolean};
export function videoCropGeometry(crop:ImageCrop|undefined,visual:Pick<ClipVisual,'fit'|'scale'>,sourceWidth:number,sourceHeight:number,frameWidth:number,frameHeight:number,templateScale=1):VideoCropGeometry{
 if([sourceWidth,sourceHeight,frameWidth,frameHeight,visual.scale,templateScale].some(n=>!Number.isFinite(n)||n<=0))throw Error('Invalid video crop geometry.');
 const c=crop??DEFAULT_IMAGE_CROP,sx=sourceWidth*c.left,sy=sourceHeight*c.top,sw=sourceWidth*(1-c.left-c.right),sh=sourceHeight*(1-c.top-c.bottom);
 if(!Number.isFinite(sw)||!Number.isFinite(sh)||sw<=0||sh<=0||sx<0||sy<0||sx+sw>sourceWidth+1e-6||sy+sh>sourceHeight+1e-6)throw Error('Invalid retained video crop rectangle.');
 const scale=(visual.fit==='cover'?Math.max(frameWidth/sw,frameHeight/sh):Math.min(frameWidth/sw,frameHeight/sh))*visual.scale*templateScale;
 return {sx,sy,sw,sh,width:sw*scale,height:sh*scale,cropped:!!(c.left||c.right||c.top||c.bottom)};
}
