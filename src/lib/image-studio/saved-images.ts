import {createCipheriv,createDecipheriv,createHmac,createHash,randomBytes} from 'node:crypto';
import {ChatError} from '../intelligence/protocol';
import {db,secret} from '../automation/db';
import {failure,identity,privateHeaders,response} from '../automation/http';
import {IMAGE_BYTES_MAX} from './types';
import {inspectRaster,imageExtension} from './image-file';
import {SAVED_IMAGE_MAX_COUNT,SAVED_IMAGE_MAX_TOTAL_BYTES,type SavedImage} from './saved-image-types';

const validId=(v:unknown):v is string=>typeof v==='string'&&/^img-[A-Za-z0-9_-]{1,70}$/.test(v);
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const key=(value:string,domain:string)=>{const raw=Buffer.from(value,'base64');if(raw.length!==32)throw new ChatError(503,'Private image storage unavailable.');return createHmac('sha256',raw).update('megan-generated-images-v1:'+domain).digest();};
const aad=(account:string,id:string,domain:string)=>Buffer.from(JSON.stringify(['megan-generated-images-v1',account,id,domain]));
function seal(bytes:Uint8Array,account:string,id:string,domain:string,value:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(value,domain),iv);
 cipher.setAAD(aad(account,id,domain));const body=Buffer.concat([cipher.update(bytes),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),body.toString('base64url')].join('.');
}
function open(value:string,account:string,id:string,domain:string,encoded:string){
 const [v,iv,tag,body,...rest]=value.split('.');
 if(v!=='v1'||!iv||!tag||!body||rest.length)throw Error('Image storage invalid.');
 const nonce=Buffer.from(iv,'base64url'),auth=Buffer.from(tag,'base64url');
 if(nonce.length!==12||auth.length!==16)throw Error('Image storage invalid.');
 const dec=createDecipheriv('aes-256-gcm',key(encoded,domain),nonce);
 dec.setAAD(aad(account,id,domain));dec.setAuthTag(auth);
 return Buffer.concat([dec.update(Buffer.from(body,'base64url')),dec.final()]);
}
export function sealImage(account:string,record:SavedImage,bytes:Uint8Array,encoded:string){
 return {meta:seal(Buffer.from(JSON.stringify(record)),account,record.id,'metadata',encoded),data:seal(bytes,account,record.id,'bytes',encoded)};
}
export function openImageMetadata(account:string,id:string,meta:string,encoded:string):SavedImage{
 const record=JSON.parse(open(meta,account,id,'metadata',encoded).toString('utf8')) as SavedImage;
 if(record.id!==id)throw Error('Image record invalid.');
 return record;
}
export function openImageBytes(account:string,record:SavedImage,data:string,encoded:string):Uint8Array{
 const bytes=Uint8Array.from(open(data,account,record.id,'bytes',encoded));
 if(bytes.length!==record.bytes||hash(bytes)!==record.digest)throw Error('Image integrity check failed.');
 const raster=inspectRaster(bytes,record.mime);
 if(raster.width!==record.width||raster.height!==record.height)throw Error('Image integrity check failed.');
 return bytes;
}
export type SavedImageStore={
 list:(account:string)=>Promise<SavedImage[]>;
 save:(account:string,record:SavedImage,bytes:Uint8Array)=>Promise<SavedImage>;
 read:(account:string,id:string)=>Promise<{record:SavedImage;bytes:Uint8Array}|null>;
 remove:(account:string,id:string)=>Promise<boolean>;
};
const existing=(row:Record<string,unknown>,account:string)=>openImageMetadata(account,String(row.id),String(row.metadata_ciphertext),secret());
export const generatedImageStore:SavedImageStore={
 async list(account){
  const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT id,metadata_ciphertext FROM megan_private.generated_images WHERE account_id=${account}::uuid ORDER BY created_at DESC,id LIMIT ${SAVED_IMAGE_MAX_COUNT}`]);
  return rows.map(row=>existing(row,account));
 },
 async save(account,record,bytes){
  const sql=db(),cipher=sealImage(account,record,bytes,secret());
  // Serialize all image writes for the verified account before counting quota.
  const [,,created,current]=await sql.transaction([
   sql`SELECT set_config('megan.account_id',${account},true)`,
   sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},97261))`,
   sql`INSERT INTO megan_private.generated_images(account_id,id,metadata_ciphertext,image_ciphertext,size_bytes)
     SELECT ${account}::uuid,${record.id},${cipher.meta},${cipher.data},${record.bytes}
     WHERE (SELECT count(*) FROM megan_private.generated_images WHERE account_id=${account}::uuid)<${SAVED_IMAGE_MAX_COUNT}
     AND (SELECT coalesce(sum(size_bytes),0) FROM megan_private.generated_images WHERE account_id=${account}::uuid)+${record.bytes}<=${SAVED_IMAGE_MAX_TOTAL_BYTES}
     ON CONFLICT(account_id,id) DO NOTHING RETURNING id,metadata_ciphertext`,
   sql`SELECT id,metadata_ciphertext FROM megan_private.generated_images WHERE account_id=${account}::uuid AND id=${record.id}`
  ]);
  const row=created[0]||current[0];
  if(!row)throw new ChatError(507,'Image library is full (20 images or 24 MB). Delete older images or download this image.');
  const result=existing(row,account);
  if(result.digest!==record.digest||result.model!==record.model||result.description!==record.description||result.mime!==record.mime||result.bytes!==record.bytes)throw new ChatError(409,'Image ID already belongs to a different saved image.');
  return result; // same immutable ID and bytes are safe to retry at a quota boundary
 },
 async read(account,id){
  const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT id,metadata_ciphertext,image_ciphertext FROM megan_private.generated_images WHERE account_id=${account}::uuid AND id=${id} LIMIT 1`]);
  const row=rows[0];if(!row)return null;
  const record=existing(row,account);return {record,bytes:openImageBytes(account,record,String(row.image_ciphertext),secret())};
 },
 async remove(account,id){
  const sql=db();const [,,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},97261))`,sql`DELETE FROM megan_private.generated_images WHERE account_id=${account}::uuid AND id=${id} RETURNING id`]);
  return rows.length===1;
 }
};
function metadata(req:Request,name:string,max:number){
 try{
  const raw=req.headers.get(name)||'';if(raw.length>max*12)throw Error();
  const val=decodeURIComponent(raw);
  if(!val.trim()||val.length>max||/[\x00-\x1f\x7f]/.test(val))throw Error();
  return val.trim();
 }catch{throw new ChatError(400,'Invalid image metadata.');}
}
async function boundedBytes(req:Request){
 const length=req.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>IMAGE_BYTES_MAX))throw new ChatError(413,'Images must be within 4 MB.');
 if(!req.body)throw new ChatError(400,'Missing image bytes.');
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>IMAGE_BYTES_MAX){await reader.cancel();throw new ChatError(413,'Images must be within 4 MB.');}chunks.push(value);}}finally{reader.releaseLock();}
 if(!total)throw new ChatError(400,'Missing image bytes.');
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return bytes;
}
type Deps={store:SavedImageStore;currentAccount:()=>Promise<{id:string}|null>};
export function createImageLibraryHandlers(deps:Deps){
 return {
  async get(req:Request){try{
   const account=await identity(req,deps.currentAccount),id=new URL(req.url).searchParams.get('id');
   if(id===null)return response({images:await deps.store.list(account),limits:{count:SAVED_IMAGE_MAX_COUNT,totalBytes:SAVED_IMAGE_MAX_TOTAL_BYTES,imageBytes:IMAGE_BYTES_MAX}});
   if(!validId(id))throw new ChatError(400,'Invalid image ID.');
   const image=await deps.store.read(account,id);if(!image)throw new ChatError(404,'Saved image not found.');
   const bytes=new Uint8Array(image.bytes.byteLength);bytes.set(image.bytes);
   return new Response(bytes,{headers:{...privateHeaders,'Content-Type':image.record.mime,'Content-Length':String(bytes.byteLength),'Content-Disposition':'inline; filename="megan-'+id+'.'+imageExtension(image.record.mime)+'"','Content-Security-Policy':"default-src 'none'; sandbox"}});
  }catch(e){return failure(e)}},
  async save(req:Request){try{
   const account=await identity(req,deps.currentAccount,true),id=new URL(req.url).searchParams.get('id');
   if(!validId(id))throw new ChatError(400,'Invalid image ID.');
   const model=metadata(req,'X-Megan-Image-Model',184),description=metadata(req,'X-Megan-Image-Description',400);
   const mime=req.headers.get('content-type');
   if(!['image/png','image/jpeg','image/webp'].includes(mime||''))throw new ChatError(415,'Expected PNG, JPEG or WebP bytes.');
   const bytes=await boundedBytes(req),raster=inspectRaster(bytes,mime);
   const record:SavedImage={id,model,description,...raster,bytes:bytes.length,digest:hash(bytes),createdAt:new Date().toISOString()};
   return response({image:await deps.store.save(account,record,bytes)},201);
  }catch(e){return failure(e)}},
  async remove(req:Request){try{
   const account=await identity(req,deps.currentAccount,true),id=new URL(req.url).searchParams.get('id');
   if(!validId(id))throw new ChatError(400,'Invalid image ID.');
   const deleted=await deps.store.remove(account,id);if(!deleted)throw new ChatError(404,'Saved image not found.');
   return response({deleted:true});
  }catch(e){return failure(e)}}
 }
}
