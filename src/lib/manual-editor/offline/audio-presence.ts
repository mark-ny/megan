/** Conservative bounded container inspection. Never treat malformed/unknown
 * input as silent. Only exact parsed track metadata proves audio absence. */
type Presence='present'|'absent'|'unknown';
function ascii(b:Uint8Array,p:number,n:number){return String.fromCharCode(...b.subarray(p,p+n))}
export function inspectAudioPresence(bytes:Uint8Array,mime:string):Presence{
 if(bytes.length<16||bytes.length>100*1024*1024)return 'unknown';
 try{
  if(mime==='video/mp4'||mime==='video/quicktime'){
   const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let count=0;
   function boxes(start:number,end:number){
    const result:{type:string;start:number;end:number}[]=[];
    while(start<end){
     if(++count>20000||start+8>end)throw Error();let n=d.getUint32(start),h=8;const type=ascii(bytes,start+4,4);
     if(n===1){if(start+16>end)throw Error();const big=d.getBigUint64(start+8);if(big>BigInt(end-start))throw Error();n=Number(big);h=16}else if(n===0)n=end-start;
     if(n<h||start+n>end)throw Error();result.push({type,start:start+h,end:start+n});start+=n;
    }return result;
   }
   const moov=boxes(0,bytes.length).find(b=>b.type==='moov');if(!moov)return 'unknown';const tracks=boxes(moov.start,moov.end).filter(b=>b.type==='trak');if(!tracks.length)return 'unknown';let visual=false;
   for(const t of tracks){const mdia=boxes(t.start,t.end).find(b=>b.type==='mdia');if(!mdia)return 'unknown';const h=boxes(mdia.start,mdia.end).find(b=>b.type==='hdlr');if(!h||h.start+12>h.end)return 'unknown';const kind=ascii(bytes,h.start+8,4);if(kind==='soun')return 'present';if(kind==='vide')visual=true;else if(!['text','subt','sbtl','hint','meta','tmcd','clcp'].includes(kind))return 'unknown';}
   return visual?'absent':'unknown';
  }
  if(mime==='video/webm'){
   let count=0;
   function vint(p:number,end:number,isId:boolean){if(p>=end||bytes[p]===0)throw Error();let n=1,m=128;while(!(bytes[p]&m)){m>>=1;n++}if(n>(isId?4:8)||p+n>end)throw Error();let v=isId?bytes[p]:bytes[p]&~m,unknown=!isId&&v===m-1;for(let i=1;i<n;i++){v=v*256+bytes[p+i];unknown&&=bytes[p+i]===255}if(!unknown&&!Number.isSafeInteger(v))throw Error();return {n,v,unknown}}
   function scan(start:number,end:number,visit:(id:number,start:number,end:number)=>boolean|void,permitUnknown=false){
    while(start<end){if(++count>20000)throw Error();const id=vint(start,end,true),sz=vint(start+id.n,end,false),p=start+id.n+sz.n;if(sz.unknown&&(!permitUnknown||id.v!==0x18538067&&id.v!==0x1f43b675))throw Error();const e=sz.unknown?end:p+sz.v;if(e>end||e<p)throw Error();if(visit(id.v,p,e))return;start=e;}
   }
   let tracksFound=false,visual=false,audio=false,malformed=false;
   scan(0,bytes.length,(id,start,end)=>{if(id!==0x18538067)return;
    scan(start,end,(id,s,e)=>{if(id!==0x1654ae6b)return;if(tracksFound)throw Error();tracksFound=true;let trackCount=0;
     scan(s,e,(id,a,b)=>{if(id!==0xae)return;trackCount++;let kind=0;
      scan(a,b,(id,x,y)=>{if(id===0x83){if(kind||y-x<1||y-x>2)throw Error();for(let i=x;i<y;i++)kind=kind*256+bytes[i];}});
      if(kind===2)audio=true;else if(kind===1)visual=true;else if(kind!==17)malformed=true;
     });if(!trackCount)malformed=true;return true;
    },true);return true;
   },true);return audio?'present':tracksFound&&visual&&!malformed?'absent':'unknown';
  }
 }catch{return 'unknown'}return 'unknown';
}
