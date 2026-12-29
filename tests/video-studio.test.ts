import test from 'node:test';
import assert from 'node:assert/strict';
import {createVideoService} from '../src/lib/video/service';
import {normalizeCatalog,validateInput,estimate} from '../src/lib/video/catalog';
import {unseal,type JobReceipt,type QuoteReceipt,type Owner} from '../src/lib/video/security';

const secret=Buffer.alloc(32,37).toString('base64');
const alice:Owner={namespace:'account:alice',key:'sk-or-v1-test-alice'};
const bob:Owner={namespace:'account:bob',key:alice.key};
const input={model:'google/veo-3.1-lite',prompt:'A paper boat on a lake',duration:4,resolution:'720p',aspectRatio:'9:16'};
const model={id:input.model,name:'Veo 3.1 Lite',output_modalities:[{type:'video',supported_parameters:{generate_audio:{type:'boolean'}}}],pricing_skus:{duration_seconds_without_audio_720p:'0.03',duration_seconds_with_audio_720p:'0.05'},supported_durations:[4,6,8],supported_aspect_ratios:['16:9','9:16'],supported_resolutions:['720p'],required_input_modalities:['text'],supported_frame_images:['first_frame']};
const id='gen-vid-fixture123',base='https://openrouter.ai/api/v1/videos';
const mp4=Uint8Array.of(0,0,0,16,102,116,121,112,105,115,111,109,0,0,0,0);
function fixture(){
 let now=10_000,price='0.03',foreign=false,submitTimeout=false,badMp4=false,unsafeDownload=false,redirectDownload=false;
 const calls:{url:string;method:string;headers:Headers;body:unknown}[]=[];
 const transport=(async(url:string|URL|Request,init?:RequestInit)=>{
  const target=String(url),method=init?.method||'GET',headers=new Headers(init?.headers);
  calls.push({url:target,method,headers,body:init?.body?JSON.parse(String(init.body)):null});
  assert.equal(init?.redirect,'error');
  if(target===base+'/models')return Response.json({data:[{...model,pricing_skus:{...model.pricing_skus,duration_seconds_without_audio_720p:price}}]});
  if(target===base&&method==='POST'){
   if(submitTimeout)throw Error('timeout');
   return Response.json({id,polling_url:foreign?'https://evil.test/'+id:base+'/'+id},{status:202});
  }
  if(target===base+'/'+id)return Response.json({id,status:'completed',progress:100,usage:{cost:0.12,is_byok:false},unsigned_urls:[unsafeDownload?'https://evil.test/a':base+'/'+id+'/content?index=0']});
  if(target===base+'/'+id+'/content?index=0'&&redirectDownload)return new Response(null,{status:302,headers:{Location:'https://evil.test/storage'}});
  if(target===base+'/'+id+'/content?index=0')return new Response(badMp4?new Uint8Array(16):mp4,{headers:{'Content-Type':'video/mp4'}});
  throw Error('unexpected request '+target);
 }) as typeof fetch;
 return {svc:createVideoService(transport,secret,()=>now),calls,advance:(ms:number)=>{now+=ms},setPrice:(p:string)=>{price=p},foreign:()=>{foreign=true},timeout:()=>{submitTimeout=true},badMp4:()=>{badMp4=true},unsafeDownload:()=>{unsafeDownload=true},redirectDownload:()=>{redirectDownload=true}};
}
test('live-price parsing fails closed for unknown billing families and unsupported models',()=>{
 const list=normalizeCatalog({data:[model,{...model,id:'unknown/free'},{...model,pricing_skus:{...model.pricing_skus,unknown:'0.03'}}]});
 assert.equal(list.length,1);assert.equal(estimate(list,validateInput(input)).cost,120000);
 assert.throws(()=>estimate(list,validateInput({...input,duration:12})));
 assert.throws(()=>validateInput({...input,frame:'https://127.0.0.1/img.png'}));
 assert.throws(()=>validateInput({...input,frame:'data:image/png;base64,SGVsbG8='}));
 assert.throws(()=>validateInput({...input,generate_audio:true}));
});
test('explicit per-quote confirmation, exact settings, and updated live price',async()=>{
 const f=fixture(),q=await f.svc.quote(input,alice);
 assert.equal(q.estimatedCostUsd,0.12);assert.equal(f.calls.filter(x=>x.method==='POST').length,0);
 await assert.rejects(f.svc.submit(input,q.quote,false,alice),/Confirm/);
 await assert.rejects(f.svc.submit({...input,prompt:'different'},q.quote,true,alice),/changed/);
 f.setPrice('0.04');await assert.rejects(f.svc.submit(input,q.quote,true,alice),/price changed/);
 assert.equal(f.calls.filter(x=>x.method==='POST').length,0);
});
test('same idempotency key for exact recovery, silent output, opaque owner-bound receipts',async()=>{
 const f=fixture(),q=await f.svc.quote(input,alice);
 const a=await f.svc.submit(input,q.quote,true,alice),b=await f.svc.submit(input,q.quote,true,alice);
 const posts=f.calls.filter(x=>x.method==='POST');
 assert.equal(posts[0].headers.get('Idempotency-Key'),posts[1].headers.get('Idempotency-Key'));
 assert.equal((posts[0].body as any).generate_audio,false);assert.equal(posts[0].headers.get('Authorization'),'Bearer '+alice.key);
 assert.equal(unseal<JobReceipt>(a.job,'job',alice,secret,10000).id,id);
 assert.equal(unseal<JobReceipt>(b.job,'job',alice,secret,10000).id,id);
 assert(!a.job.includes(id));assert(!a.job.includes(alice.key));assert(!q.quote.includes(input.prompt));
 await assert.rejects(f.svc.submit(input,q.quote,true,bob),/not connected/);
 await assert.rejects(f.svc.status(a.job,bob),/not connected/);
 await assert.rejects(f.svc.status(a.job,{...alice,key:'different'}),/not connected/);
 await assert.rejects(f.svc.status(a.job.slice(0,-3)+'xxx',alice),/invalid/);
 const s=await f.svc.status(a.job,alice);assert.equal(s.finalCostUsd,0.12);assert(s.downloadable);
 const d=await f.svc.download(a.job,alice);assert.deepEqual(new Uint8Array(await new Response(d).arrayBuffer()),mp4);
 f.advance(86_400_001);await assert.rejects(f.svc.status(a.job,alice),/expired/);
});
test('quote expiry and browser separation',async()=>{
 const f=fixture(),guest={namespace:'browser:first',key:alice.key};
 const q=await f.svc.quote(input,guest);
 await assert.rejects(f.svc.submit(input,q.quote,true,{...guest,namespace:'browser:second'}),/invalid/);
 f.advance(600_001);await assert.rejects(f.svc.submit(input,q.quote,true,guest),/expired/);
 assert.equal(f.calls.filter(x=>x.method==='POST').length,0);
});
test('ambiguous timeout or malicious polling URL: never follow or auto-retry',async()=>{
 const f=fixture(),q=await f.svc.quote(input,alice);f.timeout();
 await assert.rejects(f.svc.submit(input,q.quote,true,alice),(e:any)=>e.ambiguous===true);
 assert.equal(f.calls.filter(x=>x.method==='POST').length,1);
 const g=fixture(),q2=await g.svc.quote(input,alice);g.foreign();
 await assert.rejects(g.svc.submit(input,q2.quote,true,alice),(e:any)=>e.ambiguous===true);
 assert(g.calls.every(c=>c.url.startsWith(base)));
});
test('reject cross-origin download URL and invalid media container',async()=>{
 const f=fixture(),q=await f.svc.quote(input,alice),j=await f.svc.submit(input,q.quote,true,alice);
 f.unsafeDownload();await assert.rejects(f.svc.download(j.job,alice),/invalid video receipt/);
 assert(f.calls.every(c=>c.url.startsWith(base)));
 const g=fixture(),q2=await g.svc.quote(input,alice),j2=await g.svc.submit(input,q2.quote,true,alice);
 g.badMp4();await assert.rejects(g.svc.download(j2.job,alice),/Invalid MP4/);
});

test('authenticated content redirect is never followed or sent credentials',async()=>{
 const f=fixture(),q=await f.svc.quote(input,alice),j=await f.svc.submit(input,q.quote,true,alice);
 f.redirectDownload();await assert.rejects(f.svc.download(j.job,alice),/did not return an MP4/);
 assert(f.calls.every(c=>c.url.startsWith(base)));
});
