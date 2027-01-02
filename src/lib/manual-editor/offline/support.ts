export function offlineTimingSupport():{supported:true}|{supported:false;reason:string}{
 if(typeof window==='undefined'||!window.isSecureContext||typeof VideoEncoder==='undefined'||typeof VideoDecoder==='undefined'||typeof AudioEncoder==='undefined'||typeof AudioData==='undefined'||typeof VideoFrame==='undefined'||typeof OfflineAudioContext==='undefined'||typeof HTMLVideoElement==='undefined'||typeof HTMLVideoElement.prototype.requestVideoFrameCallback!=='function')return {supported:false,reason:'Deterministic timing export requires secure native WebCodecs and local offline audio support. Use a compatible browser.'};
 return {supported:true};
}
