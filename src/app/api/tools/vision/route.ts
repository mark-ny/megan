import {workspaceAuthorized,workspaceIsPrivate} from '@/lib/workspace-auth';
import {getAccountProviderKey} from '@/lib/accounts/vault';
import {createVisionHandlers,liveVisionCatalog,analyzeImage} from '@/lib/tools/vision';
export const dynamic='force-dynamic';export const maxDuration=95;
const h=createVisionHandlers({workspaceAuthorized,workspaceIsPrivate,getKey:id=>getAccountProviderKey('openrouter',id),catalog:liveVisionCatalog,analyze:analyzeImage});export const GET=h.GET;export const POST=h.POST;
