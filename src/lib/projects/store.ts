import {neon} from '@neondatabase/serverless';
import {sealConversation,openConversation} from '../conversations/crypto';
import {ChatError} from '../intelligence/protocol';
import {EMPTY_WORKSPACE,parseWorkspace,type ProjectWorkspace} from './format';
const sql=()=>{if(!process.env.MEGAN_ACCOUNT_DATABASE_URL)throw Error('Unavailable');return neon(process.env.MEGAN_ACCOUNT_DATABASE_URL)};
const secret=()=>{if(!process.env.MEGAN_KEY_ENCRYPTION_KEY)throw Error('Unavailable');return process.env.MEGAN_KEY_ENCRYPTION_KEY};
const record='workspace-projects-v1';
export async function getProjects(account:string){
 const q=sql(),[,rows]=await q.transaction([q`SELECT set_config('megan.account_id',${account},true)`,q`SELECT revision,ciphertext FROM megan_private.project_workspace WHERE account_id=${account}::uuid`]);
 const row=rows[0];return row?{revision:Number(row.revision),data:parseWorkspace(JSON.parse(openConversation(String(row.ciphertext),account,record,Number(row.revision),'snapshot',secret())))}:{revision:0,data:EMPTY_WORKSPACE};
}
export async function putProjects(account:string,expected:number,data:ProjectWorkspace){
 const q=sql(),revision=expected+1,ciphertext=sealConversation(JSON.stringify(data),account,record,revision,'snapshot',secret());
 const write=expected===0?q`INSERT INTO megan_private.project_workspace(account_id,revision,ciphertext) VALUES(${account}::uuid,${revision},${ciphertext}) ON CONFLICT DO NOTHING RETURNING revision`:q`UPDATE megan_private.project_workspace SET revision=${revision},ciphertext=${ciphertext},updated_at=now() WHERE account_id=${account}::uuid AND revision=${expected} RETURNING revision`;
 const [,rows]=await q.transaction([q`SELECT set_config('megan.account_id',${account},true)`,write]);
 if(!rows[0])throw new ChatError(409,'Project workspace changed on another device. Reload before saving.');
 return {revision,data};
}
