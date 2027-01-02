import {TEMPLATE_MAX_SAMPLES,type FrameStatistics,type EffectStatistics,type ReferenceStyle} from './model';
export const BLOOD_WASM_PATH='/reference-template-blood-v0.0.30.wasm';
const MAX_WASM_BYTES=128*1024;
type Exports={memory:WebAssembly.Memory;__wasm_call_ctors?:()=>void;
 blood_alloc:(size:number,alignment:number)=>number;blood_free:(pointer:number,size:number)=>void;
 infer_reference_cuts:(features:number,featureLength:number,duration:number,cuts:number,cutLength:number)=>number;
 refine_reference_cuts:(features:number,featureLength:number,duration:number,cuts:number,cutLength:number)=>number;
 infer_reference_style:(features:number,featureLength:number,start:number,end:number,shotMs:number,output:number,outputLength:number)=>number};
/** Actual Blood compiler output, no imported functions (therefore no host or network access). */
export async function inferBloodCuts(bytes:Uint8Array,frames:readonly FrameStatistics[],durationMs:number):Promise<number[]>{return (await runBlood(bytes,frames,durationMs)).cuts}
export async function inferBloodTemplate(bytes:Uint8Array,frames:readonly EffectStatistics[],durationMs:number):Promise<{cuts:number[];styles:(ReferenceStyle|undefined)[]}>{return runBlood(bytes,frames,durationMs,frames)}
async function runBlood(bytes:Uint8Array,frames:readonly FrameStatistics[],durationMs:number,effects?:readonly EffectStatistics[]):Promise<{cuts:number[];styles:(ReferenceStyle|undefined)[]}>{
 if(frames.length<2||frames.length>TEMPLATE_MAX_SAMPLES||!Number.isSafeInteger(durationMs)||durationMs<250||durationMs>60000)throw Error('Invalid reference analysis input.');
 if(bytes.byteLength<8||bytes.byteLength>MAX_WASM_BYTES)throw Error('Blood analysis core is unavailable or invalid.');
 if(frames.some((f,i)=>![f.timeMs,f.change,f.returnChange].every(Number.isSafeInteger)||f.timeMs<0||f.timeMs>=durationMs||f.change<0||f.change>1000||f.returnChange<0||f.returnChange>1000||i>0&&f.timeMs<=frames[i-1].timeMs))throw Error('Invalid reference frame statistics.');
 const mod=await WebAssembly.compile(bytes.slice().buffer);
 if(WebAssembly.Module.imports(mod).length)throw Error('Blood analysis core unexpectedly requires host imports.');
 const instance=await WebAssembly.instantiate(mod,{});
 const e=instance.exports as unknown as Exports;
 if(!(e.memory instanceof WebAssembly.Memory)||typeof e.blood_alloc!=='function'||typeof e.blood_free!=='function'||typeof e.infer_reference_cuts!=='function')throw Error('Invalid Blood core interface.');
 e.__wasm_call_ctors?.();
 if(effects&&(typeof e.infer_reference_style!=='function'||typeof e.refine_reference_cuts!=='function'))throw Error('Blood effect classifier is unavailable. Reload Megan.');
 const inputLen=frames.length*3,inputSize=inputLen*4,outSize=frames.length*4;
 const a=e.blood_alloc(inputSize,16)>>>0,b=e.blood_alloc(outSize,16)>>>0;
 if(!a||!b||a+inputSize>e.memory.buffer.byteLength||b+outSize>e.memory.buffer.byteLength||a%4||b%4||a<b+outSize&&b<a+inputSize)throw Error('Blood analysis memory allocation failed.');
 let safe=false;
 try{
  const input=new Uint32Array(e.memory.buffer,a,inputLen),out=new Uint32Array(e.memory.buffer,b,frames.length);
  frames.forEach((f,i)=>{input[i*3]=f.timeMs;input[i*3+1]=f.change;input[i*3+2]=f.returnChange});out.fill(0);
  const code=e.infer_reference_cuts(a,inputLen,durationMs,b,frames.length);
  // Do not reuse a stale memory view after possible memory.grow.
  let result=Array.from(new Uint32Array(e.memory.buffer,b,frames.length));
  safe=true;
  if(code!==1||result[0]!==0||result.some(x=>x>1000)||result.filter(Boolean).length>23)throw Error('Blood analysis rejected the sampled reference.');
  const styles:(ReferenceStyle|undefined)[]=[];let flashUsed=false;
  if(effects){
   const effectLen=effects.length*10,effectSize=effectLen*4,styleSize=20;
   const c=e.blood_alloc(effectSize,16)>>>0,d=e.blood_alloc(styleSize,16)>>>0;
   const ranges=[[a,inputSize],[b,outSize],[c,effectSize],[d,styleSize]];
   if(ranges.some(([address,size],i)=>!address||address%4||address+size>e.memory.buffer.byteLength||ranges.slice(0,i).some(([other,otherSize])=>address<other+otherSize&&other<address+size)))throw Error('Blood effect memory allocation failed.');
   try{
    const packed=new Uint32Array(e.memory.buffer,c,effectLen);
    effects.forEach((f,i)=>{
     const values=[f.timeMs,f.change,f.returnChange,f.luma,f.dark,f.bright,f.centroidX,f.spread,f.energy,f.horizontalChange];
     if(values.slice(1).some(x=>!Number.isSafeInteger(x)||x<0||x>1000))throw Error('Invalid measured effect statistics.');
     packed.set(values,i*10);
    });
    const refinement=e.refine_reference_cuts(c,effectLen,durationMs,b,frames.length);
    result=Array.from(new Uint32Array(e.memory.buffer,b,frames.length));
    if(refinement!==1||result[0]!==0||result.some(x=>x>1000)||result.filter(Boolean).length>23)throw Error('Blood cut refinement rejected the reference.');
    const indices=[0,...result.map((v,i)=>v?i:0).filter(Boolean)];
    const mid=(i:number)=>Math.round((frames[i-1].timeMs+frames[i].timeMs)/2);
    for(let i=0;i<indices.length;i++){
     const start=indices[i],end=indices[i+1]??frames.length;
     const shotMs=(end===frames.length?durationMs:mid(end))-(start===0?0:mid(start));
     const code=e.infer_reference_style(c,effectLen,start,end,shotMs,d,5);
     const [motion,transitionIn,transitionOut,transitionMs,intensity]=new Uint32Array(e.memory.buffer,d,5);
     if(code!==1||motion>5||transitionIn>5||transitionOut>2||transitionMs>Math.min(1000,Math.floor(shotMs/2))||intensity>1000)throw Error('Blood rejected the visual signature.');
     const effectiveIn=transitionIn===3&&flashUsed?0:transitionIn;if(effectiveIn===3)flashUsed=true;
     if(!motion&&!effectiveIn&&!transitionOut){styles.push(undefined);continue}
     styles.push({motion:(['none','zoom-in','zoom-out','pan-left','pan-right','shake'] as const)[motion],
      transitionIn:(['cut','fade-black','fade-white','flash-white','wipe-left','wipe-right'] as const)[effectiveIn],
      transitionOut:(['cut','fade-black','fade-white'] as const)[transitionOut],transitionMs:effectiveIn||transitionOut?transitionMs:0,intensity:intensity/1000});
    }
   }finally{e.blood_free(d,styleSize);e.blood_free(c,effectSize)}
  }
  return {cuts:result,styles};
 }finally{if(safe){e.blood_free(b,outSize);e.blood_free(a,inputSize);}}
}
export async function loadBloodCore(signal?:AbortSignal):Promise<Uint8Array>{
 // This is the bundled same-origin WASM asset only; no frame or reference bytes are transmitted.
 const response=await fetch(BLOOD_WASM_PATH,{signal,cache:'no-cache',credentials:'omit',redirect:'error'});
 if(!response.ok)throw Error('Blood analysis core could not load. Please reload Megan.');
 const declared=Number(response.headers.get('content-length')||0);if(declared>MAX_WASM_BYTES)throw Error('Blood analysis core is unexpectedly large.');
 const reader=response.body?.getReader();if(!reader)throw Error('This browser could not load the Blood core.');
 const chunks:Uint8Array[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;
  if(total>MAX_WASM_BYTES)throw Error('Blood analysis core exceeds its byte limit.');chunks.push(value);
 }}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const data=new Uint8Array(total);let offset=0;for(const part of chunks){data.set(part,offset);offset+=part.byteLength}
 return data;
}
