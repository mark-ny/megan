import {currentAccount} from '@/lib/accounts/auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {createMediaHandlers,mediaStore} from '@/lib/automation/media';
import {secret} from '@/lib/automation/db';
export const dynamic='force-dynamic';
const handlers=createMediaHandlers({store:mediaStore,currentAccount,getKey:id=>getAccountProviderKey('openrouter',id),getSecret:secret});
export const GET=handlers.list;
export const POST=handlers.action;
