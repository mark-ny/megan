import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto';
type Domain='agent-run-v1'|'media-library-v1'|'agent-workflow-v1';
function key(domain:Domain,secret:string){const raw=Buffer.from(secret,'base64');if(raw.length!==32)throw Error('Private storage unavailable.');return createHmac('sha256',raw).update('megan-'+domain).digest();}
const aad=(domain:Domain,account:string,id:string,revision:number)=>Buffer.from(JSON.stringify(['megan',domain,account,id,revision]));
export function sealPrivate(value:unknown,domain:Domain,account:string,id:string,revision:number,secret:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(domain,secret),iv);
 cipher.setAAD(aad(domain,account,id,revision));
 const payload=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),payload.toString('base64url')].join('.');
}
export function openPrivate<T>(value:string,domain:Domain,account:string,id:string,revision:number,secret:string):T{
 const [v,iv,tag,data,...extra]=String(value).split('.');
 if(v!=='v1'||!iv||!tag||!data||extra.length)throw Error('Private storage unavailable.');
 const nonce=Buffer.from(iv,'base64url'),authTag=Buffer.from(tag,'base64url');
 if(nonce.length!==12||authTag.length!==16)throw Error('Private storage unavailable.');
 const decipher=createDecipheriv('aes-256-gcm',key(domain,secret),nonce);
 decipher.setAAD(aad(domain,account,id,revision));decipher.setAuthTag(authTag);
 return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]).toString('utf8')) as T;
}
