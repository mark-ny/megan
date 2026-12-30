import {resolve4} from 'node:dns/promises';
import {request} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {remoteUrl} from './format';
export type Transport=(endpoint:string,body:Record<string,unknown>,headers:Record<string,string>,signal:AbortSignal)=>Promise<{status:number;headers:Record<string,string>;rpc?:Record<string,unknown>}>;
export function isPublicIPv4(ip:string){
 if(!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip))return false;
 const [a,b,c,d]=ip.split('.').map(Number);
 if([a,b,c,d].some(n=>n>255)||a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113)return false;
 return true;
}
export async function approvedAddress(url:string,resolve:(host:string)=>Promise<string[]>=resolve4,signal?:AbortSignal){
 const u=new URL(remoteUrl(url));
 if(process.env.MEGAN_PUBLIC_ORIGIN&&u.hostname===new URL(process.env.MEGAN_PUBLIC_ORIGIN).hostname)throw Error('Megan itself cannot be used as an external endpoint.');
 let timer:ReturnType<typeof setTimeout>|undefined;let cancel:()=>void=()=>{};
 try{const addresses=await Promise.race([resolve(u.hostname),new Promise<string[]>((_,reject)=>{timer=setTimeout(()=>reject(Error('MCP DNS resolution timed out.')),3500);cancel=()=>reject(Error('MCP request cancelled.'));signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel()})]);
 if(!addresses.length||addresses.length>32||addresses.some(a=>!isPublicIPv4(a)))throw Error('Endpoint must resolve exclusively to public IPv4 addresses.');
 return {u,address:addresses[0]};
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
}
const RESPONSE_LIMIT=128*1024;
function jsonRpc(text:string,id:unknown){let r:unknown;try{r=JSON.parse(text)}catch{return undefined}return r&&typeof r==='object'&&!Array.isArray(r)&&(r as any).jsonrpc==='2.0'&&(r as any).id===id?r as Record<string,unknown>:undefined}
/** Resolve and pin the socket to a public IP for every request, while TLS checks the original hostname. No redirects or proxy. */
export const postRemote:Transport=async(endpoint,body,headers,signal)=>{
 const {u,address}=await approvedAddress(endpoint,resolve4,signal);
 return new Promise((resolve,reject)=>{
  const wire=JSON.stringify(body);if(Buffer.byteLength(wire)>32_000){reject(Error('MCP arguments exceed the request limit.'));return}
  let finished=false;const done=(f:()=>void)=>{if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',abort);f()};
  const req=request({hostname:address,port:443,path:u.pathname,method:'POST',servername:u.hostname,checkServerIdentity:(_,cert)=>checkServerIdentity(u.hostname,cert),rejectUnauthorized:true,agent:false,maxHeaderSize:16*1024,headers:{Host:u.host,'Content-Type':'application/json',Accept:'application/json, text/event-stream','Accept-Encoding':'identity','Content-Length':Buffer.byteLength(wire),...headers}},res=>{
   const status=res.statusCode??502;
   const responseHeaders:Record<string,string>={};for(const name of ['content-type','mcp-session-id']){const value=res.headers[name];if(typeof value==='string')responseHeaders[name]=value}
   const result=(rpc?:Record<string,unknown>)=>done(()=>{resolve({status,headers:responseHeaders,rpc});res.destroy();req.destroy()});
   if(status>=300&&status<400){done(()=>reject(Error('MCP redirects are not followed. Enter the exact endpoint.')));res.destroy();req.destroy();return}
   if(status===401||status===403||status===429||status>=500||status===202||status===204){result();return}
   if(res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){done(()=>reject(Error('Compressed MCP responses are not supported.')));res.destroy();return}
   const sse=responseHeaders['content-type']?.includes('text/event-stream');let size=0,buffer='';const decoder=new TextDecoder();
   res.on('data',(chunk:Buffer)=>{if(finished)return;size+=chunk.byteLength;if(size>RESPONSE_LIMIT){done(()=>reject(Error('MCP response exceeded the 128 KB limit.')));res.destroy();req.destroy();return}buffer+=decoder.decode(chunk,{stream:true});
    if(sse){let m:RegExpMatchArray|null;while((m=buffer.match(/\r?\n\r?\n/))){const event=buffer.slice(0,m.index),consumed=m.index!+m[0].length;buffer=buffer.slice(consumed);const data=event.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');const rpc=jsonRpc(data,body.id);if(rpc){result(rpc);return}}}
   });
   res.on('end',()=>{if(finished)return;buffer+=decoder.decode();result(sse?undefined:jsonRpc(buffer,body.id))});
   res.on('error',()=>done(()=>reject(Error('MCP response interrupted. Check the service before retrying.'))));
  });
  const abort=()=>{done(()=>reject(Error('MCP request cancelled or timed out. A remote action may already have run.')));req.destroy()};
  const timer=setTimeout(abort,11000);
  signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return}
  req.on('error',()=>done(()=>reject(Error('Could not connect to public MCP endpoint. Check HTTPS and its availability.'))));req.end(wire);
 })
};
