import {sameOrigin} from '../accounts/origin';
import {workspaceAuthorized,workspaceIsPrivate} from '../workspace-auth';
import {ChatError,readBounded} from '../intelligence/protocol';
export const imageHeaders={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Vary':'Cookie'};
export function imageError(e:unknown){
 const error=e instanceof ChatError?e:new ChatError(502,'Image request unavailable. Check provider activity before repeating a submitted generation.');
 return Response.json({error:error.message},{status:error.status,headers:imageHeaders});
}
export async function authorizeImage(req:Request,mutating:boolean){
 if(workspaceIsPrivate()&&!await workspaceAuthorized(req))throw new ChatError(401,'Private workspace sign-in required.');
 if(!sameOrigin(req,mutating))throw new ChatError(403,'Cross-origin image requests are not allowed.');
}
export async function imageJson(req:Request){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ChatError(415,'JSON requests only.');
 if(Number(req.headers.get('content-length')||0)>16_000)throw new ChatError(413,'Image input exceeds the request limit.');
 let raw:unknown;
 try{raw=JSON.parse(await readBounded(req.body,16_000))}catch(e){if(e instanceof ChatError)throw e;throw new ChatError(400,'Invalid JSON request.')}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new ChatError(400,'Invalid JSON request.');
 return raw as Record<string,unknown>;
}
