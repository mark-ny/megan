import {currentAccount} from '@/lib/accounts/auth';
import {sameOrigin} from '@/lib/accounts/origin';
import {readBounded} from '@/lib/intelligence/protocol';
import {normalizeSkill,validSlug} from '@/lib/skills/format';
import {deleteSkill,listSkills,readSkill,saveSkill} from '@/lib/skills/store';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
async function identity(req:Request,write=false){if(!sameOrigin(req,write)||req.headers.get('sec-fetch-site')==='cross-site')return {error:reply({error:'Cross-origin request rejected.'},403)};const account=await currentAccount();if(!account)return {error:reply({error:'Sign in to save or use your skills.'},401)};if(new URL(req.url).searchParams.get('accountId')!==account.id)return {error:reply({error:'Your sign-in changed. Refresh Megan.'},409)};return {account};}
export async function GET(req:Request){const auth=await identity(req);if(!auth.account)return auth.error!;const slug=new URL(req.url).searchParams.get('slug');
 try{if(slug===null)return reply({skills:await listSkills(auth.account.id)});if(!validSlug(slug))return reply({error:'Invalid skill name.'},400);const skill=await readSkill(auth.account.id,slug);return skill?reply({skill}):reply({error:'Skill not found.'},404)}catch{return reply({error:'Skill storage is temporarily unavailable.'},503)}}
export async function POST(req:Request){const auth=await identity(req,true);if(!auth.account)return auth.error!;if(!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Expected JSON.'},415);
 let body:Record<string,unknown>,skill;try{body=JSON.parse(await readBounded(req.body,150000));if(!body||typeof body!=='object'||Array.isArray(body)||typeof body.replace!=='boolean')throw Error('Invalid skill request.');skill=normalizeSkill(body.skill)}catch(e){return reply({error:e instanceof Error?e.message:'Invalid skill.'},400)}
 try{if(!await saveSkill(auth.account.id,skill,body.replace===true))return reply({error:'Skill already exists, was removed, or your library is full. Refresh and review.'},409);return reply({skills:await listSkills(auth.account.id)},201)}catch{return reply({error:'Could not save your skill. No other skill was changed.'},503)}}
export async function DELETE(req:Request){const auth=await identity(req,true);if(!auth.account)return auth.error!;const slug=new URL(req.url).searchParams.get('slug');if(!validSlug(slug))return reply({error:'Invalid skill name.'},400);try{return await deleteSkill(auth.account.id,slug)?reply({skills:await listSkills(auth.account.id)}):reply({error:'Skill not found.'},404)}catch{return reply({error:'Could not delete the skill.'},503)}}
