export function check(signal?:AbortSignal){if(signal?.aborted)throw signal.reason??new DOMException('Local work cancelled.','AbortError')}
export function bounded<T>(promise:Promise<T>,signal:AbortSignal,label:string,ms=15000):Promise<T>{
 return new Promise((resolve,reject)=>{
  let done=false;const finish=(error?:unknown,value?:T)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);error?reject(error):resolve(value!)};
  const cancel=()=>finish(signal.reason??new DOMException('Cancelled.','AbortError')),timer=setTimeout(()=>finish(Error(label+' timed out.')),ms);
  signal.addEventListener('abort',cancel,{once:true});promise.then(v=>finish(undefined,v),finish);if(signal.aborted)cancel();
 });
}
export function waitMedia(video:HTMLVideoElement,event:string,signal:AbortSignal,trigger?:()=>void){
 return new Promise<void>((resolve,reject)=>{
  let done=false;const finish=(e?:unknown)=>{if(done)return;done=true;clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener('error',bad);signal.removeEventListener('abort',cancel);e?reject(e):resolve()};
  const ok=()=>finish(),bad=()=>finish(Error('Native source failed to decode.')),cancel=()=>finish(signal.reason??new DOMException('Cancelled.','AbortError')),timer=setTimeout(()=>finish(Error('Native media '+event+' timed out.')),8000);
  video.addEventListener(event,ok,{once:true});video.addEventListener('error',bad,{once:true});signal.addEventListener('abort',cancel,{once:true});if(signal.aborted){cancel();return}try{trigger?.()}catch(e){finish(e)}
 });
}
export async function warmVideo(video:HTMLVideoElement,signal:AbortSignal){
 let callback=0;
 try{const first=new Promise<void>(resolve=>{callback=video.requestVideoFrameCallback(()=>resolve())});await Promise.all([bounded(video.play(),signal,'Muted native warm-up'),bounded(first,signal,'Native frame presentation',5000)])}
 finally{if(callback)video.cancelVideoFrameCallback(callback);video.pause()}
}
export async function seekFrame(video:HTMLVideoElement,ms:number,signal:AbortSignal){
 check(signal);const at=ms/1000;
 if(Math.abs(video.currentTime-at)>.0001||video.seeking)await waitMedia(video,'seeked',signal,()=>{video.currentTime=at});
 if(video.readyState<2)await waitMedia(video,'loadeddata',signal);
 check(signal);if(video.seeking||video.readyState<2||Math.abs(video.currentTime-at)>.08)throw Error('Native decoder did not reach the scheduled source frame.');
}
export function attachedVideo(){const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';v.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none;z-index:-1';document.body.append(v);return v}
