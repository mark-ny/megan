import {clientMetadata,externalPluginPath} from './auth-oauth';
type Handler=(req:Request)=>Promise<Response>;
type Dependencies={library:{GET:Handler;POST:Handler;PUT:Handler};authorization:{GET:Handler;POST:Handler;CALLBACK:Handler};importPreview:Handler;metadata?:()=>ReturnType<typeof clientMetadata>};
const reject=(status=400)=>Response.json({error:'Invalid MCP API operation.'},{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
/** One existing serverless handler. Method + exact query shape separates public metadata, OAuth callback and account actions. */
export function dispatchExternalPluginAPI(deps:Dependencies){
 return async(req:Request):Promise<Response>=>{
  const url=new URL(req.url),query=url.searchParams,method=req.method;
  if(url.pathname!==externalPluginPath)return reject(404);
  const params=[...query.keys()];if(new Set(params).size!==params.length)return reject();
  if(!params.length&&method==='GET'){
   // The CIMD identifier intentionally has no query; it is a stable public JSON document.
   try{return Response.json((deps.metadata??clientMetadata)(),{headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'}})}catch{return Response.json({error:'MCP OAuth not configured.'},{status:503,headers:{'Cache-Control':'no-store'}})}
  }
  const operation=query.get('operation');
  if(operation==='oauth-callback'){
   if(method!=='GET'||params.some(k=>!['operation','state','iss','code','error','error_description','error_uri','session_state','scope'].includes(k))||!query.has('state')||!query.has('iss')||query.has('code')===query.has('error'))return reject();
   return deps.authorization.CALLBACK(req);
  }
  // All account operations remain subject to the original account scope and same-origin checks.
  if(!query.get('accountId')||params.some(k=>!['operation','accountId'].includes(k)))return reject();
  if(operation==='auth')return method==='GET'?deps.authorization.GET(req):method==='POST'?deps.authorization.POST(req):reject(405);
  if(operation==='import-preview')return method==='POST'?deps.importPreview(req):reject(405);
  if(operation!==null)return reject();
  if(method==='GET'||method==='POST'||method==='PUT')return deps.library[method](req);
  return reject(405);
 };
}
