import {neon} from '@neondatabase/serverless';
import {sealSkill,openSkill} from './crypto';
import {MAX_SKILLS,type Skill,type SkillSummary} from './format';
function db(){const url=process.env.MEGAN_ACCOUNT_DATABASE_URL;if(!url)throw Error('Skill storage unavailable');return neon(url)}
function secret(){const v=process.env.MEGAN_KEY_ENCRYPTION_KEY;if(!v)throw Error('Skill storage unavailable');return v}
function summary(r:Record<string,unknown>):SkillSummary{return {slug:String(r.slug),name:String(r.name),description:String(r.description),format:r.format==='json'?'json':'md',updatedAt:String(r.updated_at)}}
export async function listSkills(account:string){const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT slug,name,description,format,updated_at FROM megan_private.skills WHERE account_id=${account}::uuid ORDER BY name,slug LIMIT ${MAX_SKILLS}`]);return rows.map(summary)}
export async function readSkill(account:string,slug:string):Promise<Skill|null>{const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT slug,name,description,format,ciphertext,updated_at FROM megan_private.skills WHERE account_id=${account}::uuid AND slug=${slug}`]);const row=rows[0];return row?{...summary(row),instructions:openSkill(String(row.ciphertext),account,slug,secret())}:null}
export async function saveSkill(account:string,skill:Skill,replace:boolean){const sql=db(),encrypted=sealSkill(skill.instructions,account,skill.slug,secret());
 const query=replace?sql`UPDATE megan_private.skills SET name=${skill.name},description=${skill.description},format=${skill.format},ciphertext=${encrypted},updated_at=now() WHERE account_id=${account}::uuid AND slug=${skill.slug} RETURNING slug`:sql`INSERT INTO megan_private.skills(account_id,slug,name,description,format,ciphertext) SELECT ${account}::uuid,${skill.slug},${skill.name},${skill.description},${skill.format},${encrypted} WHERE (SELECT count(*) FROM megan_private.skills WHERE account_id=${account}::uuid)<${MAX_SKILLS} ON CONFLICT DO NOTHING RETURNING slug`;
 const [,,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},7431))`,query]);return rows.length===1
}
export async function deleteSkill(account:string,slug:string){const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`DELETE FROM megan_private.skills WHERE account_id=${account}::uuid AND slug=${slug} RETURNING slug`]);return rows.length===1}

export async function saveSkills(account:string,skills:Skill[]){
 const sql=db(),encrypted=skills.map(s=>({slug:s.slug,name:s.name,description:s.description,format:s.format,ciphertext:sealSkill(s.instructions,account,s.slug,secret())}));
 const [,,rows]=await sql.transaction([
  sql`SELECT set_config('megan.account_id',${account},true)`,
  sql`SELECT pg_advisory_xact_lock(hashtextextended(${account},7431))`,
  sql`INSERT INTO megan_private.skills(account_id,slug,name,description,format,ciphertext)
   SELECT ${account}::uuid,x.slug,x.name,x.description,x.format,x.ciphertext
   FROM jsonb_to_recordset(${JSON.stringify(encrypted)}::jsonb) AS x(slug text,name text,description text,format text,ciphertext text)
   WHERE NOT EXISTS(SELECT 1 FROM megan_private.skills s WHERE s.account_id=${account}::uuid AND s.slug=x.slug)
   ORDER BY x.slug LIMIT GREATEST(0,${MAX_SKILLS}-(SELECT count(*) FROM megan_private.skills WHERE account_id=${account}::uuid))
   ON CONFLICT DO NOTHING RETURNING slug`
 ]);
 return rows.map(r=>String(r.slug));
}
