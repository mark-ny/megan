import {neon} from '@neondatabase/serverless';
import {sealConversation,openConversation} from '../conversations/crypto';
import {secret} from '../connectors/crypto';
import {ChatError} from '../intelligence/protocol';
import {hashState,type OAuthDiscovery,type OAuthFlow,type OAuthTokens} from './auth-oauth';
export type CredentialPin={endpoint:string;libraryRevision:number};
export type SavedCredential=CredentialPin&({kind:'bearer';access:string}|{kind:'oauth';config:OAuthDiscovery;tokens:OAuthTokens;refreshing?:true});
export type CredentialRow={pluginId:string;serverId:string;revision:number;credential:SavedCredential|null};
const q=()=>{if(!process.env.MEGAN_ACCOUNT_DATABASE_URL)throw Error('MCP authorization store unavailable.');return neon(process.env.MEGAN_ACCOUNT_DATABASE_URL)};
const identity=(p:string,s:string)=>`mcp-credential-v1:${p}:${s}`;
function decoded(row:Record<string,unknown>,account:string):CredentialRow{
 const pluginId=String(row.plugin_id),serverId=String(row.server_id),revision=Number(row.revision);if(!Number.isSafeInteger(revision)||revision<=0)throw Error('MCP authorization record unavailable.');
 const credential=row.ciphertext===null?null:JSON.parse(openConversation(String(row.ciphertext),account,identity(pluginId,serverId),revision,'snapshot',secret())) as SavedCredential;
 if(credential&&(!['bearer','oauth'].includes(credential.kind)||typeof credential.endpoint!=='string'||!Number.isSafeInteger(credential.libraryRevision)))throw Error('MCP authorization record unavailable.');return {pluginId,serverId,revision,credential};
}
export async function listCredentials(account:string):Promise<CredentialRow[]>{const sql=q();const [,rows]=await sql.transaction([sql`select set_config('megan.account_id',${account},true)`,sql`select plugin_id,server_id,revision,ciphertext from megan_private.mcp_credentials where account_id=${account}::uuid`]);return rows.map(row=>decoded(row,account));}
export async function getCredential(account:string,pluginId:string,serverId:string):Promise<CredentialRow>{const sql=q();const [,rows]=await sql.transaction([sql`select set_config('megan.account_id',${account},true)`,sql`select plugin_id,server_id,revision,ciphertext from megan_private.mcp_credentials where account_id=${account}::uuid and plugin_id=${pluginId} and server_id=${serverId}`]);return rows[0]?decoded(rows[0],account):{pluginId,serverId,revision:0,credential:null};}
/** Tombstone via ciphertext NULL; revision cannot ABA after deletion. */
export async function writeCredential(account:string,pluginId:string,serverId:string,expectedRevision:number,credential:SavedCredential|null):Promise<number>{
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=2147483646)throw new ChatError(400,'Invalid authorization revision.');const revision=expectedRevision+1,sql=q(),ciphertext=credential?sealConversation(JSON.stringify(credential),account,identity(pluginId,serverId),revision,'snapshot',secret()):null;
 const insert=expectedRevision===0?sql`INSERT INTO megan_private.mcp_credentials(account_id,plugin_id,server_id,revision,ciphertext) VALUES(${account}::uuid,${pluginId},${serverId},${revision},${ciphertext}) ON CONFLICT DO NOTHING RETURNING revision`:sql`UPDATE megan_private.mcp_credentials SET revision=${revision},ciphertext=${ciphertext},updated_at=now() WHERE account_id=${account}::uuid AND plugin_id=${pluginId} AND server_id=${serverId} AND revision=${expectedRevision} RETURNING revision`;
 const [,rows]=await sql.transaction([sql`select set_config('megan.account_id',${account},true)`,insert]);if(!rows[0])throw new ChatError(409,'MCP login changed. Refresh and review again.');return revision;
}
/** One pending authorization per verified account. A newer flow cancels the previous one. */
export async function putPending(account:string,state:string,flow:OAuthFlow){const sql=q(),hash=hashState(state),ciphertext=sealConversation(JSON.stringify(flow),account,'mcp-oauth-pending-v1:'+hash,1,'snapshot',secret());await sql.transaction([sql`select set_config('megan.account_id',${account},true)`,sql`INSERT INTO megan_private.mcp_oauth_pending(account_id,state_hash,ciphertext,expires_at) VALUES(${account}::uuid,${hash},${ciphertext},${new Date(flow.expires).toISOString()}::timestamptz) ON CONFLICT(account_id) DO UPDATE SET state_hash=EXCLUDED.state_hash,ciphertext=EXCLUDED.ciphertext,expires_at=EXCLUDED.expires_at`]);}
/** Atomic consume before token exchange; replay and wrong-account callbacks return null. */
export async function consumePending(account:string,state:string):Promise<OAuthFlow|null>{if(!/^[A-Za-z0-9_-]{43}$/.test(state))return null;const sql=q(),hash=hashState(state),[,rows]=await sql.transaction([sql`select set_config('megan.account_id',${account},true)`,sql`DELETE FROM megan_private.mcp_oauth_pending WHERE account_id=${account}::uuid AND state_hash=${hash} AND expires_at>now() RETURNING ciphertext`]);if(!rows[0])return null;return JSON.parse(openConversation(String(rows[0].ciphertext),account,'mcp-oauth-pending-v1:'+hash,1,'snapshot',secret())) as OAuthFlow;}
