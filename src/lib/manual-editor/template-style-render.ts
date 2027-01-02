/** Original deterministic, output-time procedural style. This is not a
 * two-source transition or extraction/reproduction of proprietary effects. */
import {type TemplateStyle} from './timeline';

export type TemplateFrameStyle={scale:number;x:number;y:number;rotation:number;wipe?:{side:'left'|'right';progress:number};veil?:{color:'#000000'|'#ffffff';alpha:number}};
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const smooth=(n:number)=>n*n*(3-2*n);

export function planTemplateFrame(style:TemplateStyle|undefined,elapsedMs:number,clipMs:number):TemplateFrameStyle{
 const frame:TemplateFrameStyle={scale:1,x:0,y:0,rotation:0};
 if(!style||!Number.isFinite(elapsedMs)||!Number.isFinite(clipMs)||clipMs<=0||style.intensity===0)return frame;
 const intensity=style.intensity,t=clamp(elapsedMs/clipMs),progress=smooth(t);
 switch(style.motion){
  case 'zoom-in':frame.scale=1+.35*progress*intensity;break;
  case 'zoom-out':frame.scale=1+.35*(1-progress)*intensity;break;
  case 'pan-left':frame.scale=1+.22*intensity;frame.x=.10*(1-2*progress)*intensity;break;
  case 'pan-right':frame.scale=1+.22*intensity;frame.x=.10*(2*progress-1)*intensity;break;
  case 'shake':{
   // Deterministic oscillation with a smooth attack/release. No randomness
   // so identical preview/export timestamps produce identical frames.
   const envelope=Math.sin(Math.PI*t),seconds=elapsedMs/1000;
   frame.scale=1+.08*intensity*envelope;
   frame.x=.026*Math.sin(2*Math.PI*4.7*seconds)*intensity*envelope;
   frame.y=.018*Math.sin(2*Math.PI*5.9*seconds)*intensity*envelope;
   frame.rotation=1.4*Math.sin(2*Math.PI*3.1*seconds)*intensity*envelope;
   break;
  }
 }
 const span=Math.min(style.transitionMs,clipMs/2);
 if(span<=0)return frame;
 if(elapsedMs<span){
  const phase=clamp(elapsedMs/span),remaining=1-smooth(phase);
  switch(style.transitionIn){
   case 'fade-black':frame.veil={color:'#000000',alpha:remaining*intensity};break;
   case 'fade-white':frame.veil={color:'#ffffff',alpha:remaining*intensity};break;
   case 'flash-white':frame.veil={color:'#ffffff',alpha:Math.pow(1-phase,3)*intensity};break;
   case 'wipe-left':frame.wipe={side:'left',progress:1-remaining*intensity};break;
   case 'wipe-right':frame.wipe={side:'right',progress:1-remaining*intensity};break;
  }
 }else if(clipMs-elapsedMs<span&&style.transitionOut!=='cut'){
  frame.veil={color:style.transitionOut==='fade-black'?'#000000':'#ffffff',alpha:(1-smooth(clamp((clipMs-elapsedMs)/span)))*intensity};
 }
 return frame;
}
/** The incoming wipe reveals this shot against black. Direction denotes
 * movement of the reveal front: left starts at right, right starts at left. */
export function clipTemplateWipe(ctx:CanvasRenderingContext2D,frame:TemplateFrameStyle){
 if(!frame.wipe)return;
 const {width:w,height:h}=ctx.canvas,width=w*frame.wipe.progress;
 ctx.beginPath();
 ctx.rect(frame.wipe.side==='left'?w-width:0,0,width,h);
 ctx.clip();
}
export function drawTemplateVeil(ctx:CanvasRenderingContext2D,frame:TemplateFrameStyle){
 if(!frame.veil||frame.veil.alpha<=0)return;
 ctx.save();
 try{ctx.globalAlpha=frame.veil.alpha;ctx.fillStyle=frame.veil.color;ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height)}
 finally{ctx.restore()}
}
