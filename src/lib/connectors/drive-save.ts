import {randomBytes} from 'node:crypto';
import {ConnectorError,privateHeaders,googleConfigured} from './protocol';
import {json} from './fetch';
import {sameOrigin} from '../accounts/origin';
import {tokenValue,accessToken,type GoogleToken} from './oauth';
import {validDriveId} from './drive-folder';
import type {CredentialVersion} from './store';

export const MAX_DRIVE_TEXT_BYTES=512*1024;
export const MAX_DRIVE_IMAGE_BYTES=3*1024*1024;
const suffixes={
 'text/plain':['txt'],'text/markdown':['md','markdown'],'text/html':['html','htm'],
 'application/json':['json'],'image/png':['png'],'image/jpeg':['jpg','jpeg'],'image/webp':['webp'],
} as const;
export type DriveSaveMime=keyof typeof suffixes;
export function supportedDriveMime(v:unknown):v is DriveSaveMime{return typeof v==='string'&&Object.hasOwn(suffixes,v)}
const imageMime=(m:DriveSaveMime)=>m.startsWith('image/');
export function validateDriveName(encoded:string|null,mime:DriveSaveMime){
 if(!encoded||encoded.length>512)throw new ConnectorError(400,'Choose a valid filename.');
 let name:string;try{name=decodeURIComponent(encoded)}catch{throw new ConnectorError(400,'Choose a valid filename.')}
 if(name.length>120||!name||name!==name.trim()||! /^[\p{L}\p{N}][\p{L}\p{N} ._()-]*$/u.test(name)||name.includes('..'))throw new ConnectorError(400,'Choose a simple filename with the correct extension.');
 const ext=name.split('.').pop()?.toLowerCase();
 if(!name.includes('.')||!ext||!(suffixes[mime] as readonly string[]).includes(ext))throw new ConnectorError(400,'The filename extension must match its file type.');
 return name;
}
function sniffImage(b:Uint8Array,mime:DriveSaveMime){
 const ascii=(a:number,z:number)=>String.fromCharCode(...b.subarray(a,z));
 if(mime==='image/png')return b.length>=33&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)&&ascii(12,16)==='IHDR';
 if(mime==='image/jpeg')return b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217;
 if(mime==='image/webp')return b.length>=20&&ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(ascii(12,16));
 return false;
}
export async function readDriveBytes(req:Request,mime:DriveSaveMime){
 const limit=imageMime(mime)?MAX_DRIVE_IMAGE_BYTES:MAX_DRIVE_TEXT_BYTES,declared=req.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw new ConnectorError(413,'File exceeds the Drive export size limit.');
 if(!req.body)throw new ConnectorError(400,'File is empty.');
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>limit)throw new ConnectorError(413,'File exceeds the Drive export size limit.');chunks.push(value)}
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 if(!bytes)throw new ConnectorError(400,'File is empty.');
 const all=Buffer.concat(chunks,bytes);
 if(imageMime(mime)){
  if(!sniffImage(all,mime))throw new ConnectorError(400,'Image bytes do not match the selected image format.');
 }else{
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(all)}catch{throw new ConnectorError(400,'Text files must be valid UTF-8.')}
  if(!text.trim()||text.includes('\0'))throw new ConnectorError(400,'Choose nonempty text without binary data.');
  if(mime==='application/json')try{JSON.parse(text)}catch{throw new ConnectorError(400,'The JSON file is invalid.')}
 }
 return all;
}
/** New file inside the server-verified Megan folder. The parent is not supplied by the browser. */
export async function createDriveFile(token:string,name:string,mime:DriveSaveMime,bytes:Uint8Array,parent:string,transport:typeof fetch=fetch){
 if(!validDriveId(parent))throw new ConnectorError(409,'The Megan Drive destination could not be verified.',true);
 const boundary='megan_'+randomBytes(24).toString('hex');
 // Random boundary plus explicit collision check, no metadata injected into headers.
 if(Buffer.from(bytes).includes(boundary))throw new ConnectorError(400,'Please retry the file export.',true);
 const meta=JSON.stringify({name,mimeType:mime,parents:[parent]});
 const body=new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,new Uint8Array(bytes),`\r\n--${boundary}--\r\n`]);
 const url='https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id%2Cname%2CmimeType%2Cparents&ignoreDefaultVisibility=true';
 const result=await json(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'multipart/related; boundary='+boundary,Accept:'application/json'},body},transport);
 if(!result||typeof result.id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(result.id)||result.name!==name||result.mimeType!==mime||!Array.isArray(result.parents)||result.parents.length!==1||result.parents[0]!==parent)throw new ConnectorError(502,'Drive save could not be confirmed. Check Drive before trying again.');
 return {name,id:result.id,url:'https://drive.google.com/open?id='+result.id,mimeType:mime};
}
type Deps={currentAccount:()=>Promise<{id:string}|null>;readCredential:(accountId:string)=>Promise<CredentialVersion|null>;getAccess:(token:GoogleToken)=>Promise<string>;resolveFolder:(accountId:string,token:string,snapshot:CredentialVersion)=>Promise<string>;createFile:typeof createDriveFile};
export function driveSaveHandler(deps:Deps){
 return async function POST(req:Request){
  const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:privateHeaders});
  if(!sameOrigin(req,true))return reply({error:'Invalid origin.',outcome:'rejected'},403);
  let uploadStarted=false,folderReady=false;
  try{
   const account=await deps.currentAccount();
   if(!account||req.headers.get('x-megan-account')!==account.id)throw new ConnectorError(401,'Your sign-in changed. Sign in and reopen the export.');
   if(req.headers.get('x-megan-drive-save')!=='approved')throw new ConnectorError(403,'Choose Save to Drive and review the specific file first.');
   if(!googleConfigured())throw new ConnectorError(503,'Google Drive Save is not configured.');
   const mime=req.headers.get('content-type');
   if(!supportedDriveMime(mime))throw new ConnectorError(415,'Unsupported Drive file type.');
   const name=validateDriveName(req.headers.get('x-megan-filename'),mime);
   const credential=await deps.readCredential(account.id);
   if(!credential||!tokenValue(credential.value))throw new ConnectorError(409,'Connect Google Drive Save first.');
   const bytes=await readDriveBytes(req,mime);
   const token=await deps.getAccess(credential.value);
   const parent=await deps.resolveFolder(account.id,token,credential);
   folderReady=true;uploadStarted=true;
   return reply({saved:await deps.createFile(token,name,mime,bytes,parent)});
  }catch(error){
   const rejected=!uploadStarted||(error instanceof ConnectorError&&error.rejectedByProvider);
   return error instanceof ConnectorError?reply({error:error.message,outcome:rejected?'rejected':'unknown',folderReady},error.status):reply({error:rejected?'Drive connection could not be checked. Try again.':'Save could not be confirmed.',outcome:rejected?'rejected':'unknown',folderReady},503);
  }
 }
}
export const driveSaveAccess=(token:GoogleToken)=>accessToken(token,'google-drive-save');

/** Check this exact Drive Save grant, without listing file names or uploading anything. */
export async function testDriveSaveAccess(token:string,transport:typeof fetch=fetch){
 const url='https://www.googleapis.com/drive/v3/files?pageSize=1&fields=kind';
 const result=await json(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'}},transport);
 if(result?.kind!=='drive#fileList')throw new ConnectorError(502,'Google Drive connection could not be verified.');
 return {tested:true as const};
}
