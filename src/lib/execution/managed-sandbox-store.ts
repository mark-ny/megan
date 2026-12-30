import {neon} from '@neondatabase/serverless';
/** Reserve both counters atomically in one locked transaction. Never refund attempts. */
export async function reserveSandbox(accountId:string){
 const url=process.env.MEGAN_ACCOUNT_DATABASE_URL;if(!url)throw Error('Account database unavailable.');const sql=neon(url);
 const [, ,rows]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${accountId},true)`,
  sql`SELECT pg_advisory_xact_lock(1974213001)`,
  sql`WITH eligible AS (
    SELECT (now() AT TIME ZONE 'UTC')::date AS day
    WHERE COALESCE((SELECT reservations FROM megan_private.sandbox_daily_global WHERE usage_day=(now() AT TIME ZONE 'UTC')::date),0)<8
      AND COALESCE((SELECT reservations FROM megan_private.sandbox_daily_account WHERE account_id=${accountId}::uuid AND usage_day=(now() AT TIME ZONE 'UTC')::date),0)<3
   ), global_reserved AS (
    INSERT INTO megan_private.sandbox_daily_global(usage_day,reservations) SELECT day,1 FROM eligible
    ON CONFLICT(usage_day) DO UPDATE SET reservations=megan_private.sandbox_daily_global.reservations+1 RETURNING usage_day
   ) INSERT INTO megan_private.sandbox_daily_account(account_id,usage_day,reservations)
     SELECT ${accountId}::uuid,usage_day,1 FROM global_reserved
     ON CONFLICT(account_id,usage_day) DO UPDATE SET reservations=megan_private.sandbox_daily_account.reservations+1 RETURNING reservations`
 ]);return rows.length===1;
}
