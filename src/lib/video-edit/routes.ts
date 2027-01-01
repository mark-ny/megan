import {createHmac} from 'node:crypto';
import {currentAccount, type Account} from '@/lib/accounts/auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {validProviderKey} from '@/lib/accounts/key-format';
import {sameOrigin} from '@/lib/accounts/origin';
import {workspaceAuthorized,workspaceIsPrivate} from '@/lib/workspace-auth';
import {ChatError,readBounded} from '@/lib/intelligence/protocol';
import {createEditDecision,EditDecisionError,validateEditDecisionInput,validateEditDecision} from './plan';

export const VIDEO_EDIT_LIMITS = Object.freeze({maxAssetBytes:67108864,maxReferences:3,maxDurationMs:120000});
const JSON_HEADERS = {'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const SESSION_BYTES=1024;
const PLAN_BYTES=1_900_000; // five 256 KiB JPEGs including base64 expansion and metadata
const SESSION_TTL_SECONDS=900;
const PLAN_FIELDS=['accountId','mode','brief','aspect','assets','providerConsent','visualConsent','frames','previousPlan','preview'];
class RouteError extends Error {
  constructor(public readonly status:number,message:string){super(message);}
}

type EditWorkerConfig={workerUrl:string;secret:string};
type WorkerEnvironment=Partial<Pick<NodeJS.ProcessEnv,'MEGAN_VIDEO_EDIT_WORKER_SECRET'|'MEGAN_VIDEO_EDIT_WORKER_URL'|'NODE_ENV'>>;
export function getEditWorkerConfig(env:WorkerEnvironment):EditWorkerConfig {
  const secret=env.MEGAN_VIDEO_EDIT_WORKER_SECRET;
  const raw=env.MEGAN_VIDEO_EDIT_WORKER_URL;
  const missing=()=>new RouteError(503,'Reference-led editing requires a configured private render worker.');
  if(!secret||secret.length<32||secret.trim()!==secret||!raw||raw.trim()!==raw)throw missing();
  let url:URL;
  try{url=new URL(raw);}catch{throw missing();}
  // Require canonical origin (allow a single trailing slash). Reject URL normalization tricks.
  if((raw!==url.origin&&raw!==url.origin+'/')||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw missing();
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.protocol!=='https:'&&!(env.NODE_ENV!=='production'&&url.protocol==='http:'&&loopback))throw missing();
  return {workerUrl:url.origin,secret};
}

export function makeVideoEditSession(config:EditWorkerConfig,accountId:string,origin:string,nowMs:number){
  const iat=Math.floor(nowMs/1000);
  const exp=iat+SESSION_TTL_SECONDS;
  const sub=createHmac('sha256',config.secret).update('owner:'+accountId,'utf8').digest('hex');
  const payload=Buffer.from(JSON.stringify({aud:'megan-video-edit',sub,iat,exp,origin}),'utf8').toString('base64url');
  const signature=createHmac('sha256',config.secret).update(payload,'utf8').digest('base64url');
  return {configured:true as const,workerUrl:config.workerUrl,token:payload+'.'+signature,expiresAt:exp,limits:VIDEO_EDIT_LIMITS};
}

type EditDependencies={
  env:WorkerEnvironment;
  now:()=>number;
  account:()=>Promise<Account|null>;
  key:(accountId:string)=>Promise<string|undefined>;
  checkOrigin:(req:Request,required:boolean)=>boolean;
  privateWorkspace:()=>boolean;
  authorizeWorkspace:(req:Request)=>Promise<boolean>;
  decide:typeof createEditDecision;
};
const deps:EditDependencies={
  env:process.env,now:Date.now,account:currentAccount,key:id=>getAccountProviderKey('openrouter',id),
  checkOrigin:sameOrigin,privateWorkspace:workspaceIsPrivate,authorizeWorkspace:workspaceAuthorized,decide:createEditDecision
};

function safeError(error:unknown){
  if(error instanceof ChatError&&error.status===401)error=new RouteError(401,'Your sign-in changed. Refresh Video Studio.');
  if(error instanceof RouteError)return Response.json({error:error.message},{status:error.status,headers:JSON_HEADERS});
  // The decision module validates untrusted provider output. Never echo upstream response bodies/credentials.
  if(error instanceof EditDecisionError){
    const safe:Record<number,string>={
      400:'Invalid edit plan request. Check the brief, asset observations and consent.',
      401:'Your saved OpenRouter key was not accepted. Check Connections.',
      403:'Your saved OpenRouter key cannot access the selected free model.',
      413:'Edit plan request exceeds allowed size.',
      422:'The free model did not produce a valid bounded edit decision.',
      429:'Free-model quota or rate limit reached. Try again later.',
      502:'The free model did not produce a valid bounded edit decision.',
      503:'A verified free editing model is temporarily unavailable.',
      504:'The free editing model timed out. Try again.'
    };
    const status=Object.prototype.hasOwnProperty.call(safe,error.status)?error.status:503;
    return Response.json({error:safe[status]},{status,headers:JSON_HEADERS});
  }
  return Response.json({error:'Reference-led editing is temporarily unavailable.'},{status:503,headers:JSON_HEADERS});
}

async function requestBody(req:Request,limit:number,allowed:readonly string[]){
  const type=req.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if(type!=='application/json')throw new RouteError(415,'Expected JSON.');
  const length=req.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit))throw new RouteError(413,'Edit request is too large.');
  let parsed:unknown;
  try{parsed=JSON.parse(await readBounded(req.body,limit));}
  catch(error){
    if(error instanceof ChatError&&error.status===413)throw new RouteError(413,'Edit request is too large.');
    throw new RouteError(400,'Invalid edit request JSON.');
  }
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).some(k=>!allowed.includes(k)))throw new RouteError(400,'Unexpected edit request fields.');
  return parsed as Record<string,unknown>;
}

