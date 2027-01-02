import {currentAccount} from '@/lib/accounts/auth';
import {readBounded,ChatError} from '@/lib/intelligence/protocol';
import {sameOrigin} from '@/lib/accounts/origin';
import {ConnectorError,googleConfigured,isConnector,isGoogle,privateHeaders,queryValue,validPAT} from '@/lib/connectors/protocol';
import {status,save,remove,read} from '@/lib/connectors/store';
import {accessToken,cookieName,startGoogle,tokenValue} from '@/lib/connectors/oauth';
import {readItems} from '@/lib/connectors/adapters';
import {driveSaveAccess,testDriveSaveAccess} from '@/lib/connectors/drive-save';
import {discoverMcp,callDocsMcp,MCP_SERVERS} from '@/lib/connectors/mcp';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const response=(value:unknown,code=200,extra:HeadersInit={})=>Response.json(value,{status:code,headers:{...privateHeaders,...extra}});
function error(e:unknown){return (e instanceof ConnectorError||e instanceof ChatError)?response({error:e.message},e.status):response({error:'Connector operation unavailable. Check configuration or try again.'},503)}
export async function GET(){const account=await currentAccount();try{const connections=account?await status(account.id):[];return response({signedIn:!!account,accountId:account?.id??null,googleConfigured:googleConfigured(),connected:connections.filter(c=>c!=='google-drive-save'),driveSaveConnected:connections.includes('google-drive-save'),servers:MCP_SERVERS})}catch(e){return error(e)}}
export async function POST(req:Request){
 if(!sameOrigin(req,true))return response({error:'Invalid origin.'},403);
 const account=await currentAccount();if(!account)return response({error:'Sign in to use connected apps.'},401);
 try{
  if(Number(req.headers.get('content-length')||0)>4096)throw new ConnectorError(413,'Connector request too large.');
  const raw=await readBounded(req.body,4096);let b;try{b=JSON.parse(raw)}catch{throw new ConnectorError(400,'Invalid connector request.')};
  if(!b||typeof b!=='object'||Array.isArray(b))throw new ConnectorError(400,'Invalid connector request.');
  if(b.expectedAccountId!==account.id)throw new ConnectorError(401,'Your account changed. Refresh Connected apps and sign in again.');
  if(b.action==='mcp-discover')return response({tools:await discoverMcp(b.server)});
  if(b.action==='mcp-call'){if(b.approved!==true)throw new ConnectorError(403,'Review and approve this public read first.');return response({document:await callDocsMcp(b.server,b.tool,b.query)});}
  if(!isConnector(b.connector))throw new ConnectorError(400,'Unknown connector.');
  if(b.action==='connect-google'&&isGoogle(b.connector)){
   const result=startGoogle(account.id,b.connector);
   return response({authorizationUrl:result.url},200,{'Set-Cookie':cookieName+'='+result.cookie+'; Path=/api/connectors/oauth/callback; HttpOnly; SameSite=Lax; Secure; Max-Age=600'});
  }
  if(b.action==='connect-github'&&b.connector==='github'){
   if(!validPAT(b.token)||b.readOnlyConfirmed!==true)throw new ConnectorError(400,'Use a fine-grained GitHub token with selected repositories and read-only Metadata permission.');
   await save(account.id,b.connector,{token:b.token});return response({saved:true});
  }
  if(b.action==='disconnect'){await remove(account.id,b.connector);return response({disconnected:true});}
  if(b.action==='test-drive-save'&&b.connector==='google-drive-save'){
   if(!googleConfigured())throw new ConnectorError(503,'Google Drive Save is not configured.');
   const value=await read(account.id,'google-drive-save');
   if(!tokenValue(value))throw new ConnectorError(409,'Connect Google Drive Save first.');
   return response(await testDriveSaveAccess(await driveSaveAccess(value)));
  }
  if(b.action==='read'||b.action==='tool-read'||b.action==='test'){
   if(b.connector==='google-drive-save')throw new ConnectorError(400,'Drive save authorization is not a read tool.');
   if(b.action==='tool-read'&&b.approved!==true)throw new ConnectorError(403,'Review and approve this connector read first.');
   const q=queryValue(b.action==='test'?'':b.query),value=await read(account.id,b.connector);
   if(!value)throw new ConnectorError(409,'Connect this app first.');
   let token:string;
   if(b.connector==='github'){const t=(value as {token?:unknown}).token;if(!validPAT(t))throw Error();token=t}
   else {if(!tokenValue(value))throw Error();token=await accessToken(value,b.connector)}
   const items=await readItems(b.connector,token,q);return response(b.action==='test'?{tested:true}:({items}));
  }
  throw new ConnectorError(400,'Unknown connector operation.');
 }catch(e){return error(e)}
}
