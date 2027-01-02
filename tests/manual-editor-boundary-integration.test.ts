import assert from 'node:assert/strict';
import {test} from 'node:test';
import {boundaryModeReason} from '../src/lib/manual-editor/boundary-edit-document';
import {boundarySilenceSampleCount} from '../src/lib/manual-editor/boundary-export';
import {encodeOfflineFrames} from '../src/lib/manual-editor/offline/offline-export';
import {planFrames} from '../src/lib/manual-editor/offline/plan';
import type {Project,AssetMetadata} from '../src/lib/manual-editor/timeline';

const a:AssetMetadata={id:'a',name:'a.webm',mime:'video/webm',durationMs:2000,size:10,width:320,height:180},b={...a,id:'b',name:'b.webm'};
const base:Project={version:1,name:'Base',aspect:'16:9',clips:[{id:'a',assetId:'a',inMs:0,outMs:2000,speed:1,volume:0},{id:'b',assetId:'b',inMs:0,outMs:2000,speed:1,volume:0}],captions:[]};
test('boundary mode eligibility explains unsupported edits without removing any data',()=>{
 const before=JSON.stringify(base);
 assert.equal(boundaryModeReason(base,[a,b]),null);
 assert.match(boundaryModeReason({...base,clips:[{...base.clips[0],volume:.5},base.clips[1]]},[a,b])??'',/Mute/);
 assert.match(boundaryModeReason({...base,captions:[{id:'x',text:'keep me',startMs:0,endMs:100}]},[a,b])??'',/captions/);
 assert.match(boundaryModeReason({...base,overlays:[{id:'layer',assetId:'a',startMs:0,endMs:100,hidden:true}]},[a,b])??'',/independent/);
 assert.match(boundaryModeReason({...base,audioTracks:[{id:'song',assetId:'a',startMs:0,inMs:0,outMs:100,volume:0,muted:true,fadeInMs:0,fadeOutMs:0}]},[a,b])??'',/independent/);
 assert.match(boundaryModeReason({...base,clips:[{...base.clips[0],outMs:150},base.clips[1]]},[a,b])??'',/200 ms/);
 assert.match(boundaryModeReason(base,[{...a,width:4096},b])??'',/1080p/);assert.equal(JSON.stringify(base),before);
});
test('transition digital silence targets only the shortened authored clock',()=>{
 assert.equal(boundarySilenceSampleCount(3500000),168000);
 assert.equal(boundarySilenceSampleCount(833333),40000);
 assert.equal(boundarySilenceSampleCount(60000000),2880000);
 for(const n of [-1,0,NaN,Infinity,1.5,60000001])assert.throws(()=>boundarySilenceSampleCount(n));
});
test('shared packet encoder preserves exact legacy frame clock/config, keyframes, prepare order and cancellation',async()=>{
 // Mock only host boundary. No real encoder/decoder execution or synthetic
 // codec output is claimed as media; actual native verification is separate.
 const old={VideoEncoder:globalThis.VideoEncoder,VideoFrame:globalThis.VideoFrame,document:globalThis.document};
 const events:string[]=[],configs:VideoEncoderConfig[]=[],frameClosed:number[]=[],encoded:{timestamp:number;duration:number;key:boolean}[]=[];
 let canvas:{width:number;height:number;getContext:()=>object}|undefined;
 class FakeFrame{timestamp:number;duration:number;constructor(_canvas:unknown,options:{timestamp:number;duration:number}){this.timestamp=options.timestamp;this.duration=options.duration}close(){frameClosed.push(this.timestamp)}}
 class FakeEncoder{
  static async isConfigSupported(config:VideoEncoderConfig){configs.push(config);events.push('capability');return {supported:true,config}}
  state='unconfigured';constructor(private readonly hooks:{output:(chunk:unknown)=>void}){}
  configure(){events.push('configure');this.state='configured'}
  encode(f:FakeFrame,options:{keyFrame:boolean}){encoded.push({timestamp:f.timestamp,duration:f.duration,key:options.keyFrame});this.hooks.output({timestamp:f.timestamp,duration:f.duration,type:options.keyFrame?'key':'delta',byteLength:1,copyTo:(b:Uint8Array)=>{b[0]=1}})}
  async flush(){events.push('flush')}
  close(){events.push('close');this.state='closed'}
 }
 try{
  (globalThis as any).VideoEncoder=FakeEncoder;(globalThis as any).VideoFrame=FakeFrame;
  (globalThis as any).document={createElement(){canvas={width:0,height:0,getContext:()=>({})};return canvas}};
  const plan=planFrames([{assetId:'a',inMs:0,outMs:1100,speed:1,volume:0}]),seen:number[]=[];
  const packets=await encodeOfflineFrames(plan,320,180,new AbortController().signal,()=>{},async(_ctx,f)=>{events.push('draw');seen.push(f.index)},async()=>{events.push('prepare')});
  assert.deepEqual(events.slice(0,4),['capability','prepare','configure','draw']);
  assert.deepEqual(seen,plan.map(f=>f.index));assert.equal(packets.length,plan.length);assert.deepEqual(encoded.map((f,i)=>[f.timestamp,f.duration,f.key]),plan.map((f,i)=>[f.timestampUs,f.durationUs,i%24===0]));
  assert.equal(frameClosed.length,plan.length);assert.equal(configs[0].codec,'vp8');assert.equal(configs[0].bitrate,1300000);assert.equal(canvas?.width,0);assert.equal(canvas?.height,0);assert.equal(events.at(-1),'close');
  const ctrl=new AbortController(),before=encoded.length;
  await assert.rejects(encodeOfflineFrames(plan,320,180,ctrl.signal,()=>{},async()=>{ctrl.abort()}),{name:'AbortError'});
  assert.equal(encoded.length,before);assert.equal(canvas?.width,0);assert.equal(events.at(-1),'close');
 }finally{(globalThis as any).VideoEncoder=old.VideoEncoder;(globalThis as any).VideoFrame=old.VideoFrame;(globalThis as any).document=old.document}
});
