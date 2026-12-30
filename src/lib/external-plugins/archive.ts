import {MAX_ARCHIVE,MAX_PACKAGE,parsePackageFiles,parsePackageJson} from './format';
const utf8=new TextDecoder('utf-8',{fatal:true});
/** Strict classic ZIP subset: bounded file count and decompressed text, no extraction or command execution. */
export async function readPluginArchive(bytes:Uint8Array){
 if(bytes.byteLength>MAX_ARCHIVE)throw Error('ZIP packages must be 2 MB or smaller.');
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(d.getUint32(i,true)===0x06054b50&&i+22+d.getUint16(i+20,true)===bytes.length){end=i;break}
 if(end<0||d.getUint16(end+4,true)||d.getUint16(end+6,true)||d.getUint16(end+8,true)!==d.getUint16(end+10,true))throw Error('Invalid or multi-disk ZIP archive.');
 const count=d.getUint16(end+10,true),size=d.getUint32(end+12,true),at=d.getUint32(end+16,true);if(count<1||count>200||at+size!==end)throw Error('Unsupported ZIP directory.');
 let cursor=at,total=0;const files=new Map<string,string>(),names=new Set<string>();
 for(let j=0;j<count;j++){
  if(cursor+46>end||d.getUint32(cursor,true)!==0x02014b50)throw Error('Invalid ZIP entry.');
  const flags=d.getUint16(cursor+8,true),method=d.getUint16(cursor+10,true),packed=d.getUint32(cursor+20,true),plain=d.getUint32(cursor+24,true),n=d.getUint16(cursor+28,true),extra=d.getUint16(cursor+30,true),comment=d.getUint16(cursor+32,true),offset=d.getUint32(cursor+42,true);
  if(cursor+46+n+extra+comment>end||!n||n>300||flags&1)throw Error('Unsupported encrypted or malformed ZIP entry.');
  const name=utf8.decode(bytes.subarray(cursor+46,cursor+46+n));cursor+=46+n+extra+comment;
  if(name.startsWith('/')||name.includes('\\')||name.includes('\0')||name.split('/').includes('..')||name.split('/').includes('.')||names.has(name))throw Error('Unsafe or duplicate ZIP entry path.');names.add(name);
  const wanted=/(^|\/)(?:plugin\.json|\.mcp\.json|mcp\.json|SKILL\.md)$/.test(name);
  // We never decompress unrelated scripts/assets. Record a marker for an honest warning.
  if(!wanted){if(/\/(?:hooks|commands|agents|scripts)\//.test('/'+name))files.set(name,'');continue;}
  if(plain>MAX_PACKAGE||total+plain>MAX_PACKAGE*2||offset+30>at||d.getUint32(offset,true)!==0x04034b50||d.getUint16(offset+8,true)!==method||![0,8].includes(method))throw Error('Plugin text exceeds limits or uses unsupported compression.');
  const localName=d.getUint16(offset+26,true),localExtra=d.getUint16(offset+28,true),start=offset+30+localName+localExtra;
  if(start+packed>at||start>at||utf8.decode(bytes.subarray(offset+30,offset+30+localName))!==name)throw Error('ZIP entry metadata mismatch.');
  let buf:Uint8Array;
  if(method===0){if(packed!==plain)throw Error('ZIP length mismatch.');buf=bytes.slice(start,start+packed)}
  else{
   const stream=new Blob([bytes.slice(start,start+packed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));const reader=stream.getReader();const chunks:Uint8Array[]=[];let length=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>plain||length>MAX_PACKAGE){await reader.cancel();throw Error('ZIP decompression exceeded its declared limit.')}chunks.push(value)}}finally{reader.releaseLock()}
   if(length!==plain)throw Error('ZIP decompression size mismatch.');buf=new Uint8Array(length);let i=0;for(const c of chunks){buf.set(c,i);i+=c.length}
  }
  total+=plain;files.set(name,utf8.decode(buf));
 }
 if(cursor!==end)throw Error('ZIP directory length mismatch.');
 return parsePackageFiles(files);
}
export async function parsePluginFile(file:File){if(file.size>MAX_ARCHIVE)throw Error('Plugin package must be 2 MB or smaller.');if(/\.zip$/i.test(file.name))return readPluginArchive(new Uint8Array(await file.arrayBuffer()));if(/\.json$/i.test(file.name))return parsePackageJson(await file.text(),file.name);throw Error('Choose a plugin ZIP or MCP JSON configuration.')}
