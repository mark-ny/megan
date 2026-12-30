import {currentAccount} from '@/lib/accounts/auth';
import {createManagedSandboxHandlers} from '@/lib/execution/managed-sandbox-http';
import {reserveSandbox} from '@/lib/execution/managed-sandbox-store';
import {runVercelSandbox} from '@/lib/execution/vercel-sandbox';
export const dynamic='force-dynamic';export const maxDuration=45;
const handlers=createManagedSandboxHandlers({enabled:()=>process.env.MEGAN_SANDBOX_FREE_HOBBY==='1'&&process.env.VERCEL_ENV==='production',currentAccount,reserve:reserveSandbox,run:runVercelSandbox});export const GET=handlers.GET;export const POST=handlers.POST;
