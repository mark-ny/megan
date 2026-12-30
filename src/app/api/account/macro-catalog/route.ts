import {currentAccount} from '@/lib/accounts/auth';
import {sameOrigin} from '@/lib/accounts/origin';
import {parseCatalog} from '@/lib/execution/catalog';
import {readBounded} from '@/lib/intelligence/protocol';
import {createHash} from 'node:crypto';
import {parseSkill} from '@/lib/skills/format';
export const dynamic='force-dynamic';
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
export async function GET(req:Request){
 if(!sameOrigin(req)||req.headers.get('sec-fetch-site')==='cross-site')return reply({error:'Cross-origin request rejected.'},403);
 const account=await currentAccount();if(!account||!process.env.MEGAN_MACRO_ACCOUNT_ID||account.id!==process.env.MEGAN_MACRO_ACCOUNT_ID)return reply({error:'Private Macro catalog is available only to the authorized owner.'},403);
 const url=new URL(req.url);if(url.searchParams.get('accountId')!==account.id)return reply({error:'Your account changed.'},409);
 const token=process.env.MEGAN_MACRO_GITHUB_TOKEN;let catalog;
 try{catalog=parseCatalog(process.env.MEGAN_MACRO_CATALOG_JSON||'')}catch{return reply({error:'Pinned catalog is not configured. Import the full private skill pack instead.'},503)}
 const entry=url.searchParams.get('entry');if(entry===null)return reply({catalog,inspectionEnabled:Boolean(token)});
 const item=catalog.entries.find(x=>x.name===entry);
 if(!item||url.searchParams.get('commit')!==catalog.commit||url.searchParams.get('blob')!==item.blob)return reply({error:'Catalog changed. Refresh and review this version.'},409);
 if(!token)return reply({error:'Read-only GitHub connection not configured.'},503);
 try{
  const response=await fetch('https://api.github.com/repos/'+catalog.repository+'/git/blobs/'+item.blob,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('fetch');
  const content=await readBounded(response.body,100_000),bytes=Buffer.from(content,'utf8');
  const hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  if(hash!==item.blob)throw Error('hash');
  const skill=parseSkill(content,item.name+'.md');
  // A version-qualified name prevents silently overwriting the existing skill.
  const name=item.name.slice(0,46)+'-macro-'+item.blob.slice(0,10);
  const description=('Macro '+catalog.commit+' / blob '+item.blob+' · '+skill.description).slice(0,500);
  return reply({skill:{...skill,name,slug:name,description},commit:catalog.commit,blob:item.blob});
 }catch{return reply({error:'Pinned skill unavailable, exceeds import limit or failed integrity verification.'},502)}
}
