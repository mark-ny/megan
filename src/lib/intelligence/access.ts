import { ChatError, type Provider } from './protocol';

export interface ChatAccess { mode: 'owner' | 'byok'; key: string; canSave: boolean }

/** An authenticated future account must not be treated as the legacy workspace owner. */
export function resolveChatAccess(input: {
  owner: boolean; privateWorkspace: boolean; provider: Provider; suppliedKey?: string;
  ownerKey?: string; databaseConfigured: boolean;
}): ChatAccess {
  if (input.privateWorkspace && !input.owner) throw new ChatError(401, 'Private workspace sign-in required.');
  const key = input.suppliedKey?.trim() || (input.owner ? input.ownerKey?.trim() : '');
  if (!key) throw new ChatError(401, 'Connect an API key for the selected provider in Connections.');
  if (/[\r\n]/.test(key)) throw new ChatError(400, 'Invalid API key format.');
  return { mode: input.owner ? 'owner' : 'byok', key, canSave: input.owner && input.databaseConfigured };
}

/** Claimed account ID is an authorization boundary even for BYOK session
 * keys or legacy Basic credentials. A stale tab must not send its former
 * owner's task through a new account session. Anonymous BYOK stays allowed. */
export async function assertAccountScope(accountId:string|undefined,currentAccount:()=>Promise<{id:string}|null>){
 if(!accountId)return;
 const account=await currentAccount();
 if(!account)throw new ChatError(401,'Sign in to continue this account conversation.');
 if(account.id!==accountId)throw new ChatError(409,'Your sign-in changed. Refresh Megan before sending private context.');
}
