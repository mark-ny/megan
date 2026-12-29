import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
export type KeyProvider='openrouter'|'google';
export function isProvider(value:unknown):value is KeyProvider{return value==='openrouter'||value==='google'}
export function validProviderKey(provider:KeyProvider,value:unknown):value is string {
  return typeof value==='string' && (provider==='openrouter'?/^sk-or-v1-[A-Za-z0-9_-]{24,200}$/:/^AIza[A-Za-z0-9_-]{20,100}$/).test(value);
}
function secret(encoded:string){const key=Buffer.from(encoded,'base64');if(key.length!==32)throw Error('Vault unavailable');return key}
function aad(id:string,provider:KeyProvider){return Buffer.from(JSON.stringify(['megan-provider-v1',id,provider]),'utf8')}
export function encryptProviderKey(key:string,id:string,provider:KeyProvider,encoded:string){
  if(!validProviderKey(provider,key)||!id)throw Error('Invalid provider key');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret(encoded),iv);cipher.setAAD(aad(id,provider));
  const ciphertext=Buffer.concat([cipher.update(key,'utf8'),cipher.final()]);
  return ['v1',iv.toString('base64'),cipher.getAuthTag().toString('base64'),ciphertext.toString('base64')].join('.');
}
export function decryptProviderKey(value:string,id:string,provider:KeyProvider,encoded:string){
  const [v,iv,tag,payload,...extra]=value.split('.');if(v!=='v1'||extra.length||!iv||!tag||!payload)throw Error('Vault unavailable');
  const decipher=createDecipheriv('aes-256-gcm',secret(encoded),Buffer.from(iv,'base64'));decipher.setAAD(aad(id,provider));decipher.setAuthTag(Buffer.from(tag,'base64'));
  const key=Buffer.concat([decipher.update(Buffer.from(payload,'base64')),decipher.final()]).toString('utf8');
  if(!validProviderKey(provider,key))throw Error('Vault unavailable');return key;
}
