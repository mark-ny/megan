/** Authored 24 fps output clock, not a claim about the source video FPS. */
export const OUTPUT_FPS=24;
export const outputFrameUs=(index:number)=>Math.round(index*1e6/OUTPUT_FPS);
export function outputFrameCount(durationMs:number){
 if(!Number.isFinite(durationMs)||durationMs<=0)return 0;
 const end=Math.round(durationMs*1000);
 let count=Math.ceil(end*OUTPUT_FPS/1e6);
 while(count>0&&outputFrameUs(count-1)>=end)count--;
 return count;
}
export function stepOutputFrame(positionMs:number,durationMs:number,direction:-1|1):number|null{
 const count=outputFrameCount(durationMs);
 if(!count||!Number.isFinite(positionMs))return null;
 const current=Math.round(Math.max(0,Math.min(durationMs,positionMs))*1000);
 let candidate=Math.min(count-1,Math.floor(current*OUTPUT_FPS/1e6));
 if(direction===1){while(candidate<count&&outputFrameUs(candidate)<=current)candidate++}
 else{if(candidate+1<count&&outputFrameUs(candidate+1)<current)candidate++;while(candidate>=0&&outputFrameUs(candidate)>=current)candidate--}
 return candidate<0||candidate>=count?null:outputFrameUs(candidate)/1000;
}
export function outputFrameIndex(positionMs:number,durationMs:number):number|null{
 const count=outputFrameCount(durationMs);
 if(!count||!Number.isFinite(positionMs))return null;
 const us=Math.round(Math.max(0,Math.min(durationMs,positionMs))*1000);
 let index=Math.min(count-1,Math.floor(us*OUTPUT_FPS/1e6));
 if(index+1<count&&outputFrameUs(index+1)<=us)index++;
 if(outputFrameUs(index)>us)index--;
 return Math.max(0,index);
}
