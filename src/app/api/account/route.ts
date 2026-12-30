import {accountsConfigured,currentAccount} from '@/lib/accounts/auth';
import {keyStatus} from '@/lib/accounts/vault';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
export async function GET(){
  if(!accountsConfigured())return Response.json({configured:false,user:null,keys:{openrouter:false,google:false,tavily:false,cloudflare:false}},{headers});
  const account=await currentAccount();if(!account)return Response.json({configured:true,user:null,keys:{openrouter:false,google:false,tavily:false,cloudflare:false}},{headers});
  try{return Response.json({configured:true,user:{id:account.id,email:account.email},keys:await keyStatus(account.id)},{headers});}
  catch{return Response.json({configured:true,user:{id:account.id,email:account.email},keys:{openrouter:false,google:false,tavily:false,cloudflare:false},vaultAvailable:false},{headers});}
}
