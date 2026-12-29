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
