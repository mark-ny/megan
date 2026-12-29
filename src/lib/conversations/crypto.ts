import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto';
type Kind='summary'|'snapshot';
const key=(secret:string)=>{const raw=Buffer.from(secret,'base64');if(raw.length!==32)throw Error('Conversation storage unavailable');return createHmac('sha256',raw).update('megan-conversation-key-v1').digest()};
const aad=(account:string,id:string,revision:number,kind:Kind)=>Buffer.from(JSON.stringify(['megan-conversation-v1',account,id,revision,kind]));
export function sealConversation(text:string,account:string,id:string,revision:number,kind:Kind,secret:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(secret),iv);
 cipher.setAAD(aad(account,id,revision,kind));
 const bytes=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64'),cipher.getAuthTag().toString('base64'),bytes.toString('base64')].join('.');
}
export function openConversation(value:string,account:string,id:string,revision:number,kind:Kind,secret:string){
 const [version,iv,tag,data,...extra]=value.split('.');
 if(version!=='v1'||extra.length||!iv||!tag||!data)throw Error('Conversation storage unavailable');
 const nonce=Buffer.from(iv,'base64'),authTag=Buffer.from(tag,'base64');
 if(nonce.length!==12||authTag.length!==16)throw Error('Conversation storage unavailable');
 const decipher=createDecipheriv('aes-256-gcm',key(secret),nonce);
 decipher.setAAD(aad(account,id,revision,kind));decipher.setAuthTag(authTag);
 return Buffer.concat([decipher.update(Buffer.from(data,'base64')),decipher.final()]).toString('utf8');
}
