import {generateCloudflareImage} from '@/lib/image-studio/cloudflare';
import {createCloudflareImageHandler} from '@/lib/image-studio/cloudflare-http';
import {getAccountProviderKey} from '@/lib/accounts/vault';
export const dynamic='force-dynamic';
export const maxDuration=300;
export const POST=createCloudflareImageHandler({resolveSavedCredential:accountId=>getAccountProviderKey('cloudflare',accountId),generate:generateCloudflareImage});
