import {neon} from '@neondatabase/serverless';
import {ChatError} from '../intelligence/protocol';
import {openConversation,sealConversation} from './crypto';
import {MAX_ACTIVE_CONVERSATIONS,MAX_CONVERSATION_RECORDS,MAX_ACCOUNT_HISTORY_BYTES,snapshotBytes,normalizeSnapshot,type ConversationSnapshot,type ConversationSummary,type SavedConversation} from './format';
function db(){const url=process.env.MEGAN_ACCOUNT_DATABASE_URL;if(!url)throw Error('Conversation storage unavailable');return neon(url)}
function secret(){const s=process.env.MEGAN_KEY_ENCRYPTION_KEY;if(!s)throw Error('Conversation storage unavailable');return s}
type Row=Record<string,unknown>;
const conflict=()=>new ChatError(409,'Conversation changed or was deleted on another device. Refresh before saving; existing cloud history was preserved.');
const quota=()=>new ChatError(507,'Your cloud history storage limit has been reached. Export or delete conversations before saving new history.');
const summaryData=(snapshot:ConversationSnapshot)=>({title:snapshot.title,modelId:snapshot.modelId,messageCount:snapshot.messages.length,projectId:snapshot.projectId,parentConversationId:snapshot.parentConversationId});
function summarize(account:string,row:Row):ConversationSummary{
 const id=String(row.id),revision=Number(row.revision);
 const metadata=JSON.parse(openConversation(String(row.summary_ciphertext),account,id,revision,'summary',secret()));
 return {id,revision,updatedAt:new Date(String(row.updated_at)).toISOString(),title:metadata.title,modelId:metadata.modelId,messageCount:metadata.messageCount,...(metadata.projectId?{projectId:metadata.projectId}:{}),...(metadata.parentConversationId?{parentConversationId:metadata.parentConversationId}:{})};
}
export async function listConversations(account:string):Promise<ConversationSummary[]>{
 const sql=db();
 const [,rows]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${account},true)`,
  sql`SELECT id,revision,summary_ciphertext,updated_at FROM megan_private.conversations WHERE account_id=${account}::uuid AND deleted_at IS NULL ORDER BY updated_at DESC,id LIMIT ${MAX_ACTIVE_CONVERSATIONS}`
 ]);
 return rows.map(row=>summarize(account,row));
}
export async function readConversation(account:string,id:string):Promise<SavedConversation|null>{
 const sql=db();
 const [,rows]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${account},true)`,
  sql`SELECT id,revision,summary_ciphertext,snapshot_ciphertext,updated_at FROM megan_private.conversations WHERE account_id=${account}::uuid AND id=${id} AND deleted_at IS NULL`
 ]);
 const row=rows[0];if(!row)return null;
 const conversation=summarize(account,row);
 const snapshot=normalizeSnapshot(JSON.parse(openConversation(String(row.snapshot_ciphertext),account,id,conversation.revision,'snapshot',secret())));
 const {messages,systemPrompt}=snapshot;
 return {conversation,messages,systemPrompt};
}
export async function saveConversation(account:string,id:string,expectedRevision:number,snapshot:ConversationSnapshot):Promise<ConversationSummary>{
 const sql=db(),revision=expectedRevision+1,bytes=snapshotBytes(snapshot),key=secret();
 const summary=sealConversation(JSON.stringify(summaryData(snapshot)),account,id,revision,'summary',key);
 const ciphertext=sealConversation(JSON.stringify(snapshot),account,id,revision,'snapshot',key);
 // No global or account data cache. The per-owner advisory transaction lock
 // serializes capacity checks across concurrent devices; revisions protect edits.
 const write=expectedRevision===0
  ?sql`INSERT INTO megan_private.conversations(account_id,id,revision,summary_ciphertext,snapshot_ciphertext,storage_bytes)
     SELECT ${account}::uuid,${id},${revision},${summary},${ciphertext},${bytes}
     WHERE (SELECT count(*) FROM megan_private.conversations WHERE account_id=${account}::uuid)<${MAX_CONVERSATION_RECORDS}
       AND (SELECT count(*) FROM megan_private.conversations WHERE account_id=${account}::uuid AND deleted_at IS NULL)<${MAX_ACTIVE_CONVERSATIONS}
       AND (SELECT coalesce(sum(storage_bytes),0) FROM megan_private.conversations WHERE account_id=${account}::uuid)+${bytes}<=${MAX_ACCOUNT_HISTORY_BYTES}
     ON CONFLICT (account_id,id) DO NOTHING RETURNING id,revision,summary_ciphertext,updated_at`
  :sql`UPDATE megan_private.conversations SET revision=${revision},summary_ciphertext=${summary},snapshot_ciphertext=${ciphertext},storage_bytes=${bytes},updated_at=now()
     WHERE account_id=${account}::uuid AND id=${id} AND revision=${expectedRevision} AND deleted_at IS NULL
       AND (SELECT coalesce(sum(storage_bytes),0) FROM megan_private.conversations WHERE account_id=${account}::uuid AND id<>${id})+${bytes}<=${MAX_ACCOUNT_HISTORY_BYTES}
     RETURNING id,revision,summary_ciphertext,updated_at`;
 const [,,rows,current]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${account},true)`,
  sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},7432))`,write,
  sql`SELECT revision,deleted_at FROM megan_private.conversations WHERE account_id=${account}::uuid AND id=${id}`
 ]);
 if(rows[0])return summarize(account,rows[0]);
 const existing=current[0];
 if(expectedRevision===0?!!existing:!existing||existing.deleted_at!==null||Number(existing.revision)!==expectedRevision)throw conflict();
 throw quota();
}
export async function deleteConversation(account:string,id:string,expectedRevision:number):Promise<number>{
 const sql=db(),revision=expectedRevision+1;
 // A revision-zero delete records a tombstone even if an unsaved conversation
 // races a create request. Missing stale revisions cannot remove other edits.
 const write=expectedRevision===0
  ?sql`INSERT INTO megan_private.conversations(account_id,id,revision,storage_bytes,deleted_at)
     SELECT ${account}::uuid,${id},${revision},0,now()
     WHERE (SELECT count(*) FROM megan_private.conversations WHERE account_id=${account}::uuid)<${MAX_CONVERSATION_RECORDS}
     ON CONFLICT(account_id,id) DO NOTHING RETURNING revision`
  :sql`UPDATE megan_private.conversations SET revision=${revision},summary_ciphertext=NULL,snapshot_ciphertext=NULL,storage_bytes=0,updated_at=now(),deleted_at=now()
     WHERE account_id=${account}::uuid AND id=${id} AND revision=${expectedRevision} AND deleted_at IS NULL RETURNING revision`;
 const [,,rows,current]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},7432))`,write,
  sql`SELECT revision FROM megan_private.conversations WHERE account_id=${account}::uuid AND id=${id}`
 ]);
 if(rows[0])return Number(rows[0].revision);
 if(expectedRevision===0&&!current.length)throw quota();
 throw conflict();
}
