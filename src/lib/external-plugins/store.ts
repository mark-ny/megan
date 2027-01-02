import {neon} from '@neondatabase/serverless';
import {sealConversation,openConversation} from '../conversations/crypto';
import {MAX_PACKAGES,validatePackage,type ExternalPlugin} from './format';
import {ChatError} from '../intelligence/protocol';
const sql=()=>{if(!process.env.MEGAN_ACCOUNT_DATABASE_URL)throw Error('Unavailable');return neon(process.env.MEGAN_ACCOUNT_DATABASE_URL)};
const key=()=>{if(!process.env.MEGAN_KEY_ENCRYPTION_KEY)throw Error('Unavailable');return process.env.MEGAN_KEY_ENCRYPTION_KEY};
const record='external-plugin-library-v1';
export type ExternalState={revision:number;plugins:ExternalPlugin[]};
export async function readExternal(account:string):Promise<ExternalState>{
 const q=sql(),[,rows]=await q.transaction([q`select set_config('megan.account_id',${account},true)`,q`select revision,ciphertext from megan_private.third_party_plugins where account_id=${account}::uuid`]);const row=rows[0];
 if(!row)return {revision:0,plugins:[]};const revision=Number(row.revision);const data=JSON.parse(openConversation(String(row.ciphertext),account,record,revision,'snapshot',key()));if(!Array.isArray(data)||data.length>MAX_PACKAGES)throw Error('Plugin library unavailable.');return {revision,plugins:data.map(validatePackage)};
}
export async function saveExternal(account:string,expected:number,plugins:ExternalPlugin[],removedId?:string){
 if(plugins.length>MAX_PACKAGES||new Set(plugins.map(p=>p.id)).size!==plugins.length)throw new ChatError(400,'Library limit: 10 uniquely named packages.');
 const revision=expected+1,data=JSON.stringify(plugins);if(Buffer.byteLength(data)>1_500_000)throw new ChatError(400,'Plugin library exceeds its storage allowance.');
 const ciphertext=sealConversation(data,account,record,revision,'snapshot',key()),q=sql();
 const write=expected===0?q`INSERT INTO megan_private.third_party_plugins(account_id,revision,ciphertext) VALUES(${account}::uuid,${revision},${ciphertext}) ON CONFLICT DO NOTHING RETURNING revision`:q`UPDATE megan_private.third_party_plugins SET revision=${revision},ciphertext=${ciphertext},updated_at=now() WHERE account_id=${account}::uuid AND revision=${expected} RETURNING revision`;
 // Removal also retires the encrypted saved credential. The exact successful CAS ciphertext is required,
 // so a lost concurrent update cannot revoke another installation's login.
 const cleanup=removedId?q`UPDATE megan_private.mcp_credentials SET ciphertext=NULL,revision=least(revision+1,2147483646),updated_at=now() WHERE account_id=${account}::uuid AND plugin_id=${removedId} AND ciphertext IS NOT NULL AND EXISTS(SELECT 1 FROM megan_private.third_party_plugins WHERE account_id=${account}::uuid AND revision=${revision} AND ciphertext=${ciphertext})`:null;
 const [,rows]=await q.transaction([q`SELECT set_config('megan.account_id',${account},true)`,write,...(cleanup?[cleanup]:[])]);if(!rows[0])throw new ChatError(409,'Plugin library changed on another device. Refresh before saving.');return {revision,plugins}
}
export async function reserveMcp(account:string){const q=sql();const [,rows]=await q.transaction([q`SELECT set_config('megan.account_id',${account},true)`,q`INSERT INTO megan_private.mcp_daily_allowance(account_id,use_date,uses) VALUES(${account}::uuid,(now() AT TIME ZONE 'UTC')::date,1) ON CONFLICT(account_id) DO UPDATE SET use_date=EXCLUDED.use_date,uses=CASE WHEN mcp_daily_allowance.use_date=EXCLUDED.use_date THEN mcp_daily_allowance.uses+1 ELSE 1 END WHERE mcp_daily_allowance.use_date<>EXCLUDED.use_date OR mcp_daily_allowance.uses<20 RETURNING uses`]);return Boolean(rows[0])}
