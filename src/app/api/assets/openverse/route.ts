import {currentAccount} from '@/lib/accounts/auth';
import {sameOrigin} from '@/lib/accounts/origin';
import {createAssetHandler,createAssetLimiter} from '@/lib/openverse/http';
import {createPreviewLimiter,retrievePreview} from '@/lib/openverse/transfer';
import {searchOpenverse} from '@/lib/openverse/search';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=20;
export const POST=createAssetHandler({account:currentAccount,checkOrigin:sameOrigin,allow:createAssetLimiter(),search:searchOpenverse,allowPreview:createPreviewLimiter(),preview:retrievePreview});
