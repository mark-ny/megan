import {neon} from '@neondatabase/serverless';
import {encryptProviderKey,decryptProviderKey,type KeyProvider} from './crypto';
import {currentAccount} from './auth';
import {ChatError} from '@/lib/intelligence/protocol';
function db(){const url=process.env.MEGAN_ACCOUNT_DATABASE_URL;if(!url)throw Error('Account vault unavailable');return neon(url)}
function secret(){const value=process.env.MEGAN_KEY_ENCRYPTION_KEY;if(!value)throw Error('Account vault unavailable');return value}
export type KeyStatus={openrouter:boolean;google:boolean;tavily:boolean;cloudflare?:boolean};
function statusFromRows(rows:Record<string,unknown>[],tavily:Record<string,unknown>[],cloudflare:Record<string,unknown>[]):KeyStatus{
 return {openrouter:rows.some(r=>r.provider==='openrouter'),google:rows.some(r=>r.provider==='google'),tavily:tavily[0]?.free_plan_confirmed===true,cloudflare:cloudflare.length>0};
}
function statusQueries(sql:ReturnType<typeof db>,accountId:string){
 return [
   sql`SELECT provider FROM megan_private.provider_keys WHERE account_id=${accountId}::uuid`,
   sql`SELECT free_plan_confirmed FROM megan_private.tavily_keys WHERE account_id=${accountId}::uuid AND free_plan_confirmed IS TRUE`,
   sql`SELECT account_id FROM megan_private.cloudflare_keys WHERE account_id=${accountId}::uuid`,
 ];
}
export async function keyStatus(accountId:string):Promise<KeyStatus>{
 const sql=db();
 const [,rows,tavily,cloudflare]=await sql.transaction([sql`SELECT set_config('megan.account_id',${accountId},true)`,...statusQueries(sql,accountId)]);
 return statusFromRows(rows,tavily,cloudflare);
}
export async function saveAccountKeys(accountId:string,keys:Partial<Record<KeyProvider,string|null>>,tavilyFreePlanConfirmed=false){
  if(typeof keys.tavily==='string'&&tavilyFreePlanConfirmed!==true)throw new ChatError(400,'Confirm the Tavily free Researcher plan with pay-as-you-go disabled first.');
  const sql=db();const queries=[sql`SELECT set_config('megan.account_id',${accountId},true)`];
  for(const provider of ['openrouter','google'] as const){
    const key=keys[provider];if(key===undefined)continue;
    if(key===null)queries.push(sql`DELETE FROM megan_private.provider_keys WHERE account_id=${accountId}::uuid AND provider=${provider}`);
    else {const ciphertext=encryptProviderKey(key,accountId,provider,secret());queries.push(sql`INSERT INTO megan_private.provider_keys(account_id,provider,ciphertext) VALUES(${accountId}::uuid,${provider},${ciphertext}) ON CONFLICT(account_id,provider) DO UPDATE SET ciphertext=EXCLUDED.ciphertext,updated_at=now()`);}
  }
  if(keys.tavily===null)queries.push(sql`DELETE FROM megan_private.tavily_keys WHERE account_id=${accountId}::uuid`);
  else if(typeof keys.tavily==='string'){
    const ciphertext=encryptProviderKey(keys.tavily,accountId,'tavily',secret());
    queries.push(sql`INSERT INTO megan_private.tavily_keys(account_id,ciphertext,free_plan_confirmed) VALUES(${accountId}::uuid,${ciphertext},true)
      ON CONFLICT(account_id) DO UPDATE SET ciphertext=EXCLUDED.ciphertext,free_plan_confirmed=EXCLUDED.free_plan_confirmed,updated_at=now()`);
  }
  if(keys.cloudflare===null)queries.push(sql`DELETE FROM megan_private.cloudflare_keys WHERE account_id=${accountId}::uuid`);
  else if(typeof keys.cloudflare==='string'){
    const ciphertext=encryptProviderKey(keys.cloudflare,accountId,'cloudflare',secret());
    queries.push(sql`INSERT INTO megan_private.cloudflare_keys(account_id,ciphertext) VALUES(${accountId}::uuid,${ciphertext})
      ON CONFLICT(account_id) DO UPDATE SET ciphertext=EXCLUDED.ciphertext,updated_at=now()`);
  }
  const result=await sql.transaction([...queries,...statusQueries(sql,accountId)]);
  return statusFromRows(result[result.length-3],result[result.length-2],result[result.length-1]);
}
/** Request identity always comes from the verified session, never client input. */
export async function getAccountProviderKey(provider:KeyProvider,expectedAccountId:string){
  const account=await currentAccount();if(!account||account.id!==expectedAccountId)throw new ChatError(401,'Your sign-in changed. Refresh Megan and sign in again.');
  const sql=db();const [,rows]=await sql.transaction([
    sql`SELECT set_config('megan.account_id',${account.id},true)`,
    provider==='tavily'
      ?sql`SELECT ciphertext FROM megan_private.tavily_keys WHERE account_id=${account.id}::uuid AND free_plan_confirmed IS TRUE LIMIT 1`
      :provider==='cloudflare'
      ?sql`SELECT ciphertext FROM megan_private.cloudflare_keys WHERE account_id=${account.id}::uuid LIMIT 1`
      :sql`SELECT ciphertext FROM megan_private.provider_keys WHERE account_id=${account.id}::uuid AND provider=${provider} LIMIT 1`
  ]);
  return typeof rows[0]?.ciphertext==='string'?decryptProviderKey(rows[0].ciphertext,account.id,provider,secret()):undefined;
}
