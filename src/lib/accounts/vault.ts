import {neon} from '@neondatabase/serverless';
import {encryptProviderKey,decryptProviderKey,type KeyProvider} from './crypto';
import {currentAccount} from './auth';
import {ChatError} from '@/lib/intelligence/protocol';
function db(){const url=process.env.MEGAN_ACCOUNT_DATABASE_URL;if(!url)throw Error('Account vault unavailable');return neon(url)}
function secret(){const value=process.env.MEGAN_KEY_ENCRYPTION_KEY;if(!value)throw Error('Account vault unavailable');return value}
export async function keyStatus(accountId:string){
  const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${accountId},true)`,sql`SELECT provider FROM megan_private.provider_keys WHERE account_id = ${accountId}::uuid`]);
  return {openrouter:rows.some(r=>r.provider==='openrouter'),google:rows.some(r=>r.provider==='google')};
}
export async function saveAccountKeys(accountId:string,keys:Partial<Record<KeyProvider,string|null>>){
  const sql=db();const queries=[sql`SELECT set_config('megan.account_id',${accountId},true)`];
  for(const provider of ['openrouter','google'] as const){
    const key=keys[provider];if(key===undefined)continue;
    if(key===null)queries.push(sql`DELETE FROM megan_private.provider_keys WHERE account_id=${accountId}::uuid AND provider=${provider}`);
    else {const ciphertext=encryptProviderKey(key,accountId,provider,secret());queries.push(sql`INSERT INTO megan_private.provider_keys(account_id,provider,ciphertext) VALUES(${accountId}::uuid,${provider},${ciphertext}) ON CONFLICT(account_id,provider) DO UPDATE SET ciphertext=EXCLUDED.ciphertext,updated_at=now()`);}
  }
  if(queries.length>1)await sql.transaction(queries);
  return keyStatus(accountId);
}
/** Request identity always comes from the verified session, never client input. */
export async function getAccountProviderKey(provider:KeyProvider,expectedAccountId:string){
  const account=await currentAccount();if(!account||account.id!==expectedAccountId)throw new ChatError(401,'Your sign-in changed. Refresh Megan and sign in again.');
  const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account.id},true)`,sql`SELECT ciphertext FROM megan_private.provider_keys WHERE account_id=${account.id}::uuid AND provider=${provider} LIMIT 1`]);
  return typeof rows[0]?.ciphertext==='string'?decryptProviderKey(rows[0].ciphertext,account.id,provider,secret()):undefined;
}
