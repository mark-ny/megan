/** Deterministic authored output frame and sample clock, independent of wall time. */
export type Span={assetId:string;inMs:number;outMs:number;speed:.5|1|1.5|2;volume:number};
export type VideoFramePlan={index:number;timestampUs:number;durationUs:number;assetId:string;sourceMs:number;clipIndex:number};
export function planFrames(clips:readonly Span[]):VideoFramePlan[]{
 if(!clips.length||clips.length>24)throw Error('Invalid offline clip count.');
 const spans=clips.map(c=>{
  if(!Number.isSafeInteger(c.inMs)||!Number.isSafeInteger(c.outMs)||c.inMs<0||c.outMs-c.inMs<100||![.5,1,1.5,2].includes(c.speed)||!Number.isFinite(c.volume)||c.volume<0||c.volume>1)throw Error('Invalid offline clip range.');
  return (c.outMs-c.inMs)*1000/c.speed;
 });
 const total=Math.round(spans.reduce((a,b)=>a+b,0));if(total>60000000)throw Error('Offline export exceeds 60 seconds.');
 const result:VideoFramePlan[]=[];let clipIndex=0,base=0;
 for(let i=0;;i++){
  const timestampUs=Math.round(i*1e6/24);if(timestampUs>=total)break;
  while(clipIndex<clips.length-1&&timestampUs>=base+spans[clipIndex]){base+=spans[clipIndex];clipIndex++}
  const c=clips[clipIndex],sourceMs=c.inMs+(timestampUs-base)/1000*c.speed;
  if(sourceMs<c.inMs-1e-7||sourceMs>=c.outMs+1e-7)throw Error('Mapped timeline frame is outside source trim.');
  result.push({index:i,timestampUs,durationUs:Math.min(total,Math.round((i+1)*1e6/24))-timestampUs,assetId:c.assetId,sourceMs:Math.max(c.inMs,Math.min(c.outMs-1e-7,sourceMs)),clipIndex});
 }
 if(!result.length||result.length>1440||result.at(-1)!.timestampUs+result.at(-1)!.durationUs!==total)throw Error('Incomplete offline frame schedule.');
 return result;
}
export function planAudioSamples(clips:readonly Span[]){
 const frames=planFrames(clips),durationUs=frames.at(-1)!.timestampUs+frames.at(-1)!.durationUs;let clock=0;
 const ranges=clips.map(c=>{const startSample=Math.round(clock*48);clock+=(c.outMs-c.inMs)/c.speed;return {assetId:c.assetId,startSample,endSample:Math.round(clock*48),inSourceMs:c.inMs,outSourceMs:c.outMs,playbackRate:c.speed,volume:c.volume}});
 const length=Math.round(durationUs*48000/1e6);if(ranges.at(-1)!.endSample!==length)throw Error('Offline audio/video durations disagree.');
 return {durationUs,length,ranges};
}

/** Represent the authored frame interval by its center within the already
 * selected clip. Rounded native container timestamps can otherwise place a
 * boundary seek (e.g. 41.667ms versus 42ms PTS) on the preceding frame. Never
 * cross the selected source trim or change authored output timestamps. */
export function sampleSourceFrameCenter(frame:VideoFramePlan,clips:readonly Span[]):number{
 const clip=clips[frame.clipIndex];if(!clip||clip.assetId!==frame.assetId||!Number.isFinite(frame.sourceMs)||!Number.isSafeInteger(frame.durationUs)||frame.durationUs<=0)throw Error('Invalid native frame sampling plan.');
 return Math.max(clip.inMs,Math.min(clip.outMs-1e-6,frame.sourceMs+frame.durationUs/2000*clip.speed));
}
