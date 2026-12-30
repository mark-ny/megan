import {db,secret,validAccount,validId} from './db';
import {openPrivate,sealPrivate} from './crypto';
import {ChatError} from '../intelligence/protocol';
import {MAX_WORKFLOWS,type Workflow,type WorkflowSnapshot,type WorkflowStore} from './workflows';
const domain='agent-workflow-v1' as const;
const fail=()=>new ChatError(409,'Workflow changed or is active. Refresh.');
function unpack(account:string,row:Record<string,unknown>):Workflow{
 const id=String(row.id),revision=Number(row.revision);
 return {id,revision,snapshot:openPrivate<WorkflowSnapshot>(String(row.ciphertext),domain,account,id,revision,secret()),leaseUntil:row.lease_until===null?null:new Date(String(row.lease_until)).getTime(),updatedAt:new Date(String(row.updated_at)).toISOString()};
}
const date=(n:number|null)=>n===null?null:new Date(n).toISOString();
function encrypt(a:string,id:string,revision:number,s:WorkflowSnapshot){return sealPrivate(s,domain,a,id,revision,secret())}
export const workflowStore:WorkflowStore={
 async list(a){const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT * FROM megan_private.agent_workflows WHERE account_id=${a}::uuid ORDER BY updated_at DESC LIMIT ${MAX_WORKFLOWS}`]);return rows.map(r=>unpack(a,r));},
 async read(a,id){const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT * FROM megan_private.agent_workflows WHERE account_id=${a}::uuid AND id=${id}`]);return rows[0]?unpack(a,rows[0]):null;},
 async due(a,now){const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT * FROM megan_private.agent_workflows WHERE account_id=${a}::uuid AND enabled AND next_due<=${date(now)}::timestamptz AND (lease_until IS NULL OR lease_until<=now()) ORDER BY next_due,id LIMIT 1`]);return rows[0]?unpack(a,rows[0]):null;},
 async create(a,id,s){
  const sql=db();const [,,rows,existing]=await sql.transaction([
   sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${a},9871))`,
   sql`INSERT INTO megan_private.agent_workflows(account_id,id,revision,ciphertext,enabled,next_due)
    SELECT ${a}::uuid,${id},1,${encrypt(a,id,1,s)},${s.enabled},${date(s.nextDue)}::timestamptz WHERE (SELECT count(*) FROM megan_private.agent_workflows WHERE account_id=${a}::uuid)<${MAX_WORKFLOWS}
    ON CONFLICT(account_id,id) DO NOTHING RETURNING *`,
   sql`SELECT * FROM megan_private.agent_workflows WHERE account_id=${a}::uuid AND id=${id}`]);
  if(rows[0])return unpack(a,rows[0]);
  if(existing[0]){const r=unpack(a,existing[0]);const p=r.snapshot;if(p.goal===s.goal&&p.context===s.context&&p.mode===s.mode&&p.cadence===s.cadence&&p.maxRuns===s.maxRuns&&p.includeApproval===s.includeApproval)return r;throw fail()}
  throw new ChatError(507,'Workflow limit reached. Delete an old paused workflow.');
 },
 async update(a,r,s){
  const sql=db(),rev=r.revision+1;const [,,rows]=await sql.transaction([
   sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${a},9871))`,
   sql`UPDATE megan_private.agent_workflows SET revision=${rev},ciphertext=${encrypt(a,r.id,rev,s)},enabled=${s.enabled},next_due=${date(s.nextDue)}::timestamptz,
   lease_token=CASE WHEN NOT ${s.enabled} AND lease_until>now() THEN lease_token ELSE NULL END,
   lease_until=CASE WHEN NOT ${s.enabled} AND lease_until>now() THEN lease_until ELSE NULL END,updated_at=now()
   WHERE account_id=${a}::uuid AND id=${r.id} AND revision=${r.revision} AND (lease_until IS NULL OR lease_until<=now() OR NOT ${s.enabled}) RETURNING *`]);
  if(!rows[0])throw fail();return unpack(a,rows[0]);
 },
 async claim(a,r,s,token,leaseUntil){
  const sql=db(),rev=r.revision+1;const [,,rows]=await sql.transaction([
   sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${a},9871))`,
   sql`UPDATE megan_private.agent_workflows SET revision=${rev},ciphertext=${encrypt(a,r.id,rev,s)},enabled=${s.enabled},next_due=${date(s.nextDue)}::timestamptz,lease_token=${token},lease_until=${date(leaseUntil)}::timestamptz,updated_at=now()
   WHERE account_id=${a}::uuid AND id=${r.id} AND revision=${r.revision} AND (lease_until IS NULL OR lease_until<=now())
   AND NOT EXISTS(SELECT 1 FROM megan_private.agent_workflows WHERE account_id=${a}::uuid AND lease_until>now()) RETURNING *`]);
  if(!rows[0])throw fail();return unpack(a,rows[0]);
 },
 async checkpoint(a,r,s,token){
  const sql=db(),rev=r.revision+1;const [,,rows]=await sql.transaction([
   sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${a},9871))`,
   sql`UPDATE megan_private.agent_workflows SET revision=${rev},ciphertext=${encrypt(a,r.id,rev,s)},updated_at=now()
   WHERE account_id=${a}::uuid AND id=${r.id} AND revision=${r.revision} AND lease_token=${token} AND lease_until>now() RETURNING *`]);
  if(!rows[0])throw fail();return unpack(a,rows[0]);
 },
 async finish(a,r,s,token){
  const sql=db(),rev=r.revision+1;const [,,rows]=await sql.transaction([
   sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${a},9871))`,
   sql`UPDATE megan_private.agent_workflows SET revision=${rev},ciphertext=${encrypt(a,r.id,rev,s)},enabled=${s.enabled},next_due=${date(s.nextDue)}::timestamptz,lease_token=NULL,lease_until=NULL,updated_at=now()
   WHERE account_id=${a}::uuid AND id=${r.id} AND revision=${r.revision} AND lease_token=${token} AND lease_until>now() RETURNING *`]);
  if(!rows[0])throw fail();return unpack(a,rows[0]);
 },
 async remove(a,r){
  const sql=db();const [,,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${a},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${a},9871))`,sql`DELETE FROM megan_private.agent_workflows WHERE account_id=${a}::uuid AND id=${r.id} AND revision=${r.revision} AND NOT enabled AND (lease_until IS NULL OR lease_until<=now()) RETURNING id`]);
  if(!rows[0])throw fail();
 }
};
// Only the authenticated scheduler calls this narrow, bounded function. No user
// content is returned by the function; the account-scoped store reads the row.
export async function dueWorkflowIds(){const sql=db();const rows=await sql`SELECT * FROM megan_private.list_due_agent_workflow_ids()`;return rows.filter(r=>validAccount(r.account_id)&&validId(r.workflow_id)).map(r=>({account:String(r.account_id),id:String(r.workflow_id)}))}
