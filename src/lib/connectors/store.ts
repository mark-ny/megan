import {neon} from '@neondatabase/serverless';
import {seal,unseal,secret} from './crypto';
import {isConnector,type StoredConnector} from './protocol';
function db(){if(!process.env.MEGAN_ACCOUNT_DATABASE_URL)throw Error('Connector vault unavailable');return neon(process.env.MEGAN_ACCOUNT_DATABASE_URL)}
export async function status(account:string){const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT connector FROM megan_private.account_connectors WHERE account_id=${account}::uuid`]);return rows.map(r=>r.connector).filter(isConnector)}
export async function save(account:string,connector:StoredConnector,value:unknown){const sql=db();const ciphertext=seal(value,account,connector,secret());await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`INSERT INTO megan_private.account_connectors(account_id,connector,ciphertext) VALUES(${account}::uuid,${connector},${ciphertext}) ON CONFLICT(account_id,connector) DO UPDATE SET ciphertext=EXCLUDED.ciphertext,updated_at=now()`])}
export async function read(account:string,connector:StoredConnector){const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT ciphertext FROM megan_private.account_connectors WHERE account_id=${account}::uuid AND connector=${connector}`]);return typeof rows[0]?.ciphertext==='string'?unseal(rows[0].ciphertext,account,connector,secret()):null}
export async function remove(account:string,connector:StoredConnector){const sql=db();await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`DELETE FROM megan_private.account_connectors WHERE account_id=${account}::uuid AND connector=${connector}`])}

/** Save folder reservation atomically within this account's encrypted Drive Save grant.
 * No schema change, no plaintext provider identifier, no overwrite after reconnect.
 */
export type CredentialVersion={value:unknown;version:string};
export async function readDriveSaveVersion(account:string):Promise<CredentialVersion|null>{
 const sql=db();const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`SELECT ciphertext FROM megan_private.account_connectors WHERE account_id=${account}::uuid AND connector='google-drive-save'`]);
 const version=rows[0]?.ciphertext;
 return typeof version==='string'?{version,value:unseal(version,account,'google-drive-save',secret())}:null;
}
export async function replaceDriveSaveVersion(account:string,expected:CredentialVersion,value:unknown):Promise<CredentialVersion|null>{
 const sql=db(),version=seal(value,account,'google-drive-save',secret());
 const [,rows]=await sql.transaction([sql`SELECT set_config('megan.account_id',${account},true)`,sql`UPDATE megan_private.account_connectors SET ciphertext=${version},updated_at=now() WHERE account_id=${account}::uuid AND connector='google-drive-save' AND ciphertext=${expected.version} RETURNING connector`]);
 return rows.length===1?{value,version}:null;
}
