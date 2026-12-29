import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { workspaceAuthorized } from '@/lib/workspace-auth';
import { parseCatalog } from '@/lib/execution/catalog';
import { readBounded } from '@/lib/intelligence/protocol';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','Vary':'Authorization','X-Content-Type-Options':'nosniff'};
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers});
export async function GET(req:Request) {
  if(!await workspaceAuthorized(req))return reply({error:'Private owner workspace required.'},401);
  const origin=req.headers.get('origin');
  if (origin && origin!==new URL(req.url).origin || req.headers.get('sec-fetch-site')==='cross-site') return reply({error:'Cross-origin requests not allowed.'},403);
  let catalog;
  try{ catalog=parseCatalog(process.env.MEGAN_MACRO_CATALOG_JSON||''); }
  catch{return reply({error:'Private catalog not configured. Import the verified catalog locally.'},503);}
  const name=new URL(req.url).searchParams.get('inspect');
  const token=process.env.MEGAN_MACRO_GITHUB_TOKEN;
  if(name===null)return reply({catalog,inspectionEnabled:!!token});
  // Only exact catalog entries at an immutable pin can be inspected; never run instructions.
  const entry=catalog.entries.find(e=>e.name===name);
  if(!entry)return reply({error:'Unknown catalog skill.'},404);
  if(!token)return reply({error:'Read-only GitHub connection not configured.'},503);
  try{
    const response=await fetch('https://api.github.com/repos/'+catalog.repository+'/git/blobs/'+entry.blob,{
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28'},
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)
    });
    // Raw media is not assumed: require byte-identical Git blob hash.
    if(!response.ok)throw Error('fetch');
    const content=await readBounded(response.body,96_000);
    const bytes=Buffer.from(content,'utf8');
    const hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    if(hash!==entry.blob)throw Error('integrity');
    return reply({name:entry.name,content,blob:entry.blob});
  }catch{return reply({error:'Pinned instructions unavailable or integrity check failed.'},502);}
}
