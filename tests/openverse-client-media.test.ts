import test from 'node:test';import assert from 'node:assert/strict';
import {mediaDescriptor,sourceBoundMedia,thumbnailURL,fetchAsset,validMagic,assetFilename,MAX_MEDIA_BYTES} from '../src/lib/openverse/client-media';
const audio='https://cdn.freesound.org/previews/1/1234_999-hq.mp3',sound='https://freesound.org/people/fixture/sounds/1234',image='https://live.staticflickr.com/2/1234_12345678_o.jpg',photo='https://www.flickr.com/photos/fixture/1234';
const desc=mediaDescriptor(audio,'audio-preview')!;
test('canonical URLs, same-source IDs, raster types only',()=>{
 assert.equal(sourceBoundMedia(audio,'audio-preview','freesound',sound)?.mime,'audio/mpeg');assert.ok(sourceBoundMedia(image,'image-original','flickr',photo));
 for(const bad of [audio+'?token=x',audio+'#x',audio.replace('https:','http:'),audio.replace('/1/','/2/'),audio.replace('cdn.freesound.org','cdn.freesound.org.evil.org'),audio.replace('cdn.freesound.org','u@cdn.freesound.org'),audio.replace('mp3','wav')])assert.equal(mediaDescriptor(bad,'audio-preview'),undefined,bad);
 assert.equal(sourceBoundMedia(audio,'audio-preview','freesound',sound.replace('1234','999')),undefined);
 assert.equal(sourceBoundMedia(image,'image-original','flickr',photo.replace('1234','999')),undefined);
 assert.equal(mediaDescriptor(image.replace('jpg','svg'),'image-original'),undefined);
 assert.ok(sourceBoundMedia('https://upload.wikimedia.org/wikipedia/commons/f/f1/Foo_bar.png','image-original','wikimedia','https://commons.wikimedia.org/wiki/File:Foo%20bar.png'));
 assert.equal(mediaDescriptor('https://upload.wikimedia.org/wikipedia/commons/f/f1/Foo%2Fbar.png','image-original'),undefined);
 assert.equal(thumbnailURL('https://evil.org/x.png','f0bab639-c330-46fa-ac87-9a2c1f5a9708'),undefined);
 assert.equal(assetFilename('../test',desc),'openverse-test-preview.mp3');
});
test('strict credentials, redirect, MIME and magic',async()=>{
 const bytes=new Uint8Array([73,68,51,4,0,0,0,0,0,0,0]);let called=false;
 const result=await fetchAsset(desc,new AbortController().signal,async(u,init)=>{called=true;assert.equal(u,audio);assert.equal(init?.credentials,'omit');assert.equal(init?.redirect,'error');assert.equal(init?.mode,'cors');assert.equal(init?.referrerPolicy,'no-referrer');return new Response(bytes,{headers:{'Content-Type':'audio/mpeg'}})});
 assert.ok(called);assert.equal(result.size,bytes.length);assert.deepEqual(new Uint8Array(await result.arrayBuffer()),bytes);
 for(const [body,header] of [[bytes,{'Content-Type':'text/html'}],[new Uint8Array([1,2,3]),{'Content-Type':'audio/mpeg'}],[bytes,{'Content-Type':'audio/mpeg','Content-Length':String(MAX_MEDIA_BYTES+1)}]] as const){await assert.rejects(fetchAsset(desc,new AbortController().signal,async()=>new Response(body,{headers:header})))}
 assert.equal(validMagic(new Uint8Array([137,80,78,71,13,10,26,10]),'image/png'),true);
});
test('unknown-length stream cap and cancellation',async()=>{
 const chunk=new Uint8Array(1024*1024);let n=0,cancelled=false;const stream=new ReadableStream<Uint8Array>({pull(c){if(n++<27)c.enqueue(chunk);else c.close()},cancel(){cancelled=true}});
 await assert.rejects(fetchAsset(desc,new AbortController().signal,async()=>new Response(stream,{headers:{'Content-Type':'audio/mpeg'}})),/25 MiB/);assert.ok(cancelled);
 const c=new AbortController();c.abort();await assert.rejects(fetchAsset(desc,c.signal,async()=>new Response(new Uint8Array([73,68,51,4,0,0,0,0,0,0]),{headers:{'Content-Type':'audio/mpeg'}})));
});
