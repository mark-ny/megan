import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareAssetForEditor} from '../src/lib/openverse/saved-assets';
import {sourceBoundMedia} from '../src/lib/openverse/client-media';
import {attributionFromSavedAsset,validateAssetAttribution} from '../src/lib/manual-editor/asset-attribution';
import {validateAssetMetadata,validateProject,createProject,appendClip,upsertAudioTrack} from '../src/lib/manual-editor/timeline';
import type {AssetResult} from '../src/lib/openverse/search';

const id='f0bab639-c330-46fa-ac87-9a2c1f5a9708',url='https://cdn.freesound.org/previews/1/1234_999-hq.mp3',landing='https://freesound.org/people/fixture/sounds/1234';
const result:AssetResult={id,kind:'audio',title:'Fixture nonmusical sound effect',creator:'Fixture maker',source:'freesound',license:'cc0',licenseVersion:'1.0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/',sourceUrl:landing,openverseUrl:'https://openverse.org/audio/'+id,credit:'Fixture nonmusical sound effect by Fixture maker · CC0',durationMs:500,previewUrl:url,downloadUrl:url,downloadKind:'audio-preview'};
const desc=sourceBoundMedia(url,'audio-preview','freesound',landing)!;
const bytes=new Uint8Array([73,68,51,3,0,0,0,0,0,0,15,42]);
const blob=new Blob([bytes],{type:'audio/mpeg'});

test('direct editor preparation validates a source-bound preview and returns byte-identical File without IndexedDB',async()=>{
 assert.equal(typeof indexedDB,'undefined');
 const prepared=await prepareAssetForEditor('owner',result,desc,blob);
 assert.ok(prepared.file instanceof File);assert.deepEqual(new Uint8Array(await prepared.file.arrayBuffer()),bytes);
 assert.equal(prepared.asset.credit,result.credit);assert.equal(prepared.asset.previewOnly,true);assert.equal(prepared.asset.sourceUrl,landing);assert.equal(prepared.asset.licenseUrl,result.licenseUrl);
});

test('direct editor preparation rejects incorrect source, format, license or cancellation',async()=>{
 await assert.rejects(prepareAssetForEditor('',result,desc,blob),/Sign in/);
 await assert.rejects(prepareAssetForEditor('owner',{...result,sourceUrl:'https://example.org/wrong'},desc,blob),/source or license/);
 await assert.rejects(prepareAssetForEditor('owner',{...result,licenseUrl:'https://example.org/incorrect'},desc,blob),/source or license/);
 await assert.rejects(prepareAssetForEditor('owner',result,desc,new Blob(['not mp3'],{type:'audio/mpeg'})),/bytes do not match/);
 const c=new AbortController();c.abort();await assert.rejects(prepareAssetForEditor('owner',result,desc,blob,c.signal),{name:'AbortError'});
});

test('asset attribution is optional and preserved with project metadata; links cannot be executable',async()=>{
 const {asset}=await prepareAssetForEditor('owner',result,desc,blob);
 const attribution=attributionFromSavedAsset(asset);
 const audio=validateAssetMetadata({id:'audio',name:'Fixture noise',durationMs:500,width:1,height:1,mime:'audio/mpeg',size:blob.size,attribution});
 assert.deepEqual(audio.attribution,attribution);assert.deepEqual(validateAssetMetadata(JSON.parse(JSON.stringify(audio))),audio);
 const video=validateAssetMetadata({id:'video',name:'Base video',durationMs:1500,width:320,height:180,mime:'video/webm',size:200});
 assert.equal(video.attribution,undefined);
 const project=upsertAudioTrack(appendClip(createProject(),'video',[video,audio]),{id:'effect',assetId:'audio',startMs:500,inMs:0,outMs:500,volume:.7,fadeInMs:0,fadeOutMs:0},[video,audio]);
 assert.deepEqual(validateProject(project,[video,audio]),project);
 assert.throws(()=>validateAssetMetadata({...video,attribution}),/source metadata/);
 for(const patch of [{sourceUrl:'javascript:alert(1)'},{sourceUrl:'https://evil.example/people/fixture/sounds/1234'},{licenseUrl:'https://evil.example'},{openverseUrl:'https://evil.example'},{previewOnly:false},{command:'execute'}]){
  assert.throws(()=>validateAssetAttribution({...attribution,...patch},'audio'),Error);
 }
});
