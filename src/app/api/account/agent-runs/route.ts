import {currentAccount} from '@/lib/accounts/auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {createRunHandlers,schedulerConfig} from '@/lib/automation/http';
import {runStore} from '@/lib/automation/store';
export const dynamic='force-dynamic';
export const maxDuration=60;
const handlers=createRunHandlers({currentAccount,store:runStore,getKey:account=>getAccountProviderKey('openrouter',account),schedulerEnabled:account=>{const c=schedulerConfig();return c.enabled&&c.accounts.includes(account)}});
export const GET=handlers.list;
export const POST=handlers.action;
