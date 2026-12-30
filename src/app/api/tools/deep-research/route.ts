import {workspaceAuthorized,workspaceIsPrivate} from '@/lib/workspace-auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {webSearch} from '@/lib/web-search/provider';
import {createDeepResearchHandler} from '@/lib/tools/deep-research-http';
export const dynamic='force-dynamic';export const maxDuration=120;
export const POST=createDeepResearchHandler({workspaceAuthorized,workspaceIsPrivate,getKey:(provider,id)=>getAccountProviderKey(provider,id),search:webSearch});
