import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {CREATIVE_BLOOD_SHA256,CREATIVE_BLOOD_WASM_PATH,createCreativeBloodKernel,loadCreativeBloodKernel,type CreativeEasing} from '../src/lib/manual-editor/creative-blood';
const bytes=new Uint8Array(readFileSync(new URL('../public'+CREATIVE_BLOOD_WASM_PATH,import.meta.url)));
const kinds:CreativeEasing[]=['linear','ease-in','ease-out','ease-in-out'];
function scalar(t:number,kind:CreativeEasing){
 switch(kind){
  case 'linear':return t;
  case 'ease-in':return t**3;
  case 'ease-out':return 1-(1-t)**3;
  case 'ease-in-out':return t<.5?4*t**3:1-4*(1-t)**3;
 }
}
test('the separate pinned Blood WASM is freestanding, exact-fixture and monotonic',async()=>{
 assert.equal(createHash('sha256').update(bytes).digest('hex'),CREATIVE_BLOOD_SHA256);
 const mod=await WebAssembly.compile(bytes);
 assert.deepEqual(WebAssembly.Module.imports(mod),[]);
 const e=(await WebAssembly.instantiate(mod,{})).exports as {creative_ease:(p:number,k:number)=>number;memory:WebAssembly.Memory};
 assert.equal(e.memory.buffer.byteLength,1114112);
 assert.equal(e.creative_ease(1_000_001,0),1_000_001);
 assert.equal(e.creative_ease(-1,0),1_000_001);
 assert.equal(e.creative_ease(500_000,4),1_000_001);
 const kernel=await createCreativeBloodKernel(bytes);
 for(const kind of kinds){
  assert.equal(kernel.ease(0,kind),0);
  assert.equal(kernel.ease(1,kind),1);
  let last=0;
  for(let i=0;i<=10_003;i++){
   const t=i/10_003,actual=kernel.ease(t,kind);
   assert.ok(actual>=last);last=actual;
   assert.ok(Math.abs(actual-scalar(t,kind))<=2.1e-6,kind+' '+t);
  }
 }
 assert.equal(kernel.ease(.25,'ease-in-out'),.0625);
 assert.equal(kernel.ease(.75,'ease-in-out'),.9375);
});
test('rejects altered, oversized, truncated and bogus module bytes before execution',async()=>{
 const altered=bytes.slice();altered[altered.length-1]^=1;
 for(const candidate of [altered,bytes.slice(0,-1),new Uint8Array(bytes.length+1),new Uint8Array(bytes.length)]){
  await assert.rejects(createCreativeBloodKernel(candidate),/unavailable or invalid/);
 }
 const kernel=await createCreativeBloodKernel(bytes);
 for(const t of [-.001,1.001,NaN,Infinity])assert.throws(()=>kernel.ease(t,'linear'),/between 0 and 1/);
 assert.throws(()=>kernel.ease(.5,'unknown' as CreativeEasing),/Unknown/);
});
test('loader retrieves only the bundled asset, bounds streaming response and respects abort',async()=>{
 const original=globalThis.fetch;let called=0;
 try{
  globalThis.fetch=(async(url:RequestInfo|URL,options?:RequestInit)=>{
   called++;assert.equal(url,CREATIVE_BLOOD_WASM_PATH);assert.equal(options?.credentials,'omit');assert.equal(options?.mode,'same-origin');assert.equal(options?.redirect,'error');
   return new Response(bytes,{headers:{'content-length':String(bytes.length)}});
  }) as typeof fetch;
  const kernel=await loadCreativeBloodKernel();
  assert.equal(kernel.ease(.5,'ease-in'),.125);assert.equal(called,1);
  // Compressed wire length need not equal decoded stream length.
  globalThis.fetch=(async()=>new Response(bytes,{headers:{'content-length':'300','content-encoding':'gzip'}})) as typeof fetch;
  assert.equal((await loadCreativeBloodKernel()).ease(.5,'ease-out'),.875);
  const ac=new AbortController();ac.abort();
  await assert.rejects(loadCreativeBloodKernel(ac.signal),{name:'AbortError'});assert.equal(called,1);
  globalThis.fetch=(async()=>new Response(new Uint8Array(bytes.length+1))) as typeof fetch;
  await assert.rejects(loadCreativeBloodKernel(),/invalid/);
  globalThis.fetch=(async()=>new Response(bytes.slice(0,-1))) as typeof fetch;
  await assert.rejects(loadCreativeBloodKernel(),/invalid/);
  globalThis.fetch=(async()=>new Response(bytes,{headers:{'content-length':'1000000'}})) as typeof fetch;
  await assert.rejects(loadCreativeBloodKernel(),/invalid/);
 }finally{globalThis.fetch=original}
});