export function createVideoEditHandlers(overrides:Partial<EditDependencies>={}){
  const d={...deps,...overrides};
  async function access(req:Request){
    if(d.privateWorkspace()&&!await d.authorizeWorkspace(req))throw new RouteError(401,'Private workspace sign-in required.');
    if(!d.checkOrigin(req,true))throw new RouteError(403,'Same-origin video edit request required.');
    const origin=req.headers.get('origin');
    // Even if the origin checker is permissive, tokens are bound to a real canonical UI origin.
    try{
      if(!origin||new URL(origin).origin!==origin||!/^https?:\/\//.test(origin))throw new Error();
    }catch{throw new RouteError(403,'Same-origin video edit request required.');}
    const account=await d.account();
    if(!account?.id||!account.email)throw new RouteError(401,'Sign in to a verified Megan account to edit videos.');
    return {account,origin:origin!};
  }
  function accountMatches(body:Record<string,unknown>,account:Account){
    if(body.accountId!==undefined&&(typeof body.accountId!=='string'||!body.accountId||body.accountId.length>120))throw new RouteError(400,'Invalid account reference.');
    if(body.accountId!==undefined&&body.accountId!==account.id)throw new RouteError(401,'Your sign-in changed. Refresh Video Studio.');
  }
  return {
    async session(req:Request){
      try {
        const {account,origin}=await access(req);
        const body=await requestBody(req,SESSION_BYTES,['accountId']);
        accountMatches(body,account);
        const config=getEditWorkerConfig(d.env);
        return Response.json(makeVideoEditSession(config,account.id,origin,d.now()),{headers:JSON_HEADERS});
      }catch(error){return safeError(error);}
    },
    async plan(req:Request){
      try {
        const {account}=await access(req);
        const body=await requestBody(req,PLAN_BYTES,PLAN_FIELDS);
        accountMatches(body,account);
        getEditWorkerConfig(d.env); // fail closed before invoking any model if editing is not configured
        const {accountId:_ignored,...input}=body;
        if(input.providerConsent!==true)throw new RouteError(400,'Confirm metadata and brief sharing with the free model provider.');
        if(Array.isArray(input.frames)&&input.frames.length>0&&input.visualConsent!==true)throw new RouteError(400,'Confirm separate consent before sharing sampled visual sheets.');
        const validated=validateEditDecisionInput(input);
        const key=await d.key(account.id);
        if(!validProviderKey('openrouter',key))throw new RouteError(400,'Save a valid personal OpenRouter key in Connections. No shared key is used.');
        const result=await d.decide(validated,key,{signal:req.signal});
        // Independently keep the response to the contract; only allow approved, source-bound plans.
        let safeResult;
        try{safeResult=validateEditDecision(result,validated);}
        catch{throw new RouteError(502,'The free model did not produce a valid bounded edit decision.');}
        return Response.json(safeResult,{headers:JSON_HEADERS});
      }catch(error){return safeError(error);}
    }
  };
}
export const videoEdit=createVideoEditHandlers();
