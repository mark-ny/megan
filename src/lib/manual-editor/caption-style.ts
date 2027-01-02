/** Original bounded caption typography and motion, independent of media and providers. */
import {easeMotion,MOTION_EASINGS,type MotionEasing} from './motion-keyframes';
export const CAPTION_FONTS=['sans','serif','mono'] as const;
export const CAPTION_WEIGHTS=[400,600,700,900] as const;
export const CAPTION_ALIGNMENTS=['left','center','right'] as const;
export const CAPTION_ANIMATIONS=['none','fade','slide-up','slide-down','slide-left','slide-right','pop'] as const;
export const CAPTION_EASINGS=MOTION_EASINGS;
export type CaptionExtras={fontFamily:typeof CAPTION_FONTS[number];fontWeight:typeof CAPTION_WEIGHTS[number];align:typeof CAPTION_ALIGNMENTS[number];offsetX:number;offsetY:number;lineSpacing:number;textOpacity:number;outlineColor:string;outlineWidth:number;enter:typeof CAPTION_ANIMATIONS[number];exit:typeof CAPTION_ANIMATIONS[number];animationMs:number;easing:MotionEasing};
export const DEFAULT_CAPTION_EXTRAS:Readonly<CaptionExtras>=Object.freeze({fontFamily:'sans',fontWeight:600,align:'center',offsetX:0,offsetY:0,lineSpacing:1.24,textOpacity:1,outlineColor:'#000000',outlineWidth:0,enter:'none',exit:'none',animationMs:300,easing:'ease-out'});
export const CAPTION_FONT_STACKS={sans:'Arial, sans-serif',serif:'Georgia, serif',mono:'Courier New, monospace'} as const;
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
export type CaptionPose={alpha:number;scale:number;x:number;y:number};
const identity=():CaptionPose=>({alpha:1,scale:1,x:0,y:0});
function animationPose(kind:CaptionExtras['enter'],progress:number):CaptionPose{
 if(kind==='none')return identity();
 const rest=1-progress,result={alpha:progress,scale:1,x:0,y:0};
 if(kind==='pop')result.scale=1-.24*rest;
 if(kind==='slide-up')result.y=.08*rest;
 if(kind==='slide-down')result.y=-.08*rest;
 if(kind==='slide-left')result.x=.08*rest;
 if(kind==='slide-right')result.x=-.08*rest;
 return result;
}
/** Animation durations are each capped at half the actual cue to prevent
 * overlaps, including when a caption is trimmed after styling. Blood curves
 * evaluate in the verified shared scalar kernel; identical TS fallback. */
export function captionPose(style:Partial<CaptionExtras>|undefined,elapsed:number,duration:number):CaptionPose{
 if(!Number.isFinite(elapsed)||!Number.isFinite(duration)||duration<=0||elapsed<0||elapsed>=duration)return {...identity(),alpha:0};
 const s={...DEFAULT_CAPTION_EXTRAS,...style};
 const span=Math.min(s.animationMs,duration/2);
 if(!span)return identity();
 if(s.enter!=='none'&&elapsed<span)return animationPose(s.enter,easeMotion(clamp(elapsed/span),s.easing));
 if(s.exit!=='none'&&elapsed>=duration-span){
  const progress=1-easeMotion(clamp((elapsed-(duration-span))/span),s.easing);
  // An entry labeled slide-up enters from below; exit slide-up leaves upward.
  const opposite={none:'none',fade:'fade',pop:'pop','slide-up':'slide-down','slide-down':'slide-up','slide-left':'slide-right','slide-right':'slide-left'} as const;
  return animationPose(opposite[s.exit],progress);
 }
 return identity();
}
export const CAPTION_PRESETS={
 clean:{label:'Clean subtitle',style:{fontScale:1,position:'bottom',color:'#ffffff',background:'#080a0f',backgroundOpacity:.88,...DEFAULT_CAPTION_EXTRAS}},
 title:{label:'Bold title',style:{fontScale:1.8,position:'center',color:'#ffffff',background:'#000000',backgroundOpacity:0,...DEFAULT_CAPTION_EXTRAS,fontWeight:900,outlineWidth:.055,enter:'pop',exit:'fade',animationMs:380}},
 editorial:{label:'Editorial',style:{fontScale:1.5,position:'center',color:'#fff3da',background:'#000000',backgroundOpacity:0,...DEFAULT_CAPTION_EXTRAS,fontFamily:'serif',fontWeight:400,lineSpacing:1.4,enter:'fade',exit:'fade',animationMs:500}},
 label:{label:'Minimal lower third',style:{fontScale:.9,position:'bottom',color:'#ffffff',background:'#282828',backgroundOpacity:.9,...DEFAULT_CAPTION_EXTRAS,align:'left',fontWeight:700,offsetX:-1,enter:'slide-right',exit:'slide-left',animationMs:300}},
 kinetic:{label:'Kinetic highlight',style:{fontScale:1.45,position:'center',color:'#ffe65a',background:'#080a0f',backgroundOpacity:.25,...DEFAULT_CAPTION_EXTRAS,fontWeight:700,outlineWidth:.06,enter:'slide-up',exit:'slide-up',animationMs:260,easing:'ease-in-out'}}
} as const;
