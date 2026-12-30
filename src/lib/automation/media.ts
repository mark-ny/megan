import {createHash} from 'node:crypto';
import {ChatError} from '../intelligence/protocol';
import {unseal,type JobReceipt} from '../video/security';
import {db,secret} from './db';
import {openPrivate,sealPrivate} from './crypto';
import {identity,json,response,failure} from './http';

export const MAX_RECEIPTS=50;
type VideoReceipt={kind:'video';id:string;job:string;model:string;estimatedCostUsd:number;expiresAt:number;createdAt:string};
type ImageReceipt={kind:'image';id:string;model:string;description:string;createdAt:string};
export type MediaReceipt=VideoReceipt|ImageReceipt;
export type MediaStore={list:(account:string)=>Promise<MediaReceipt[]>;save:(account:string,value:MediaReceipt)=>Promise<MediaReceipt>;remove:(account:string,id:string)=>Promise<boolean>};
export function validateVideoReceipt(token:unknown,account:string,key:string,encoded:string,now=Date.now()):VideoReceipt{
 const result=unseal<JobReceipt>(token,'job',{namespace:'account:'+account,key},encoded,now);
 if(typeof token!=='string'||typeof result.model!=='string'||result.model.length>180||!Number.isSafeInteger(result.cost)||result.cost<0||!Number.isSafeInteger(result.expires))throw new ChatError(400,'Invalid media receipt.');
 return {kind:'video',id:createHash('sha256').update(token).digest('hex'),job:token,model:result.model,estimatedCostUsd:result.cost/1e6,expiresAt:result.expires,createdAt:new Date(now).toISOString()};
}
function metadata(value:unknown,max:number){
 if(typeof value!=='string'||!value.trim()||value.length>max||/[\r\n\x00-\x1f]/.test(value))throw new ChatError(400,'Invalid image receipt metadata.');
 return value.trim();
}
export function imageReceipt(id:unknown,model:unknown,description:unknown,now=Date.now()):ImageReceipt{
 if(typeof id!=='string'||!/^img-[A-Za-z0-9_-]{1,70}$/.test(id))throw new ChatError(400,'Invalid image receipt ID.');
 return {kind:'image',id,model:metadata(model,180),description:metadata(description,400),createdAt:new Date(now).toISOString()};
}
export const mediaStore:MediaStore={
 async list(account){
  const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT id,ciphertext FROM megan_private.media_library WHERE account_id=${account}::uuid ORDER BY created_at DESC LIMIT ${MAX_RECEIPTS}`]);
  return rows.map(row=>openPrivate<MediaReceipt>(String(row.ciphertext),'media-library-v1',account,String(row.id),1,secret()));
 },
 async save(account,value){
  const sql=db(),ciphertext=sealPrivate(value,'media-library-v1',account,value.id,1,secret());
  const [,,rows,current]=await sql.transaction([
   sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},9872))`,
   sql`INSERT INTO megan_private.media_library(account_id,id,ciphertext) SELECT ${account}::uuid,${value.id},${ciphertext} WHERE (SELECT count(*) FROM megan_private.media_library WHERE account_id=${account}::uuid)<${MAX_RECEIPTS} ON CONFLICT(account_id,id) DO NOTHING RETURNING id,ciphertext`,
   sql`SELECT id,ciphertext FROM megan_private.media_library WHERE account_id=${account}::uuid AND id=${value.id}`
  ]);
  const row=rows[0]||current[0];
  if(!row)throw new ChatError(507,'Media receipt limit reached. Delete old receipts.');
  const returned=openPrivate<MediaReceipt>(String(row.ciphertext),'media-library-v1',account,String(row.id),1,secret());
  if(returned.kind!==value.kind||(value.kind==='image'&&returned.kind==='image'&&(returned.model!==value.model||returned.description!==value.description)))throw new ChatError(409,'Receipt ID already exists.');
  return returned;
 },
 async remove(account,id){
  const sql=db();const [,,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},9872))`,sql`DELETE FROM megan_private.media_library WHERE account_id=${account}::uuid AND id=${id} RETURNING id`]);return rows.length===1;
 }
};
type Deps={store:MediaStore;currentAccount:()=>Promise<{id:string}|null>;getKey:(account:string)=>Promise<string|undefined>;getSecret:()=>string};
export function createMediaHandlers(deps:Deps){
 return {
  async list(req:Request){try{return response({receipts:await deps.store.list(await identity(req,deps.currentAccount))})}catch(e){return failure(e)}},
  async action(req:Request){try{
   const account=await identity(req,deps.currentAccount,true),body=await json(req,6000);
   if(body.action==='save-video'){
    if(Object.keys(body).some(k=>!['action','job'].includes(k)))throw new ChatError(400,'Unexpected receipt fields.');
    const key=await deps.getKey(account);if(!key)throw new ChatError(401,'Save your OpenRouter key in Connections before saving video receipts.');
    let value:VideoReceipt;
    try{value=validateVideoReceipt(body.job,account,key,deps.getSecret())}catch{throw new ChatError(404,'Receipt invalid, expired, or not connected to your saved account key.')}
    return response({receipt:await deps.store.save(account,value)},201);
   }
   if(body.action==='save-image'){
    if(Object.keys(body).some(k=>!['action','id','model','description'].includes(k)))throw new ChatError(400,'Unexpected receipt fields.');
    return response({receipt:await deps.store.save(account,imageReceipt(body.id,body.model,body.description))},201);
   }
   if(body.action==='delete'){
    if(typeof body.id!=='string'||!/^(?:[a-f0-9]{64}|img-[A-Za-z0-9_-]{1,70})$/.test(body.id))throw new ChatError(400,'Invalid receipt ID.');
    return response({deleted:await deps.store.remove(account,body.id)});
   }
   throw new ChatError(400,'Unknown receipt action.');
  }catch(e){return failure(e)}}
 };
}
