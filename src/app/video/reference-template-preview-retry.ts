/** Retry only the native export renderer's known transient playback/timing
 * verification errors. Do not retry unsupported browsers, invalid media,
 * permission failures, aborts, budget failures or arbitrary unknown errors. */
export function isTransientTemplatePreviewError(error:unknown):boolean{
 if(!(error instanceof Error)||error.name==='AbortError')return false;
 const m=error.message;
 return m==='Local playback could not stay synchronized with the selected trim. Close other tabs and try again.'
 || m==='Local playback stalled. Keep the editor visible and try again.'
 || /^Local playback fell behind the edit timeline \(-?\d+ ms\)\. Close other tabs and try again\.$/.test(m)
 || m==='Recorded video did not produce valid decoded playback frames.'
 || m==='Recorded video did not complete valid decoded playback.'
 || /^Recorded duration \(\d+ ms\) drifted beyond the selected edit \(\d+ ms\)\. Try 360p or a shorter timeline\.$/.test(m);
}
function pause(signal:AbortSignal):Promise<void>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason??new DOMException('Preview cancelled.','AbortError'));return}
  const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);reject(signal.reason??new DOMException('Preview cancelled.','AbortError'))};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve()},160);
  signal.addEventListener('abort',stop,{once:true});
 });
}
/** Exactly one retry, after the failed native renderer has released its
 * resources. The provided closure must retain the exact same prepared sources
 * and graph; only a successfully verified render can be returned. */
export async function renderTemplatePreviewOnceMore<T>(render:()=>Promise<T>,options:{signal:AbortSignal;isCurrent:()=>boolean;onRetry:()=>void;wait?:()=>Promise<void>}):Promise<T>{
 const {signal,isCurrent,onRetry}=options;
 const check=()=>{if(signal.aborted)throw signal.reason??new DOMException('Preview cancelled.','AbortError');if(!isCurrent())throw Error('Preview cancelled or recipe changed.')};
 check();
 try{const result=await render();check();return result}
 catch(error){
  if(signal.aborted||!isCurrent()||!isTransientTemplatePreviewError(error))throw error;
  onRetry();await (options.wait?options.wait():pause(signal));check();
  const result=await render();check();return result;
 }
}
