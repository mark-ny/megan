import {clientMetadata} from '@/lib/external-plugins/auth-oauth';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(){try{return Response.json(clientMetadata(),{headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'}})}catch{return Response.json({error:'MCP OAuth not configured.'},{status:503,headers:{'Cache-Control':'no-store'}})}}
