import {currentAccount} from '@/lib/accounts/auth';
import {sameOrigin} from '@/lib/accounts/origin';
import {ConnectorError,googleConfigured,isConnector,isGoogle,privateHeaders,queryValue,validPAT} from '@/lib/connectors/protocol';
import {status,save,remove,read} from '@/lib/connectors/store';
import {accessToken,cookieName,startGoogle,tokenValue} from '@/lib/connectors/oauth';
import {readItems} from '@/lib/connectors/adapters';
import {discoverMcp,MCP_SERVERS} from '@/lib/connectors/mcp';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const response=(value:unknown,code=200,extra:HeadersInit={})=>Response.json(value,{status:code,headers:{...privateHeaders,...extra}});
function error(e:unknown){return e instanceof ConnectorError?response({error:e.message},e.status):response({error:'Connector operation unavailable. Check configuration or try again.'},503)}
export async function GET(){const account=await currentAccount();try{return response({signedIn:!!account,accountId:account?.id??null,googleConfigured:googleConfigured(),connected:account?await status(account.id):[],servers:MCP_SERVERS})}catch(e){return error(e)}}
export async function POST(req:Request){
 if(!sameOrigin(req,true))return response({error:'Invalid origin.'},403);
 const account=await currentAccount();if(!account)return response({error:'Sign in to use connected apps.'},401);
 try{
  const raw=await req.text();if(raw.length>4096)throw new ConnectorError(400,'Connector request too large.');const b=JSON.parse(raw);
  if(b.expectedAccountId!==account.id)throw new ConnectorError(401,'Your account changed. Refresh Connected apps and sign in again.');
  if(b.action==='mcp-discover')return response({tools:await discoverMcp(b.server)});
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
  if(b.action==='read'){
   const q=queryValue(b.query),value=await read(account.id,b.connector);
   if(!value)throw new ConnectorError(409,'Connect this app first.');
   let token:string;
   if(b.connector==='github'){const t=(value as {token?:unknown}).token;if(!validPAT(t))throw Error();token=t}
   else {if(!tokenValue(value))throw Error();token=await accessToken(value,b.connector)}
   return response({items:await readItems(b.connector,token,q)});
  }
  throw new ConnectorError(400,'Unknown connector operation.');
 }catch(e){return error(e)}
}
