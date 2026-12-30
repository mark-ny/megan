import {sameOrigin} from '../accounts/origin';
import {readBounded,ChatError} from '../intelligence/protocol';
import {prepareSandboxPlan,SANDBOX_LIMITS,type SandboxPlan} from './sandbox';
export const SANDBOX_DAILY={account:3,global:8} as const;
export type ManagedResult={stdout:string;stderr:string;exitCode:number|null;truncated:boolean};
export type SandboxDeps={enabled:()=>boolean;currentAccount:()=>Promise<{id:string}|null>;reserve:(id:string)=>Promise<boolean>;run:(plan:SandboxPlan,signal:AbortSignal)=>Promise<ManagedResult>};
const headers={'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff'};
export function createManagedSandboxHandlers(d:SandboxDeps){
 const fail=(error:string,status:number)=>Response.json({error},{headers,status});
 return {GET:async()=>{if(!d.enabled())return Response.json({enabled:false},{headers});const a=await d.currentAccount();return Response.json({enabled:true,accountId:a?.id??null,limits:SANDBOX_DAILY},{headers});},POST:async(req:Request)=>{
 if(!sameOrigin(req,true))return fail('Cross-origin request rejected.',403);
 if(!d.enabled())return fail('Managed sandbox is not enabled on a verified free Hobby deployment.',503);
 if(!req.headers.get('content-type')?.startsWith('application/json'))return fail('Expected JSON.',415);
 const account=await d.currentAccount();if(!account)return fail('Verified sign-in required.',401);
 try{const b=JSON.parse(await readBounded(req.body,100_000));if(!b||Array.isArray(b)||Object.keys(b).some(k=>!['accountId','runtime','source','digest','consent'].includes(k))||b.accountId!==account.id||b.consent!==true||!['python','javascript'].includes(b.runtime)||typeof b.source!=='string'||!b.source.trim()||new TextEncoder().encode(b.source).byteLength>SANDBOX_LIMITS.sourceBytes||typeof b.digest!=='string'||!/^[a-f0-9]{64}$/.test(b.digest))return fail('Confirm this exact code and runtime using your verified account.',400);
 if(/(?:tvly-[A-Za-z0-9_-]{15,250}|sk-or-v1-[A-Za-z0-9_-]{24,200}|AIza[A-Za-z0-9_-]{20,100}|AQ\.[A-Za-z0-9._~+/-]{16,509}={0,2}|sk-[A-Za-z0-9_-]{24,200}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(b.source))return fail('Possible credential detected. Remove secrets from source before execution.',400);
 const plan=await prepareSandboxPlan(b.runtime,b.source);if(plan.digest!==b.digest)return fail('Code changed; review and confirm again.',409);
 if(!await d.reserve(account.id))return fail('Daily sandbox allowance exhausted. No run started.',429);
 if(req.signal.aborted)return fail('Run cancelled before starting.',409);
 const output=await d.run(plan,AbortSignal.any([req.signal,AbortSignal.timeout(35_000)]));
 if(typeof output.stdout!=='string'||typeof output.stderr!=='string'||typeof output.truncated!=='boolean'||(output.exitCode!==null&&!Number.isInteger(output.exitCode))||new TextEncoder().encode(output.stdout+output.stderr).byteLength>SANDBOX_LIMITS.outputBytes)throw Error('Invalid adapter output.');
 return Response.json(output,{headers});
 }catch(e){return fail(e instanceof ChatError?e.message:req.signal.aborted?'Run cancelled. Attempt counts toward daily allowance.':'Sandbox unavailable, timed out or stopped. No paid fallback was attempted.',e instanceof ChatError?e.status:502);}
 }};
}
