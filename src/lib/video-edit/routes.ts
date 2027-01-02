import {createHmac,timingSafeEqual} from 'node:crypto';
import {currentAccount, type Account} from '@/lib/accounts/auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {validProviderKey} from '@/lib/accounts/key-format';
import {sameOrigin} from '@/lib/accounts/origin';
import {workspaceAuthorized,workspaceIsPrivate} from '@/lib/workspace-auth';
import {ChatError,readBounded} from '@/lib/intelligence/protocol';
import {createEditDecision,EditDecisionError,validateEditDecisionInput,validateEditDecision} from './plan';
import {WORKER_PROFILES,isWorkerId,isEditQuality,fitsDeclaredAssets,type WorkerId,type WorkerProfile,type DeclaredAsset} from './profiles';
import {v1Features,workerFeatures,type EditFeatures} from './features';

export const VIDEO_EDIT_LIMITS = Object.freeze({maxAssetBytes:67108864,maxReferences:3,maxDurationMs:120000});
const JSON_HEADERS = {'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const SESSION_BYTES=8192;
const PLAN_BYTES=1_900_000; // five 256 KiB JPEGs including base64 expansion and metadata
const SESSION_TTL_SECONDS=900;
const PLAN_FIELDS=['accountId','planVersion','workerId','workerToken','mode','brief','aspect','assets','providerConsent','visualConsent','frames','previousPlan','preview'];
class RouteError extends Error {
  constructor(public readonly status:number,message:string){super(message);}
}

type EditWorkerConfig={workerUrl:string;secret:string};
type WorkerEnvironment=Partial<Pick<NodeJS.ProcessEnv,'MEGAN_VIDEO_EDIT_WORKER_SECRET'|'MEGAN_VIDEO_EDIT_WORKER_URL'|'MEGAN_VIDEO_EDIT_RAILWAY_SECRET'|'MEGAN_VIDEO_EDIT_RAILWAY_URL'|'MEGAN_VIDEO_EDIT_RENDER_SECRET'|'MEGAN_VIDEO_EDIT_RENDER_URL'|'NODE_ENV'>>;
type NamedWorker=EditWorkerConfig&WorkerProfile;
export function getEditWorkerConfig(env:WorkerEnvironment):EditWorkerConfig {
  return parseWorker(env.MEGAN_VIDEO_EDIT_WORKER_URL,env.MEGAN_VIDEO_EDIT_WORKER_SECRET,env.NODE_ENV);
}
function parseWorker(raw:string|undefined,secret:string|undefined,nodeEnv:string|undefined):EditWorkerConfig {
  const missing=()=>new RouteError(503,'Reference-led editing requires a configured private render worker.');
  if(!secret||secret.length<32||secret.trim()!==secret||!raw||raw.trim()!==raw)throw missing();
  let url:URL;
  try{url=new URL(raw);}catch{throw missing();}
  // Require canonical origin (allow a single trailing slash). Reject URL normalization tricks.
  if((raw!==url.origin&&raw!==url.origin+'/')||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw missing();
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.protocol!=='https:'&&!(nodeEnv!=='production'&&url.protocol==='http:'&&loopback))throw missing();
  return {workerUrl:url.origin,secret};
}

function configuredWorkers(env:WorkerEnvironment):NamedWorker[]{
  const candidates:NamedWorker[]=[];
  for(const workerId of ['legacy','railway','render'] as const){
    const profile=WORKER_PROFILES[workerId];
    const raw=workerId==='legacy'?env.MEGAN_VIDEO_EDIT_WORKER_URL:workerId==='railway'?env.MEGAN_VIDEO_EDIT_RAILWAY_URL:env.MEGAN_VIDEO_EDIT_RENDER_URL;
    const secret=workerId==='legacy'?env.MEGAN_VIDEO_EDIT_WORKER_SECRET:workerId==='railway'?env.MEGAN_VIDEO_EDIT_RAILWAY_SECRET:env.MEGAN_VIDEO_EDIT_RENDER_SECRET;
    try{candidates.push({...parseWorker(raw,secret,env.NODE_ENV),...profile});}catch{/* unavailable, fail closed */}
  }
  // Reject every participant in a duplicate origin or shared secret, including legacy aliases.
  // Otherwise a bearer for one host may authorize the same owner on a different host.
  return candidates.filter(w=>candidates.filter(x=>x.workerUrl===w.workerUrl||x.secret===w.secret).length===1);
}

function declarations(value:unknown):DeclaredAsset[]|undefined{
  if(value===undefined)return;
  const bad=()=>new RouteError(400,'Invalid declared video metadata.');
  if(!Array.isArray(value)||value.length<2||value.length>4)throw bad();
  const assets:DeclaredAsset[]=value.map(a=>{
    if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!['role','bytes','durationMs','width','height','fps'].includes(k)))throw bad();
    const v=a as Record<string,unknown>;
    const int=(x:unknown,max:number)=>{if(typeof x!=='number'||!Number.isSafeInteger(x)||x<1||x>max)throw bad();return x;};
    if(v.role!=='source'&&v.role!=='reference')throw bad();
    const fps=v.fps===undefined?undefined:typeof v.fps==='number'&&Number.isFinite(v.fps)&&v.fps>=1&&v.fps<=120?v.fps:NaN;
    if(fps!==undefined&&!Number.isFinite(fps))throw bad();
    return {role:v.role,bytes:int(v.bytes,67108864),durationMs:int(v.durationMs,120000),width:int(v.width,4096),height:int(v.height,4096),...(fps===undefined?{}:{fps})};
  });
  if(assets.filter(a=>a.role==='source').length!==1)throw bad();
  return assets;
}
function pinnedWorker(workers:NamedWorker[],id:unknown){
  if(!isWorkerId(id))throw new RouteError(400,'Invalid editing worker.');
  const worker=workers.find(w=>w.workerId===id);
  if(!worker)throw new RouteError(503,'The selected editing worker is unavailable. Do not retry uploads on another worker.');
  return worker;
}
function legacyWorker(workers:NamedWorker[]){
  const worker=workers.find(w=>w.workerId==='legacy');
  if(!worker)throw new RouteError(503,'Reference-led editing requires a configured private render worker and pinned session.');
  return worker;
}
function pickWorker(workers:NamedWorker[],body:Record<string,unknown>,assets?:DeclaredAsset[]){
  if(body.quality!==undefined&&!isEditQuality(body.quality))throw new RouteError(400,'Invalid editing quality.');
  if(body.workerId!==undefined){
    const chosen=pinnedWorker(workers,body.workerId);
    if(body.quality!==undefined&&chosen.quality!==body.quality)throw new RouteError(400,'Selected worker does not provide that export quality.');
    if(chosen.quality==='quick'&&body.quality!=='quick')throw new RouteError(400,'Quick edit requires an explicit 360p quality selection.');
    if(assets&&!fitsDeclaredAssets(chosen,assets))throw new RouteError(400,'Declared footage exceeds the selected worker limits.');
    return chosen;
  }
  const quality=body.quality??'standard';
  const order:WorkerId[]=quality==='quick'?['render']:['railway','legacy'];
  const eligible=order.flatMap(id=>workers.filter(w=>w.workerId===id));
  if(!eligible.length)throw new RouteError(503,quality==='quick'?'Quick 360p editing is not configured.':'Standard 720p editing is not configured.');
  const chosen=eligible.find(w=>!assets||fitsDeclaredAssets(w,assets));
  if(!chosen)throw new RouteError(400,'Declared footage exceeds available worker limits.');
  return chosen;
}
function checkWorkerToken(token:unknown,worker:NamedWorker,accountId:string,origin:string,nowMs:number,renewal=false){
  const invalid=()=>new RouteError(401,'Worker session is invalid or expired. Renew the same worker session.');
  if(typeof token!=='string'||token.length>2048||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw invalid();
  const [payload,sig]=token.split('.');
  try{
    const received=Buffer.from(sig,'base64url');
    const expected=createHmac('sha256',worker.secret).update(payload,'utf8').digest();
    if(received.length!==expected.length||received.toString('base64url')!==sig||!timingSafeEqual(received,expected))throw invalid();
    const decoded=Buffer.from(payload,'base64url');
    if(decoded.toString('base64url')!==payload)throw invalid();
    const claims=JSON.parse(decoded.toString('utf8'));
    if(!claims||typeof claims!=='object'||Array.isArray(claims)||Object.keys(claims).sort().join(',')!=='aud,exp,iat,origin,sub')throw invalid();
    const sub=createHmac('sha256',worker.secret).update('owner:'+accountId,'utf8').digest('hex');
    const now=Math.floor(nowMs/1000);
    if(claims.aud!=='megan-video-edit'||claims.origin!==origin||claims.sub!==sub||!Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||
      claims.iat>now+5||claims.exp<=claims.iat||claims.exp>claims.iat+SESSION_TTL_SECONDS||
      (renewal?now>claims.exp+worker.limits.ttlSeconds:now>=claims.exp))throw invalid();
  }catch{throw invalid();}
}
async function checkWorkerProfile(worker:NamedWorker,token:string,origin:string,fetcher:typeof fetch,requestSignal:AbortSignal,activePlan=false):Promise<EditFeatures>{
  if(worker.workerId==='legacy')return v1Features();
  const unavailable=()=>new RouteError(503,'Selected editing worker is unavailable or not running the expected capacity profile. Retry only this worker.');
  try{
    const response=await fetcher(worker.workerUrl+'/v1/capabilities',{method:'GET',headers:{Authorization:'Bearer '+token,Origin:origin},cache:'no-store',redirect:'error',signal:AbortSignal.any([requestSignal,AbortSignal.timeout(worker.workerId==='render'?(activePlan?60000:90000):45000)])});
    if(!response.ok)throw unavailable();
    const result=JSON.parse(await readBounded(response.body,8000));
    const actual=result?.limits;
    const {ttlSeconds,...expected}=worker.limits;
    if(!actual||actual.profile!==worker.profile||actual.retentionSeconds!==ttlSeconds||actual.maxGlobalJobs!==1||
      actual.ephemeral!==(worker.workerId==='render')||Object.entries(expected).some(([key,value])=>actual[key]!==value))throw unavailable();
    return workerFeatures(result?.features,worker);
  }catch{throw unavailable();}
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
  workerFetch:typeof fetch;
};
const deps:EditDependencies={
  env:process.env,now:Date.now,account:currentAccount,key:id=>getAccountProviderKey('openrouter',id),
  checkOrigin:sameOrigin,privateWorkspace:workspaceIsPrivate,authorizeWorkspace:workspaceAuthorized,decide:createEditDecision,workerFetch:fetch
};

function safeError(error:unknown){
  if(error instanceof ChatError&&error.status===401)error=new RouteError(401,'Your sign-in changed. Refresh Video Studio.');
  if(error instanceof RouteError)return Response.json({error:error.message},{status:error.status,headers:JSON_HEADERS});
  // The decision module validates untrusted provider output. Never echo upstream response bodies/credentials.
  if(error instanceof EditDecisionError){
    const safe:Record<number,string>={
      400:'Invalid edit plan request. Check the brief, asset observations and consent.',
      401:'Your saved OpenRouter key was not accepted. Check Connections.',
      403:'OpenRouter requires account authorization or credit. No paid model was called; check Connections or retry later.',
      413:'Edit plan request exceeds allowed size.',
      422:'The free model did not produce a valid bounded edit decision.',
      429:'Free-model quota or rate limit reached. Retry using the existing analysis when quota resets.',
      502:'No verified free editing model produced a valid timeline. Retry without reuploading.',
      503:'Verified free editing models are temporarily unavailable. Retry without reuploading; no paid fallback was used.',
      504:'Free editing models timed out. Retry using the existing analysis.'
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
    async capabilities(req:Request){
      try {
        const {account}=await access(req);
        const body=await requestBody(req,1024,['accountId']);
        accountMatches(body,account);
        const workers=configuredWorkers(d.env);
        return Response.json({configured:workers.length>0,workers:Object.values(WORKER_PROFILES).map(profile=>({...profile,available:workers.some(w=>w.workerId===profile.workerId)})),defaultQuality:'standard'},{headers:JSON_HEADERS});
      }catch(error){return safeError(error);}
    },
    async session(req:Request){
      try {
        const {account,origin}=await access(req);
        const body=await requestBody(req,SESSION_BYTES,['accountId','quality','workerId','assets','workerToken']);
        accountMatches(body,account);
        const assets=declarations(body.assets);
        const config=pickWorker(configuredWorkers(d.env),body,assets);
        if(body.workerToken!==undefined){
          if(body.workerId===undefined)throw new RouteError(400,'Renewals require the original worker identifier.');
          checkWorkerToken(body.workerToken,config,account.id,origin,d.now(),true);
        }else if(config.quality==='quick'&&!assets){
          throw new RouteError(400,'Quick 360p editing requires declared footage dimensions, duration and file sizes.');
        }
        const session=makeVideoEditSession(config,account.id,origin,d.now());
        const features=await checkWorkerProfile(config,session.token,origin,d.workerFetch,req.signal);
        // Original legacy clients retain the exact prior session shape.
        const legacyShape=config.workerId==='legacy'&&body.workerId===undefined&&body.quality===undefined&&body.assets===undefined;
        return Response.json(legacyShape?{...session,features}:{...session,workerId:config.workerId,profile:config.profile,quality:config.quality,limits:config.limits,features},{headers:JSON_HEADERS});
      }catch(error){return safeError(error);}
    },
    async plan(req:Request){
      try {
        const {account,origin}=await access(req);
        const body=await requestBody(req,PLAN_BYTES,PLAN_FIELDS);
        accountMatches(body,account);
        const workers=configuredWorkers(d.env);
        const config=body.workerId===undefined?legacyWorker(workers):pinnedWorker(workers,body.workerId);
        if(config.workerId!=='legacy'||body.workerToken!==undefined)checkWorkerToken(body.workerToken,config,account.id,origin,d.now());
        const profile=config.workerId==='legacy'?undefined:WORKER_PROFILES[config.workerId];
        const {accountId:_ignored,workerId:_worker,workerToken:_token,...input}=body;
        if(input.providerConsent!==true)throw new RouteError(400,'Confirm metadata and brief sharing with the free model provider.');
        if(Array.isArray(input.frames)&&input.frames.length>0&&input.visualConsent!==true)throw new RouteError(400,'Confirm separate consent before sharing sampled visual sheets.');
        if(input.planVersion!==undefined&&input.planVersion!==1&&input.planVersion!==2)throw new RouteError(400,'Unsupported editing plan version.');
        let features:EditFeatures|undefined;
        if(input.planVersion===2){
          if(config.workerId==='legacy')throw new RouteError(409,'Professional v2 is not available on this worker. Select v1 explicitly or start a new supported edit.');
          // Validate shape and bounds before contacting the active pinned worker; no raw client features.
          validateEditDecisionInput(input,profile,{editPlanVersions:[1,2],captions:true,speedRamps:config.workerId==='railway',beatHints:true});
          features=await checkWorkerProfile(config,body.workerToken as string,origin,d.workerFetch,req.signal,true);
          if(!features.editPlanVersions.includes(2)||!features.captions)throw new RouteError(409,'Professional v2 is not available on this worker. Select v1 explicitly or start a new supported edit.');
        }
        const validated=validateEditDecisionInput(input,profile,features);
        const key=await d.key(account.id);
        if(!validProviderKey('openrouter',key))throw new RouteError(400,'Save a valid personal OpenRouter key in Connections. No shared key is used.');
        const result=await d.decide(validated,key,{signal:req.signal,profile,features});
        // Independently keep the response to the contract; only allow approved, source-bound plans.
        let safeResult;
        try{safeResult=validateEditDecision(result,validated,profile,features);}
        catch{throw new RouteError(502,'The free model did not produce a valid bounded edit decision.');}
        return Response.json(safeResult,{headers:JSON_HEADERS});
      }catch(error){return safeError(error);}
    }
  };
}
export const videoEdit=createVideoEditHandlers();
