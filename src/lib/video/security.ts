import {createCipheriv,createDecipheriv,createHmac,createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {VideoError,type VideoInput} from './catalog';
export type Owner={namespace:string;key:string};
type Base={v:1;owner:string;expires:number};
export type QuoteReceipt=Base&{kind:'quote';nonce:string;digest:string;cost:number};
export type JobReceipt=Base&{kind:'job';id:string;pollingUrl:string;model:string;cost:number};
const secret=(encoded:string)=>{const raw=Buffer.from(encoded,'base64');if(raw.length!==32)throw new VideoError(503,'Video Studio is not configured.');return raw;}
const domainKey=(encoded:string,domain:string)=>createHmac('sha256',secret(encoded)).update('megan-video-v1:'+domain).digest();
export const digestInput=(input:VideoInput)=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
export function ownerBinding(owner:Owner,encoded:string) {
  return createHmac('sha256',domainKey(encoded,'owner')).update(JSON.stringify([owner.namespace,owner.key])).digest('base64url');
}
export function seal(receipt:QuoteReceipt|JobReceipt,encoded:string) {
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',domainKey(encoded,'receipt'),iv);
  cipher.setAAD(Buffer.from('MEGAN_VIDEO_RECEIPT_V1'));
  const payload=Buffer.concat([cipher.update(JSON.stringify(receipt)),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),payload.toString('base64url')].join('.');
}
export function unseal<T extends QuoteReceipt|JobReceipt>(token:unknown,kind:T['kind'],owner:Owner,encoded:string,now=Date.now()):T {
  try {
    if(typeof token!=='string'||token.length>4096||!/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error();
    const [,iv,tag,payload]=token.split('.');
    const decipher=createDecipheriv('aes-256-gcm',domainKey(encoded,'receipt'),Buffer.from(iv,'base64url'));
    decipher.setAAD(Buffer.from('MEGAN_VIDEO_RECEIPT_V1'));decipher.setAuthTag(Buffer.from(tag,'base64url'));
    const data=JSON.parse(Buffer.concat([decipher.update(Buffer.from(payload,'base64url')),decipher.final()]).toString());
    const bound=Buffer.from(ownerBinding(owner,encoded)),claim=Buffer.from(data.owner??'');
    if(data.v!==1||data.kind!==kind||!Number.isSafeInteger(data.expires)||data.expires<=now||claim.length!==bound.length||!timingSafeEqual(claim,bound))throw Error();
    return data as T;
  }catch{throw new VideoError(404,'This receipt is invalid, expired, or not connected to this account and key.');}
}
export const nonce=()=>randomBytes(24).toString('base64url');
