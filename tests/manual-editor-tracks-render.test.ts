import test from 'node:test';
import assert from 'node:assert/strict';
import {planTrackAudio} from '../src/lib/manual-editor/track-render';
import type {AudioTrack} from '../src/lib/manual-editor/timeline';

const clip:AudioTrack={id:'a',assetId:'audio',startMs:1000,inMs:200,outMs:2200,volume:.6,fadeInMs:500,fadeOutMs:500};

test('audio schedule is half-open, source-trimmed and output-relative',()=>{
 assert.equal(planTrackAudio(clip,0,1000),null);
 assert.equal(planTrackAudio(clip,3000,3200),null);
 assert.deepEqual(planTrackAudio(clip,0,4000),{
  assetId:'audio',whenMs:1000,sourceMs:200,durationMs:2000,
  gainPoints:[{atMs:1000,gain:0},{atMs:1500,gain:.6},{atMs:2500,gain:.6},{atMs:3000,gain:0}]
 });
});
test('resume inside fade and segment end uses exact envelope and source offset',()=>{
 assert.deepEqual(planTrackAudio(clip,1250,1500),{
  assetId:'audio',whenMs:0,sourceMs:450,durationMs:250,
  gainPoints:[{atMs:0,gain:.3},{atMs:250,gain:.6}]
 });
 assert.deepEqual(planTrackAudio(clip,2750,2900),{
  assetId:'audio',whenMs:0,sourceMs:1950,durationMs:150,
  gainPoints:[{atMs:0,gain:.3},{atMs:150,gain:.12}]
 });
});
test('mute and zero fades do not invent sound or envelope edges',()=>{
 assert.equal(planTrackAudio({...clip,volume:0},0,4000),null);
 assert.deepEqual(planTrackAudio({...clip,fadeInMs:0,fadeOutMs:0},1500,2000),{
  assetId:'audio',whenMs:0,sourceMs:700,durationMs:500,
  gainPoints:[{atMs:0,gain:.6},{atMs:500,gain:.6}]
 });
});
