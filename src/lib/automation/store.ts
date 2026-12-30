import {ChatError} from '../intelligence/protocol';
import {db,secret} from './db';
import {openPrivate,sealPrivate} from './crypto';
import {MAX_DAILY_DRAFTS,MAX_RUNS,type Run,type RunStore,type Snapshot,type WorkflowGuard} from './runs';
type Row=Record<string,unknown>;
const conflict=()=>new ChatError(409,'Run changed or is active on another device. Refresh before retrying.');
const domain='agent-run-v1' as const;
function decode(account:string,row:Row):Run{
 const id=String(row.id),revision=Number(row.revision);
 return {id,revision,snapshot:openPrivate<Snapshot>(String(row.ciphertext),domain,account,id,revision,secret()),
  leaseUntil:row.lease_until==null?null:new Date(String(row.lease_until)).getTime(),updatedAt:new Date(String(row.updated_at)).toISOString()};
}
const due=(s:Snapshot)=>s.dueAt===null?null:new Date(s.dueAt).toISOString();
async function read(account:string,id:string){
 const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT * FROM megan_private.agent_runs WHERE account_id=${account}::uuid AND id=${id}`]);
 return rows[0]?decode(account,rows[0]):null;
}
async function create(account:string,snapshot:Snapshot){
 const sql=db(),id=snapshot.job.id,cipher=sealPrivate(snapshot,domain,account,id,1,secret());
 const [,,rows,existing]=await sql.transaction([
 sql`SELECT set_config('megan.account_id',${account},true)`,
 sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},9871))`,
 sql`INSERT INTO megan_private.agent_runs(account_id,id,revision,ciphertext,mode,status,due_at)
 SELECT ${account}::uuid,${id},1,${cipher},${snapshot.job.mode},${snapshot.job.status},${due(snapshot)}::timestamptz
 WHERE (SELECT count(*) FROM megan_private.agent_runs WHERE account_id=${account}::uuid)<${MAX_RUNS}
 ON CONFLICT(account_id,id) DO NOTHING RETURNING *`,
 sql`SELECT * FROM megan_private.agent_runs WHERE account_id=${account}::uuid AND id=${id}`
 ]);
 if(rows[0])return decode(account,rows[0]);
 if(existing[0]){
  const old=decode(account,existing[0]),j=old.snapshot.job;
  const requested=snapshot.job;
  // Retried create with same id may return existing progressed run, never replay.
  if(j.goal===requested.goal&&j.context===requested.context&&j.mode===requested.mode&&j.tasks.map(x=>x.id).join(',')===requested.tasks.map(x=>x.id).join(','))return old;
  throw conflict();
 }
 throw new ChatError(507,'Run limit reached. Delete old completed or cancelled runs first.');
}
async function update(account:string,run:Run,snapshot:Snapshot){
 const revision=run.revision+1,cipher=sealPrivate(snapshot,domain,account,run.id,revision,secret()),sql=db();
 const [,,rows]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${account},true)`,
  sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},9871))`,
  sql`UPDATE megan_private.agent_runs SET revision=${revision},ciphertext=${cipher},status=${snapshot.job.status},due_at=${due(snapshot)}::timestamptz,
       lease_token=CASE WHEN ${snapshot.job.status}='cancelled' AND lease_until>now() THEN lease_token ELSE NULL END,
       lease_until=CASE WHEN ${snapshot.job.status}='cancelled' AND lease_until>now() THEN lease_until ELSE NULL END,updated_at=now()
       WHERE account_id=${account}::uuid AND id=${run.id} AND revision=${run.revision}
       AND (lease_until IS NULL OR lease_until<=now() OR ${snapshot.job.status}='cancelled') RETURNING *`
 ]);
 if(!rows[0])throw conflict();return decode(account,rows[0]);
}
async function claim(account:string,run:Run,snapshot:Snapshot,token:string,leaseUntil:number,modelSteps:number,workflow?:WorkflowGuard){
 const sql=db(),revision=run.revision+1,cipher=sealPrivate(snapshot,domain,account,run.id,revision,secret());
 const [,,rows,usage]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${account},true)`,
  sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},9871))`,
  sql`WITH claimed AS (
    UPDATE megan_private.agent_runs SET revision=${revision},ciphertext=${cipher},status=${snapshot.job.status},due_at=${due(snapshot)}::timestamptz,
      lease_token=${token},lease_until=${new Date(leaseUntil).toISOString()}::timestamptz,updated_at=now()
    WHERE account_id=${account}::uuid AND id=${run.id} AND revision=${run.revision} AND lease_until IS NULL
      AND (${workflow===undefined} OR EXISTS(SELECT 1 FROM megan_private.agent_workflows WHERE account_id=${account}::uuid AND id=${workflow?.id||''} AND revision=${workflow?.revision||0} AND lease_token=${workflow?.token||''} AND lease_until>now()))
      AND NOT EXISTS(SELECT 1 FROM megan_private.agent_runs WHERE account_id=${account}::uuid AND lease_until>now())
      AND (${modelSteps}=0 OR ${modelSteps}+(SELECT coalesce(max(model_steps),0) FROM megan_private.agent_daily_usage WHERE account_id=${account}::uuid AND usage_day=(now() AT TIME ZONE 'UTC')::date)<=${MAX_DAILY_DRAFTS})
    RETURNING *
  ), reserved AS (
    INSERT INTO megan_private.agent_daily_usage(account_id,usage_day,model_steps)
      SELECT ${account}::uuid,(now() AT TIME ZONE 'UTC')::date,${modelSteps} FROM claimed WHERE ${modelSteps}>0
      ON CONFLICT(account_id,usage_day) DO UPDATE SET model_steps=megan_private.agent_daily_usage.model_steps+EXCLUDED.model_steps RETURNING model_steps
  ) SELECT * FROM claimed`,
  sql`SELECT model_steps FROM megan_private.agent_daily_usage WHERE account_id=${account}::uuid AND usage_day=(now() AT TIME ZONE 'UTC')::date`
 ]);
 if(rows[0])return decode(account,rows[0]);
 if((Number(usage[0]?.model_steps)||0)+modelSteps>MAX_DAILY_DRAFTS)throw new ChatError(429,'Daily model-draft limit reached (24 reserved steps per UTC day).');
 throw conflict();
}
async function finish(account:string,run:Run,snapshot:Snapshot,token:string){
 const sql=db(),revision=run.revision+1,cipher=sealPrivate(snapshot,domain,account,run.id,revision,secret());
 const [,rows]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${account},true)`,
  sql`UPDATE megan_private.agent_runs SET revision=${revision},ciphertext=${cipher},status=${snapshot.job.status},due_at=${due(snapshot)}::timestamptz,lease_token=NULL,lease_until=NULL,updated_at=now()
  WHERE account_id=${account}::uuid AND id=${run.id} AND revision=${run.revision} AND lease_token=${token} AND lease_until>now() RETURNING *`
 ]);
 if(rows[0])return decode(account,rows[0]);throw conflict();
}
export const runStore:RunStore={
 read,create,update,claim,finish,
 async list(account){
  const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT * FROM megan_private.agent_runs WHERE account_id=${account}::uuid ORDER BY updated_at DESC LIMIT ${MAX_RUNS}`]);
  return rows.map(row=>decode(account,row));
 },
 async due(account,now){
  const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,
  sql`SELECT * FROM megan_private.agent_runs WHERE account_id=${account}::uuid AND mode='local' AND due_at<=${new Date(now).toISOString()}::timestamptz AND status IN ('ready','running') AND (lease_until IS NULL OR lease_until<=now()) ORDER BY due_at,id LIMIT 1`]);
  return rows[0]?decode(account,rows[0]):null;
 },
 async remove(account,run){
  const sql=db();const [,,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},9871))`,
   sql`DELETE FROM megan_private.agent_runs WHERE account_id=${account}::uuid AND id=${run.id} AND revision=${run.revision} AND status IN ('ready','completed','failed','cancelled') AND lease_until IS NULL RETURNING id`]);
  if(!rows[0])throw conflict();
 }
};
