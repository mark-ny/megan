/** Pinned, freestanding Blood transition math. Only four scalar integer
 * arguments cross its ABI; no local media, URLs or host APIs. */
export const TRANSITION_BLOOD_PATH='/transition-blood-v0.0.30.wasm';
export const TRANSITION_BLOOD_SHA256='693875ff66b0864534fabef0ecc5f9605aaa10eebd296c088558d87eb37b13b8';
const WASM_SIZE=744,MAX_WIRE_BYTES=8192,MEMORY_BYTES=1_114_112;
export type TransitionBloodKernel=Readonly<{value:(progress:number,kind:number,curve:number,field:number)=>number}>;
type NativeExports={memory:WebAssembly.Memory;__wasm_call_ctors:()=>void;transition_value:(progress:number,kind:number,curve:number,field:number)=>number};
const expected=['__blood_last_trap_ptr:function','__wasm_call_ctors:function','memory:memory','transition_value:function'].join(',');
const fail=()=>Error('Blood transition math is unavailable or invalid.');
const integer=(v:number,min:number,max:number)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export async function createTransitionBloodKernel(bytes:Uint8Array):Promise<TransitionBloodKernel>{
 if(!(bytes instanceof Uint8Array)||bytes.byteLength!==WASM_SIZE||!globalThis.crypto?.subtle)throw fail();
 const data=new Uint8Array(bytes);
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
 if(sha!==TRANSITION_BLOOD_SHA256)throw fail();
 const mod=await WebAssembly.compile(data);
 if(WebAssembly.Module.imports(mod).length||WebAssembly.Module.exports(mod).map(({name,kind})=>name+':'+kind).sort().join(',')!==expected)throw fail();
 const e=(await WebAssembly.instantiate(mod,{})).exports as unknown as NativeExports;
 const memory=()=>{if(!(e.memory instanceof WebAssembly.Memory)||e.memory.buffer.byteLength!==MEMORY_BYTES)throw fail()};
 memory();if(typeof e.__wasm_call_ctors!=='function'||typeof e.transition_value!=='function')throw fail();
 e.__wasm_call_ctors();memory();
 return Object.freeze({value(progress,kind,curve,field){
  if(!integer(progress,0,1_000_000)||!integer(kind,0,6)||!integer(curve,0,3)||!integer(field,0,7))throw Error('Invalid fixed-point transition input.');
  memory();const result=e.transition_value(progress,kind,curve,field);memory();
  if(!integer(result,0,field<2?2_000_000:field===3||field===4?1:1_000_000))throw fail();return result;
 }});
}
export async function loadTransitionBloodKernel(signal?:AbortSignal):Promise<TransitionBloodKernel>{
 signal?.throwIfAborted();
 const response=await fetch(TRANSITION_BLOOD_PATH,{signal,cache:'force-cache',credentials:'omit',redirect:'error',mode:'same-origin'});
 if(!response.ok)throw fail();
 const length=response.headers.get('content-length');if(length!==null&&!integer(Number(length),1,MAX_WIRE_BYTES))throw fail();
 const reader=response.body?.getReader();if(!reader)throw fail();
 const data=new Uint8Array(WASM_SIZE);let offset=0;
 try{while(true){signal?.throwIfAborted();const {done,value}=await reader.read();if(done)break;if(offset+value.byteLength>WASM_SIZE)throw fail();data.set(value,offset);offset+=value.byteLength}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 signal?.throwIfAborted();if(offset!==WASM_SIZE)throw fail();
 const kernel=await createTransitionBloodKernel(data);signal?.throwIfAborted();return kernel;
}
