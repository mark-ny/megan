/** Local, pinned Blood creative math. Only scalar integer progress enters the
 * freestanding module; no media, credentials or model/API calls are involved.
 * Failure is explicit; calling features can retain their prior manual workflow. */
export const CREATIVE_BLOOD_WASM_PATH='/creative-blood-v0.0.30.wasm';
export const CREATIVE_BLOOD_SHA256='8a11ce928c29e4e266bc13d9c05f426ee6453531675c7e71fc588fa001f48955';
const WASM_SIZE=418, MAX_WIRE_BYTES=8192, FIXED=1_000_000, MEMORY_BYTES=1_114_112;
export type CreativeEasing='linear'|'ease-in'|'ease-out'|'ease-in-out';
export type CreativeBloodKernel=Readonly<{
 ease:(progress:number,kind:CreativeEasing)=>number;
}>;
type CreativeExports={
 memory:WebAssembly.Memory;
 __wasm_call_ctors:()=>void;
 creative_ease:(progress:number,kind:number)=>number;
};
const expectedExports=['__blood_last_trap_ptr:function','__wasm_call_ctors:function','creative_ease:function','memory:memory'].join(',');
function code(kind:CreativeEasing):number{
 switch(kind){
  case 'linear':return 0;
  case 'ease-in':return 1;
  case 'ease-out':return 2;
  case 'ease-in-out':return 3;
  default:throw Error('Unknown creative easing.');
 }
}
function failed(){return Error('Blood creative math is unavailable or invalid. Reload Megan.');}
/** Validate the exact reviewed binary before executing any code. Its only
 * functional export accepts scalar arguments; no allocator or shared buffers
 * are exposed by this ABI. Memory size is checked at initialization and on
 * every call, and the result must be in the admitted fixed-point domain. */
export async function createCreativeBloodKernel(bytes:Uint8Array):Promise<CreativeBloodKernel>{
 if(!(bytes instanceof Uint8Array)||bytes.byteLength!==WASM_SIZE||!globalThis.crypto?.subtle)throw failed();
 // Copy first so caller mutation or a stale buffer can't change the checked
 // bytes between digest verification and compilation.
 const data=new Uint8Array(bytes);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');
 if(hash!==CREATIVE_BLOOD_SHA256)throw failed();
 const mod=await WebAssembly.compile(data);
 if(WebAssembly.Module.imports(mod).length||
    WebAssembly.Module.exports(mod).map(({name,kind})=>name+':'+kind).sort().join(',')!==expectedExports)throw failed();
 const instance=await WebAssembly.instantiate(mod,{});
 const e=instance.exports as unknown as CreativeExports;
 const verifyMemory=()=>{
  if(!(e.memory instanceof WebAssembly.Memory)||e.memory.buffer.byteLength!==MEMORY_BYTES)throw failed();
 };
 verifyMemory();
 if(typeof e.__wasm_call_ctors!=='function'||typeof e.creative_ease!=='function')throw failed();
 e.__wasm_call_ctors();verifyMemory();
 return Object.freeze({
  ease(progress:number,kind:CreativeEasing){
   if(!Number.isFinite(progress)||progress<0||progress>1)throw Error('Creative easing progress must be between 0 and 1.');
   const id=code(kind);verifyMemory();
   const fixed=e.creative_ease(Math.round(progress*FIXED),id);verifyMemory();
   if(!Number.isSafeInteger(fixed)||fixed<0||fixed>FIXED)throw failed();
   return fixed/FIXED;
  },
 });
}
/** Load a bounded static same-origin asset only, never send user media or
 * arbitrary URLs. Aborting a feature cancels the in-progress asset request. */
export async function loadCreativeBloodKernel(signal?:AbortSignal):Promise<CreativeBloodKernel>{
 signal?.throwIfAborted();
 const result=await fetch(CREATIVE_BLOOD_WASM_PATH,{signal,cache:'force-cache',credentials:'omit',redirect:'error',mode:'same-origin'});
 if(!result.ok)throw failed();
 const length=result.headers.get('content-length');
 // Encoded Content-Length can differ from the decoded streamed size when
 // the hosting CDN compresses the asset. Bound both independently.
 if(length!==null&&(!Number.isSafeInteger(Number(length))||Number(length)<=0||Number(length)>MAX_WIRE_BYTES))throw failed();
 const reader=result.body?.getReader();
 if(!reader)throw failed();
 const bytes=new Uint8Array(WASM_SIZE);let offset=0;
 try{
  while(true){
   signal?.throwIfAborted();
   const {value,done}=await reader.read();if(done)break;
   if(offset+value.byteLength>WASM_SIZE)throw failed();
   bytes.set(value,offset);offset+=value.byteLength;
  }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 signal?.throwIfAborted();
 if(offset!==WASM_SIZE)throw failed();
 const kernel=await createCreativeBloodKernel(bytes);
 signal?.throwIfAborted();
 return kernel;
}
