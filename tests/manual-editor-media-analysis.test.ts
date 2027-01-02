import test from 'node:test';
import assert from 'node:assert/strict';
import {peakEnvelope,clipPeakEnvelope,estimateTransientCandidates,extractThumbnails,analyzeAudioWaveform,MAX_ANALYSIS_AUDIO_BYTES} from '../src/lib/manual-editor/media-analysis';
import type {LocalAsset} from '../src/lib/manual-editor/media';

const local=(durationMs=1000,size=12):LocalAsset=>({meta:{id:'local-test',name:'local.webm',durationMs,width:320,height:180,mime:'video/webm',size},blob:new Blob([new Uint8Array(size)],{type:'video/webm'}),url:'https://not-used.invalid/video'});
test('waveform preserves peak amplitude, considers all channels and clips invalid samples',()=>{
 assert.deepEqual(peakEnvelope([new Float32Array([0,.25,0,-.125,2,NaN,0,0]),new Float32Array([0,0,-.5,0,0,0,.75,0])],4),[.25,.5,1,.75]);
 assert.deepEqual(peakEnvelope([new Float32Array([0,0,0])],192),[0,0,0]);
 assert.throws(()=>peakEnvelope([new Float32Array(1),new Float32Array(2)],4),/complete decoded/);
 assert.throws(()=>peakEnvelope([new Float32Array(1)],513),/Waveform bin count/);
});
test('transient candidates are strongest local rises, sorted and spaced; quiet and steady clips give none',()=>{
 const p=[0,.25,0,.5,0,0,0,0,.3,0,0,.8,0,0,0,0];
 const points=estimateTransientCandidates(p,1600);
 assert.deepEqual(points,[300,800,1100]);
 assert.deepEqual(estimateTransientCandidates([.02,.02,.03],1000),[]);
 assert.deepEqual(estimateTransientCandidates([.3,.3,.3],1000),[]);
 assert.deepEqual(estimateTransientCandidates([NaN,0],1000),[]);
});
test('thumbnail count, range, bytes and cancellation are rejected before browser resources',async()=>{
 await assert.rejects(extractThumbnails(local(),{count:13}),/Thumbnail count/);
 await assert.rejects(extractThumbnails(local(),{startMs:900,endMs:1001}),/range/);
 await assert.rejects(extractThumbnails({...local(),blob:new Blob(['bad'],{type:'video/mp4'})}),/matching local media/);
 const abort=new AbortController();abort.abort();
 await assert.rejects(extractThumbnails(local(),{signal:abort.signal}),{name:'AbortError'});
 await assert.rejects(analyzeAudioWaveform(local(),{signal:abort.signal}),{name:'AbortError'});
});
test('audio analysis declines long or large sources honestly without starting native decode',async()=>{
 const long=await analyzeAudioWaveform(local(61000));assert.equal(long.status,'unavailable');
 if(long.status==='unavailable')assert.match(long.reason,/60 seconds/);
 const large=await analyzeAudioWaveform(local(1000,MAX_ANALYSIS_AUDIO_BYTES+1));assert.equal(large.status,'unavailable');
 if(large.status==='unavailable')assert.match(large.reason,/24 MiB/);
 const invalid=await analyzeAudioWaveform(local());assert.equal(invalid.status,'unavailable');
 await assert.rejects(analyzeAudioWaveform(local(),{bins:513}),/Waveform bin count/);
});

test('clip peaks follow exact source ranges and preserve trailing silent video',()=>{
 const audio={status:'ready' as const,durationMs:1000,peaks:[.1,.2,.3,.4],transientCandidatesMs:[]};
 assert.deepEqual(clipPeakEnvelope(audio,500,1500),[.3,.4,0,0]);
 assert.deepEqual(clipPeakEnvelope(audio,1000,1750),[0,0,0]);
});
