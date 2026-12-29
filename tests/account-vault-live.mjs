// Preview DB only; fake keys and synthetic users; no provider inference.
import {neon} from '@neondatabase/serverless';
import {encryptProviderKey,decryptProviderKey} from '../src/lib/accounts/crypto.ts';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
const sql=neon(process.env.MEGAN_ACCOUNT_DATABASE_URL),secret=randomBytes(32).toString('base64');
const [a,b]=[process.env.MEGAN_TEST_ACCOUNT_A,process.env.MEGAN_TEST_ACCOUNT_B];
if(!a||!b||a===b)throw Error('Fixture IDs required');
const k1='sk-or-v1-'+'a'.repeat(64),k2='sk-or-v1-'+'b'.repeat(64),ca=encryptProviderKey(k1,a,'openrouter',secret),cb=encryptProviderKey(k2,b,'openrouter',secret);
for(const [id,cipher] of [[a,ca],[b,cb]])await sql.transaction([sql`select set_config('megan.account_id',${id},true)`,sql`INSERT INTO megan_private.provider_keys(account_id,provider,ciphertext) VALUES(${id}::uuid,'openrouter',${cipher}) ON CONFLICT(account_id,provider) DO UPDATE SET ciphertext=excluded.ciphertext`]);
for(const [id,key] of [[a,k1],[b,k2]]){
 const [,rows]=await sql.transaction([sql`select set_config('megan.account_id',${id},true)`,sql`SELECT account_id::text,ciphertext FROM megan_private.provider_keys`]);
 assert.equal(rows.length,1);assert.equal(rows[0].account_id,id);assert.equal(decryptProviderKey(rows[0].ciphertext,id,'openrouter',secret),key);
}
assert.equal((await sql`SELECT provider FROM megan_private.provider_keys`).length,0);
await assert.rejects(()=>sql.transaction([sql`select set_config('megan.account_id',${a},true)`,sql`INSERT INTO megan_private.provider_keys(account_id,provider,ciphertext) VALUES(${b}::uuid,'google','invalid')`]));
await assert.rejects(()=>sql`SELECT email FROM neon_auth."user"`);
for(const id of [a,b])await sql.transaction([sql`SELECT set_config('megan.account_id',${id},true)`,sql`DELETE FROM megan_private.provider_keys WHERE account_id=${id}::uuid`]);
console.log('Verified two-account row isolation, ciphertext isolation, denied cross-account writes, denied auth table access, and fixture key cleanup.');
