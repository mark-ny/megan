import {sameOrigin} from '@/lib/accounts/origin';
import {getAccountAuth} from '@/lib/accounts/auth';
export const dynamic='force-dynamic';
const allowed=new Set(['sign-in/email-otp','sign-out','get-session','email-otp/send-verification-otp']);
async function dispatch(req:Request,context:{params:Promise<{path:string[]}>}) {
  const path=(await context.params).path.join('/');
  const auth=getAccountAuth();if(!auth)return Response.json({error:'Accounts are not configured.'},{status:503,headers:{'Cache-Control':'no-store'}});
  if(!allowed.has(path))return Response.json({error:'Not found.'},{status:404,headers:{'Cache-Control':'no-store'}});
  if(req.method==='POST'&&!sameOrigin(req,true))return Response.json({error:'Cross-origin request rejected.'},{status:403});
  if(Number(req.headers.get('content-length')||0)>10000)return Response.json({error:'Request too large.'},{status:413});
  const handlers=auth.handler();
  return req.method==='GET'?handlers.GET(req,context):handlers.POST(req,context);
}
export const GET=dispatch;
export const POST=dispatch;
