/** Minimal finite WebM mux for native VP8 and native Opus. No invented codec
 * payloads: validate exact frame plan, audio packet clock and codec preskip. */
import type {VideoFramePlan} from './plan';
type Bytes=Uint8Array<ArrayBuffer>;
export type EncodedVideoPacket={timestampUs:number;durationUs:number;key:boolean;data:Uint8Array};
export type EncodedOpusPacket={timestampUs:number;durationUs:number;data:Uint8Array};
export const OFFLINE_MAX_OUTPUT_BYTES=32*1024*1024;
function bytes(...v:number[]):Bytes{return new Uint8Array(v)}
function concat(parts:readonly Uint8Array[]):Bytes{const n=parts.reduce((a,b)=>a+b.length,0);if(n>OFFLINE_MAX_OUTPUT_BYTES)throw Error('WebM output exceeds local byte limit.');const b=new Uint8Array(n);let p=0;for(const a of parts){b.set(a,p);p+=a.length}return b}
function integer(v:number):Bytes{if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid EBML integer.');let n=1;while(v>=2**(8*n))n++;const a=new Uint8Array(n);for(let i=n-1;i>=0;i--){a[i]=v%256;v=Math.floor(v/256)}return a}
function size(v:number):Bytes{if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid EBML size.');let n=1;while(v>=2**(7*n)-1)n++;const a=new Uint8Array(n);for(let i=n-1;i>=0;i--){a[i]=v%256;v=Math.floor(v/256)}a[0]|=1<<(8-n);return a}
const id=(s:string)=>new Uint8Array(s.match(/../g)!.map(x=>parseInt(x,16)));
const element=(name:string,val:Uint8Array)=>concat([id(name),size(val.length),val]);
const uint=(name:string,val:number)=>element(name,integer(val));
const string=(name:string,val:string)=>element(name,new TextEncoder().encode(val));
const group=(name:string,...parts:Uint8Array[])=>element(name,concat(parts));
function float(name:string,v:number){const a=new Uint8Array(8);new DataView(a.buffer).setFloat64(0,v);return element(name,a)}
function signed8(name:string,value:number){const a=new Uint8Array(8);new DataView(a.buffer).setBigInt64(0,BigInt(value));return element(name,a)}
function block(track:number,timestamp:number,key:boolean,payload:Uint8Array){if(!Number.isSafeInteger(timestamp)||timestamp<-32768||timestamp>32767)throw Error('Local cluster timestamp out of bounds.');const b=new Uint8Array(4);b[0]=0x80|track;new DataView(b.buffer).setInt16(1,timestamp);b[3]=key?0x80:0;return concat([b,payload])}
export function normalizeOpus(head:Uint8Array,packets:readonly EncodedOpusPacket[],targetSamples:number){
 if(head.length!==19||new TextDecoder().decode(head.subarray(0,8))!=='OpusHead'||head[8]!==1||head[9]!==2||head[18]!==0)throw Error('Native encoder did not provide supported OpusHead stereo metadata.');
 const d=new DataView(head.buffer,head.byteOffset,head.byteLength),preskip=d.getUint16(10,true),sampleRate=d.getUint32(12,true);
 if(!preskip||preskip>960||sampleRate!==48000||!Number.isSafeInteger(targetSamples)||targetSamples<1||targetSamples>2880000||!packets.length||packets.length>3002)throw Error('Invalid native Opus clock or configuration.');
 const first=packets[0].timestampUs;
 if(Math.abs(first)>20000)throw Error('Native Opus initial timestamp invalid.');
 for(let i=0;i<packets.length;i++){const p=packets[i];if(Math.abs(p.timestampUs-first-i*20000)>1||p.durationUs!==20000||p.data.length<1||p.data.length>32768)throw Error('Native Opus packet time/size does not match the configured sample clock.');}
 let count=packets.length,padding=count*960-preskip-targetSamples;
 if(padding<0||padding>1920)throw Error('Native Opus output does not cover exactly the authored sample clock.');
 // Trim whole packets that lie wholly after the authored audio samples (no
 // content removed), then represent the remaining partial pad explicitly.
 while(padding>=960&&count>1){count--;padding-=960}
 if(padding<0||padding>=960)throw Error('Invalid final Opus padding.');
 return {packets:packets.slice(0,count),preskip,discardPaddingNs:Math.round(padding*1e9/48000),codecDelayNs:Math.round(preskip*1e9/48000)};
}
export function muxOfflineWebM(width:number,height:number,plan:readonly VideoFramePlan[],video:readonly EncodedVideoPacket[],audio:{head:Uint8Array;packets:readonly EncodedOpusPacket[];targetSamples:number}){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>720||height>720||plan.length!==video.length||!plan.length||plan.length>1440)throw Error('Invalid WebM frame dimensions/count.');
 const durationUs=plan.at(-1)!.timestampUs+plan.at(-1)!.durationUs;
 if(Math.abs(audio.targetSamples-Math.round(durationUs*48000/1e6))>0)throw Error('WebM audio duration mismatch.');
 let lastKey=-1e6,totalBytes=0;
 const v=video.map((p,i)=>{
  const f=plan[i];if(p.timestampUs!==f.timestampUs||p.durationUs!==f.durationUs||!p.data.length||p.data.length>2*1024*1024||Boolean(!(p.data[0]&1))!==p.key)throw Error('Native VP8 frame differs from authored schedule.');
  if(p.key){if(p.data.length<10||p.data[3]!==157||p.data[4]!==1||p.data[5]!==42||((p.data[6]|p.data[7]<<8)&0x3fff)!==width||((p.data[8]|p.data[9]<<8)&0x3fff)!==height)throw Error('Native VP8 keyframe dimensions mismatch.');lastKey=p.timestampUs}
  if(p.timestampUs-lastKey>1000000)throw Error('Native VP8 seek keyframe missing.');
  totalBytes+=p.data.length;
  return {at:Math.round(p.timestampUs/1000),duration:Math.max(1,Math.round((p.timestampUs+p.durationUs)/1000)-Math.round(p.timestampUs/1000)),track:1,key:p.key,data:p.data,discard:0,reference:i===0?0:Math.round(video[i-1].timestampUs/1000)-Math.round(p.timestampUs/1000)};
 });
 const op=normalizeOpus(audio.head,audio.packets,audio.targetSamples);
 const a=op.packets.map((p,i)=>{totalBytes+=p.data.length;return {at:i*20,duration:20,track:2,key:true,data:p.data,discard:i===op.packets.length-1?op.discardPaddingNs:0,reference:0}});
 if(totalBytes>OFFLINE_MAX_OUTPUT_BYTES-1048576)throw Error('Encoded media exceeds the local output cap.');
 const header=group('1a45dfa3',uint('4286',1),uint('42f7',1),uint('42f2',4),uint('42f3',8),string('4282','webm'),uint('4287',4),uint('4285',2));
 const info=group('1549a966',uint('2ad7b1',1000000),float('4489',durationUs/1000),string('4d80','Megan local'),string('5741','Megan local'));
 const tracks=group('1654ae6b',group('ae',uint('d7',1),uint('73c5',1),uint('83',1),uint('9c',0),string('86','V_VP8'),uint('23e383',41666667),group('e0',uint('b0',width),uint('ba',height))),
  group('ae',uint('d7',2),uint('73c5',2),uint('83',2),uint('9c',0),string('86','A_OPUS'),element('63a2',audio.head),uint('56aa',op.codecDelayNs),uint('56bb',80000000),group('e1',float('b5',48000),uint('9f',2))));
 const interleaved=[...v,...a].sort((x,y)=>x.at-y.at||x.track-y.track);
 const clusters:Bytes[]=[],cue:Bytes[]=[];let clusterStart=-1,clusterParts:Bytes[]=[],offset=info.length+tracks.length;
 function finish(){if(clusterStart<0)return;const c=group('1f43b675',uint('e7',clusterStart),...clusterParts);clusters.push(c);offset+=c.length;clusterParts=[]}
 for(const p of interleaved){
  // Every keyframe begins a cue-able cluster, and long intervals are bounded.
  if(clusterStart<0||p.track===1&&p.key&&p.at!==clusterStart||p.at-clusterStart>=2000){
   finish();clusterStart=p.at;
  }
  if(p.track===1&&p.key)cue.push(group('bb',uint('b3',p.at),group('b7',uint('f7',1),uint('f1',offset))));
  const b=block(p.track,p.at-clusterStart,false,p.data);
  if(p.track===1||p.discard)clusterParts.push(group('a0',element('a1',b),uint('9b',p.duration),...(p.track===1&&!p.key?[signed8('fb',p.reference)]:[]),...(p.discard?[signed8('75a2',p.discard)]:[])));
  else clusterParts.push(element('a3',block(p.track,p.at-clusterStart,true,p.data)));
 }
 finish();
 const segment=group('18538067',info,tracks,...clusters,group('1c53bb6b',...cue));
 const blob=new Blob([header,segment],{type:'video/webm'});return {blob,durationUs,videoFrames:video.length,audioPackets:op.packets.length,discardPaddingNs:op.discardPaddingNs};
}
