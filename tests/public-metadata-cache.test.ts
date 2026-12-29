import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createPublicMetadataCache} from '../src/lib/public-metadata-cache';
import {quoteImage,validateImageSpec} from '../src/lib/image-studio/provider';
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

test('public snapshot is short-lived, immutable across readers, and force-live routing bypasses settled metadata',async()=>{
 let calls=0,now=1000;
 const cache=createPublicMetadataCache(async()=>({models:[++calls]}),20_000,5000,()=>now);
 const a=await cache.read();
 a.value.models[0]=999;
 assert.deepEqual(await cache.read(),{value:{models:[1]},checkedAt:1000});
 assert.equal(calls,1);
 now+=10;
 assert.deepEqual((await cache.read(undefined,true)).value.models,[2]);
 assert.equal(calls,2);
 now+=19_999;
 assert.equal((await cache.read()).checkedAt,1010);
 now++;
 assert.equal((await cache.read()).value.models[0],3);
});

test('concurrent metadata reads share one request; stopping one caller cannot cancel another',async()=>{
 const first=new AbortController();let calls=0;
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>release=resolve);
 const cache=createPublicMetadataCache(async signal=>{calls++;await gate;assert.equal(signal.aborted,false);return ['fixture'];});
 const a=cache.read(first.signal),b=cache.read(),c=cache.read(undefined,true);
 first.abort(new Error('stopped'));
 await assert.rejects(a,/stopped/);
 release();
 assert.deepEqual((await b).value,['fixture']);assert.deepEqual((await c).value,['fixture']);
 assert.equal(calls,1);
});

test('refresh errors are not cached and expired snapshots are never returned on failure',async()=>{
 let calls=0,now=1;
 const cache=createPublicMetadataCache(async()=>{if(++calls===2)throw Error('metadata unavailable');return calls;},20,500,()=>now);
 assert.equal((await cache.read()).value,1);
 now+=20;
 await assert.rejects(cache.read(),/metadata unavailable/);
 assert.equal((await cache.read()).value,3);
});

test('mock benchmark: repeated public reads avoid redundant 100ms provider round trips',async t=>{
 let calls=0;
 const loader=async()=>{calls++;await pause(100);return {models:['fixture']};};
 let start=performance.now();
 await loader();await loader();await loader();
 const baseline=performance.now()-start;
 calls=0;const cache=createPublicMetadataCache(loader);
 start=performance.now();await cache.read();await cache.read();await cache.read();
 const optimized=performance.now()-start;
 assert.equal(calls,1);
 t.diagnostic('3 sequential metadata reads: '+baseline.toFixed(1)+'ms baseline vs '+optimized.toFixed(1)+'ms cached; provider requests 3 → 1');
});

test('mock benchmark: independent paid image metadata GETs overlap and stay fresh per quote',async t=>{
 const id='example/image',parameters={aspect_ratio:{type:'enum',values:['1:1']},n:{type:'range',min:1,max:1}};
 const model={id,name:'Example',input_modalities:[{type:'text'}],output_modalities:[{type:'image'}],supported_parameters:parameters};
 let price=.04,active=0,peak=0,calls=0;
 const transport=async(url:RequestInfo|URL,init?:RequestInit)=>{
  calls++;active++;peak=Math.max(peak,active);
  assert.equal(init?.cache,'no-store');assert.equal(init?.method,undefined);
  assert.equal(new Headers(init?.headers).has('authorization'),false);
  await pause(100);active--;
  if(String(url).endsWith('/endpoints'))return Response.json({id,endpoints:[{...model,provider_tag:'fixture',pricing:[{billable:'output_image',unit:'image',cost_usd:price}]}]});
  return Response.json({data:[model]});
 };
 const spec=validateImageSpec({modelId:id,prompt:'A dot',ratio:'1:1',freeOnly:false});
 const base='https://openrouter.ai/api/v1/images/models';
 let start=performance.now();
 const metadataInit={cache:'no-store' as const};
 await transport(base,metadataInit);await transport(base+'/'+id+'/endpoints',metadataInit);
 const serial=performance.now()-start;
 calls=0;peak=0;
 start=performance.now();const quote=await quoteImage(spec,transport as typeof fetch);
 const elapsed=performance.now()-start;
 assert.equal(peak,2);assert.equal(quote.estimatedUsd,.04);
 price=.05;
 assert.equal((await quoteImage(spec,transport as typeof fetch)).estimatedUsd,.05);
 assert.equal(calls,4);
 t.diagnostic('2 independent 100ms image GETs: '+serial.toFixed(1)+'ms serial vs '+elapsed.toFixed(1)+'ms parallel; 2 fresh GETs for each quote');
});
