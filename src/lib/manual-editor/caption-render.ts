/** Actual shared preview/export caption canvas; text stays inert, local and bounded. */
import {DEFAULT_CAPTION_STYLE,type Project} from './timeline';
import {CAPTION_FONT_STACKS,DEFAULT_CAPTION_EXTRAS,captionPose} from './caption-style';
function linesFor(ctx:CanvasRenderingContext2D,value:string,maxWidth:number){
  const lines:string[]=[];let line='';
  for(const word of value.trim().split(/\s+/u)){
    if(line&&ctx.measureText(line+' '+word).width<=maxWidth){line+=' '+word;continue;}
    if(line){lines.push(line);line='';}
    for(const c of Array.from(word)){
      if(line&&ctx.measureText(line+c).width>maxWidth){lines.push(line);line='';}
      line+=c;
    }
  }
  if(line)lines.push(line);
  return lines;
}
export function drawCaptions(ctx:CanvasRenderingContext2D,project:Project,outputMs:number){
 const active=project.captions.filter(c=>c.startMs<=outputMs&&outputMs<c.endMs);
 if(!active.length)return;
 const {width:w,height:h}=ctx.canvas;ctx.save();
 try{
    const text=active.map(c=>c.text).join(' '),style={...DEFAULT_CAPTION_STYLE,...DEFAULT_CAPTION_EXTRAS,...active[0].style};
    const pose=captionPose(style,outputMs-active[0].startMs,active[0].endMs-active[0].startMs);
    if(pose.alpha<=0)return;
    const short=Math.min(w,h), margin=Math.ceil(short*.075);
    const maxWidth=w-margin*2;
    let fontSize=Math.max(12,Math.round(short*.061*style.fontScale)), lines:string[]=[];
    const maxPanelHeight=h*.36;
    for(;;){
      ctx.font=style.fontWeight+' '+fontSize+'px '+CAPTION_FONT_STACKS[style.fontFamily];
      lines=linesFor(ctx,text,maxWidth-fontSize);
      if(lines.length*fontSize*style.lineSpacing+fontSize<=maxPanelHeight||fontSize<=10)break;
      fontSize--;
    }
    if(!lines.length)return;
    const lineHeight=fontSize*style.lineSpacing,padding=Math.ceil(fontSize*.42);
    const visibleLines=Math.min(lines.length,Math.max(1,Math.floor((maxPanelHeight-padding*2)/lineHeight)));
    // Typical bounded nonoverlapping captions fit directly. If a malformed draft
    // outside project validation overflows, clip inside the safe area, never spill.
    const shown=lines.slice(0,visibleLines);
    if(visibleLines<lines.length){
      let last=shown[shown.length-1];
      while(last&&ctx.measureText(last+'…').width>maxWidth-fontSize)last=Array.from(last).slice(0,-1).join('');
      shown[shown.length-1]=last+'…';
    }
    const panelH=shown.length*lineHeight+padding*2;
    const panelW=Math.min(maxWidth,Math.ceil(Math.max(...shown.map(l=>ctx.measureText(l).width))+padding*2));
    const centered=(w-panelW)/2,baseY=style.position==='top'?Math.ceil(h*.12):style.position==='center'?(h-panelH)/2:h-Math.ceil(h*.12)-panelH;
    // Offset ±1 slides from the chosen anchor to the safe available edge.
    // Legacy zero offsets keep exactly the same original pixel geometry.
    const x=centered+style.offsetX*Math.max(0,centered-margin);
    const y=baseY+style.offsetY*(style.offsetY<0?Math.max(0,baseY-margin):Math.max(0,h-margin-panelH-baseY));
    const cx=x+panelW/2,cy=y+panelH/2;
    if(pose.x||pose.y||pose.scale!==1){
      ctx.translate(cx+pose.x*short,cy+pose.y*short);ctx.scale(pose.scale,pose.scale);ctx.translate(-cx,-cy);
    }
    ctx.fillStyle=style.background;ctx.globalAlpha=style.backgroundOpacity*pose.alpha;
    ctx.fillRect(x,y,panelW,panelH);ctx.globalAlpha=style.textOpacity*pose.alpha;
    ctx.textAlign=style.align;ctx.textBaseline='middle';ctx.fillStyle=style.color;
    const textX=style.align==='left'?x+padding:style.align==='right'?x+panelW-padding:cx;
    if(style.outlineWidth>0){ctx.lineJoin='round';ctx.strokeStyle=style.outlineColor;ctx.lineWidth=fontSize*style.outlineWidth;}
    for(let i=0;i<shown.length;i++){
      const lineY=y+padding+lineHeight*(i+.5);
      if(style.outlineWidth>0)ctx.strokeText(shown[i],textX,lineY,maxWidth-padding*2);
      ctx.fillText(shown[i],textX,lineY,maxWidth-padding*2);
    }
 }finally{ctx.restore()}
}
