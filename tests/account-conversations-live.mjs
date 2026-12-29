// DISPOSABLE BRANCH ONLY: synthetic users, no inference, leaves synthetic tombstones.
// Apply migration 003 first, run with the restricted runtime role, and discard
// the preview branch afterward. Never use actual user IDs or a production URL.
import {neon} from '@neondatabase/serverless';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {saveConversation,readConversation,listConversations,deleteConversation} from '../src/lib/conversations/store.ts';
if(process.env.MEGAN_HISTORY_DISPOSABLE_TEST!=='1')throw Error('Explicit disposable-branch test opt-in required.');
const [a,b]=[process.env.MEGAN_TEST_ACCOUNT_A,process.env.MEGAN_TEST_ACCOUNT_B];
if(!a||!b||a===b||!process.env.MEGAN_ACCOUNT_DATABASE_URL)throw Error('Restricted preview DB URL and two synthetic fixture account IDs required.');
process.env.MEGAN_KEY_ENCRYPTION_KEY=randomBytes(32).toString('base64');
const sql=neon(process.env.MEGAN_ACCOUNT_DATABASE_URL),id='history_'+randomUUID();
const snapshot={title:'Fixture public title',modelId:'openrouter/free',systemPrompt:'Synthetic instructions',messages:[{id:'u_fixture',role:'user',content:'Synthetic prompt'},{id:'a_fixture',role:'assistant',content:'Synthetic long response. '.repeat(4000),truncated:true,interruption:'Stopped'}]};
assert.equal((await saveConversation(a,id,0,snapshot)).revision,1);
assert.deepEqual((await readConversation(a,id)).messages,snapshot.messages);
assert.equal((await readConversation(b,id)),null);
assert.ok((await listConversations(a)).some(c=>c.id===id));
assert.ok(!(await listConversations(b)).some(c=>c.id===id));
const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT summary_ciphertext,snapshot_ciphertext FROM megan_private.conversations WHERE id=${id}`]);
assert.equal(rows.length,1);assert.ok(!rows[0].summary_ciphertext.includes(snapshot.title));assert.ok(!rows[0].snapshot_ciphertext.includes('Synthetic long response.'));
assert.equal((await sql`SELECT id FROM megan_private.conversations WHERE id=${id}`).length,0);
await assert.rejects(sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`INSERT INTO megan_private.conversations(account_id,id,revision,storage_bytes,deleted_at) VALUES(${b}::uuid,${id},1,0,now())`]));
await assert.rejects(sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`DELETE FROM megan_private.conversations WHERE id=${id}`]));
await assert.rejects(async()=>await sql`SELECT email FROM neon_auth."user"`);
const concurrent=await Promise.allSettled([saveConversation(a,id,1,{...snapshot,title:'Fixture change A'}),saveConversation(a,id,1,{...snapshot,title:'Fixture change B'})]);
assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1);
assert.equal(concurrent.filter(r=>r.status==='rejected'&&r.reason.status===409).length,1);
assert.equal((await readConversation(a,id)).conversation.revision,2);
await assert.rejects(deleteConversation(a,id,1),e=>e.status===409);
assert.equal(await deleteConversation(a,id,2),3);
assert.equal(await readConversation(a,id),null);
assert.ok(!(await listConversations(a)).some(c=>c.id===id));
await assert.rejects(saveConversation(a,id,0,snapshot),e=>e.status===409);
const [,tombstone]=await sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT revision,summary_ciphertext,snapshot_ciphertext,storage_bytes,deleted_at FROM megan_private.conversations WHERE id=${id}`]);
assert.equal(tombstone[0].revision,3);assert.equal(tombstone[0].summary_ciphertext,null);assert.equal(tombstone[0].snapshot_ciphertext,null);assert.equal(tombstone[0].storage_bytes,0);assert.ok(tombstone[0].deleted_at);
console.log('Verified live two-account RLS, encryption, denied direct deletion, concurrent revision conflict, tombstone and >60k exact snapshot. Discard disposable branch.');
