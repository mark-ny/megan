import {currentAccount} from '@/lib/accounts/auth';
import {checkState,cookieName,exchange} from '@/lib/connectors/oauth';
import {save} from '@/lib/connectors/store';
import {privateHeaders} from '@/lib/connectors/protocol';
export const runtime='nodejs';
export const dynamic='force-dynamic';
function finish(result:string){return new Response(null,{status:303,headers:{...privateHeaders,Location:'/connectors?result='+result,'Set-Cookie':cookieName+'=; Path=/api/connectors/oauth/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0'}})}
export async function GET(req:Request){try{const account=await currentAccount();if(!account)return finish('signin');const u=new URL(req.url);if(u.searchParams.get('error'))return finish('denied');const cookie=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);if(!cookie)return finish('expired');const state=checkState(cookie,account.id,u.searchParams.get('state')||'');const token=await exchange(u.searchParams.get('code')||'',state);await save(account.id,state.connector,token);return finish('connected')}catch{return finish('failed')}}
