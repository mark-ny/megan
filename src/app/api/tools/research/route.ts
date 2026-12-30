import {workspaceAuthorized,workspaceIsPrivate} from '@/lib/workspace-auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {webSearch} from '@/lib/web-search/provider';
import {createResearchHandler} from '@/lib/tools/research';
export const dynamic='force-dynamic';export const maxDuration=70;
export const POST=createResearchHandler({workspaceAuthorized,workspaceIsPrivate,getKey:id=>getAccountProviderKey('tavily',id),search:webSearch});
