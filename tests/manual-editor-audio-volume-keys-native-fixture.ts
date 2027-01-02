import {scheduleTrackAudio} from '../src/lib/manual-editor/track-render';
import {audioEffectiveGainAt} from '../src/lib/manual-editor/audio-volume-keyframes';
import type {AudioTrack} from '../src/lib/manual-editor/timeline';
const output=document.querySelector<HTMLOutputElement>('output')!;
async function run(){
 const sampleRate=48000,context=new OfflineAudioContext(1,sampleRate*4,sampleRate),buffer=context.createBuffer(1,sampleRate*3,sampleRate);
 buffer.getChannelData(0).fill(.25);
 const track:AudioTrack={id:'a',assetId:'a',startMs:1000,inMs:500,outMs:2500,volume:0,fadeInMs:500,fadeOutMs:250,volumeKeys:[{at:0,volume:0},{at:250000,volume:2},{at:1000000,volume:.5}]};
 const mix=scheduleTrackAudio(context as unknown as AudioContext,context.destination,[track],new Map([['a',buffer]]),0,4000,0);
 try{
  const result=await context.startRendering(),pcm=result.getChannelData(0),points=[500,1000,1125,1250,1375,1500,2000,2800,2990,3200];
  const samples=points.map(ms=>({ms,actual:pcm[Math.round(ms*sampleRate/1000)],expected:.25*audioEffectiveGainAt(track,ms-track.startMs)}));
  if(samples.some(({actual,expected})=>Math.abs(actual-expected)>.0005))throw Error(JSON.stringify(samples));
  output.value=JSON.stringify({samples,frames:pcm.length,sampleRate});
 }finally{mix.dispose()}
}
void run().catch(error=>{output.value=String(error)});
