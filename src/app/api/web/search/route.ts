import {workspaceAuthorized,workspaceIsPrivate} from '@/lib/workspace-auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {webSearch} from '@/lib/web-search/provider';
import {createSearchHandler} from '@/lib/web-search/http';
export const dynamic='force-dynamic';
export const maxDuration=30;
export const POST=createSearchHandler({
 workspaceAuthorized,workspaceIsPrivate,
 getStoredSearchKey:accountId=>getAccountProviderKey('tavily',accountId),
 webSearch,
});
