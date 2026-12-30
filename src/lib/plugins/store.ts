import {neon} from '@neondatabase/serverless';
import {isPluginId,type PluginId} from './catalog';
const sql=()=>{if(!process.env.MEGAN_ACCOUNT_DATABASE_URL)throw Error('Unavailable');return neon(process.env.MEGAN_ACCOUNT_DATABASE_URL)};
export async function listPlugins(account:string){const q=sql(),[,rows]=await q.transaction([q`SELECT set_config('megan.account_id',${account},true)`,q`SELECT plugin_id FROM megan_private.account_plugins WHERE account_id=${account}::uuid ORDER BY plugin_id`]);return rows.map(r=>r.plugin_id).filter(isPluginId)}
export async function setPlugin(account:string,id:PluginId,enabled:boolean){const q=sql();await q.transaction([q`SELECT set_config('megan.account_id',${account},true)`,enabled?q`INSERT INTO megan_private.account_plugins(account_id,plugin_id) VALUES(${account}::uuid,${id}) ON CONFLICT DO NOTHING`:q`DELETE FROM megan_private.account_plugins WHERE account_id=${account}::uuid AND plugin_id=${id}`]);return listPlugins(account)}
