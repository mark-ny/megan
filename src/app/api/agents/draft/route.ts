import {sameOrigin} from '@/lib/accounts/origin';
import { NextResponse } from 'next/server';
import { workspaceAuthorized, workspaceIsPrivate } from '@/lib/workspace-auth';
import { modelDraft, validateDraft } from '@/lib/agents/model';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import { readBounded, ChatError } from '@/lib/intelligence/protocol';

export async function POST(req:Request) {
  if(workspaceIsPrivate() && !(await workspaceAuthorized(req))) return NextResponse.json({error:'Private workspace sign-in required.'},{status:401});
  // This route accepts only an explicit user key; no configured shared
  // provider credentials, tools, persistent history, or paid-model fallback.
  if(!req.headers.get('content-type')?.startsWith('application/json')) return NextResponse.json({error:'Expected JSON.'},{status:415});
  const origin=req.headers.get('origin');
  if(!sameOrigin(req)) return NextResponse.json({error:'Cross-origin request rejected.'},{status:403});
  let input:ReturnType<typeof validateDraft>;
  try {
    const length=Number(req.headers.get('content-length')||0);
    if(length>24000) return NextResponse.json({error:'Task context too large.'},{status:413});
    const body=await readBounded(req.body,24000);
    if(body.length>24000) return NextResponse.json({error:'Task context too large.'},{status:413});
    const decoded=JSON.parse(body);
    if(decoded?.accountId&&typeof decoded.accountId==='string'&&decoded.accountId.length<=100&&!decoded.apiKey){
      if(!sameOrigin(req,true))return NextResponse.json({error:'Account requests require same-origin access.'},{status:403});
      decoded.apiKey=await getAccountProviderKey('openrouter',decoded.accountId);
    }
    input=validateDraft(decoded);
  } catch(error) {return NextResponse.json({error:error instanceof ChatError?error.message:'Invalid task input.'},{status:error instanceof ChatError?error.status:400});}
  if(!input) return NextResponse.json({error:'A valid goal, role and explicit OpenRouter key are required.'},{status:400});
  try {
    const text=await modelDraft(input,fetch,AbortSignal.any([req.signal,AbortSignal.timeout(25000)]));
    return NextResponse.json({text,kind:'model-draft',verified:false},{headers:{'Cache-Control':'no-store'}});
  } catch(err) {
    const message=err instanceof Error && /^Free provider request failed \(HTTP \d{3}\)\.$/.test(err.message) ? err.message : 'Unable to obtain a free-model draft.';
    return NextResponse.json({error:message},{status:502,headers:{'Cache-Control':'no-store'}});
  }
}
