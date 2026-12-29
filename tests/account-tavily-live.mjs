// Dedicated disposable preview branch and synthetic managed-auth fixture IDs ONLY.
// No Tavily API calls: verifies encrypted key storage, consent assertion and RLS.
import {neon} from '@neondatabase/serverless';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {encryptProviderKey,decryptProviderKey} from '../src/lib/accounts/crypto.ts';
import {saveAccountKeys,keyStatus} from '../src/lib/accounts/vault.ts';
if(process.env.MEGAN_TAVILY_DISPOSABLE_TEST!=='1')throw Error('Explicit disposable preview branch opt-in required.');
const [a,b]=[process.env.MEGAN_TEST_ACCOUNT_A,process.env.MEGAN_TEST_ACCOUNT_B];
if(!a||!b||a===b||!process.env.MEGAN_ACCOUNT_DATABASE_URL)throw Error('Restricted preview DB URL and synthetic fixture account IDs required.');
const secret=randomBytes(32).toString('base64');process.env.MEGAN_KEY_ENCRYPTION_KEY=secret;
const sql=neon(process.env.MEGAN_ACCOUNT_DATABASE_URL),keyA='tvly-fixture_a_'+ 'a'.repeat(32),keyB='tvly-fixture_b_'+ 'b'.repeat(32);
const scoped=async(id,query)=>(await sql.transaction([sql`SELECT set_config('megan.account_id',${id},true)`,query]))[1];
const oldA=await scoped(a,sql`SELECT provider,ciphertext FROM megan_private.provider_keys ORDER BY provider`);
const oldB=await scoped(b,sql`SELECT provider,ciphertext FROM megan_private.provider_keys ORDER BY provider`);
assert.equal((await keyStatus(a)).tavily,false);assert.equal((await keyStatus(b)).tavily,false);
try{
 await assert.rejects(saveAccountKeys(a,{tavily:keyA}),e=>e.status===400);
 assert.equal((await saveAccountKeys(a,{tavily:keyA},true)).tavily,true);
 assert.equal((await saveAccountKeys(b,{tavily:keyB},true)).tavily,true);
 for(const [id,k,foreign] of [[a,keyA,b],[b,keyB,a]]){
  const rows=await scoped(id,sql`SELECT account_id::text,ciphertext,free_plan_confirmed FROM megan_private.tavily_keys`);
  assert.equal(rows.length,1);assert.equal(rows[0].account_id,id);assert.equal(rows[0].free_plan_confirmed,true);assert.ok(!rows[0].ciphertext.includes(k));
  assert.equal(decryptProviderKey(rows[0].ciphertext,id,'tavily',secret),k);
  assert.throws(()=>decryptProviderKey(rows[0].ciphertext,foreign,'tavily',secret));
 }
 assert.equal((await sql`SELECT account_id FROM megan_private.tavily_keys`).length,0);
 const crossCipher=encryptProviderKey(keyA,b,'tavily',secret);
 await assert.rejects(()=>sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`INSERT INTO megan_private.tavily_keys(account_id,ciphertext,free_plan_confirmed) VALUES(${b}::uuid,${crossCipher},true) ON CONFLICT(account_id) DO UPDATE SET ciphertext=EXCLUDED.ciphertext`]));
 await assert.rejects(()=>sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`UPDATE megan_private.tavily_keys SET free_plan_confirmed=false WHERE account_id=${a}::uuid`]));
 assert.equal((await scoped(a,sql`DELETE FROM megan_private.tavily_keys WHERE account_id=${b}::uuid RETURNING account_id`)).length,0);
 assert.equal((await saveAccountKeys(a,{tavily:null})).tavily,false);assert.equal((await keyStatus(b)).tavily,true);
 assert.deepEqual(await scoped(a,sql`SELECT provider,ciphertext FROM megan_private.provider_keys ORDER BY provider`),oldA);
 assert.deepEqual(await scoped(b,sql`SELECT provider,ciphertext FROM megan_private.provider_keys ORDER BY provider`),oldB);
 console.log('PASS: two-account Tavily encryption/RLS/consent, denied cross-account writes, clear isolation, existing provider_keys unchanged; no Tavily calls.');
}finally{
 await saveAccountKeys(a,{tavily:null});await saveAccountKeys(b,{tavily:null});
}
