# Private account conversation sync

Authenticated conversation history is independent of provider requests. Save a snapshot when a user submits a prompt and after the response completes, stops, or fails; do not send per-token writes. The account sign-in determines access, not a URL account hint. Guest chat messages remain in the existing tab session, but reference attachment content and submitted clarification answers remain active-tab memory only. On restore, existing guest snapshots are sanitized and affected turns are marked unavailable for recovery; the original answer stays visible. The legacy private owner's database remains separate. Never copy guest content or legacy conversations into an account automatically.

## API

All requests use `?accountId=<current verified account id>`. Writes require a same-origin request and JSON. Responses, including errors, use private/no-store. The account ID is only an expected-session check, not authority.

- GET `/api/account/conversations`: `{conversations:[{id,title,modelId,messageCount,revision,updatedAt}]}`, newest first.
- GET `/api/account/conversations/{id}`: `{conversation:summary,messages,systemPrompt}`; missing/deleted is 404.
- PUT `/api/account/conversations/{id}`: `{expectedRevision,title,modelId,systemPrompt,messages}`; 0 creates, then each successful write returns `{conversation:summary}` with a positive new revision.
- DELETE `/api/account/conversations/{id}`: `{expectedRevision}`; returns `{deleted:true,revision}`. A revision-zero delete may reserve a tombstone when a create has not yet committed. A stale create/update cannot resurrect a tombstoned conversation.

Use returned revisions only; serialize writes per conversation. 409 means session changed, stale revision, or deleted. Refresh/review before editing: no automatic last-writer-wins overwrite. A lost network response may have committed, so reload the server snapshot before retry. 413 is the snapshot size limit, 507 is storage quota, 503 is unavailable: keep local unsaved content visible, let users retry or export manually. Do not claim a save if the API failed. Local account-specific state must be cleared on account changes or sign-out.

Message fields: `id,role,content,provider?,modelId?,modelName?,latency?,error?,interruption?,truncated?`; exact visible prompts and answers are retained, including incomplete and auto-continued answers beyond 60k characters, under a 1.5 MB UTF-8 JSON snapshot limit and 2,000 messages per conversation. 200 active conversations, 50 MB combined plaintext snapshot quota, and 5,000 records (including permanent tombstones) per account. The ID quota is a hard safety bound; support may increase it in a reviewed future migration. Metadata limits reject instead of truncating. Provider API keys, connection settings and authorization fields are not accepted. A recognizable key pasted into conversation text is rejected rather than silently stored or modified; pattern checks do not guarantee detection of all secrets, so never paste credentials in chat.

## Deployment

Apply additive migration `migrations/003_account_conversations.sql` only to the dedicated accounts database using an administrator, after 001 and 002. Validate first using a disposable database branch and restricted runtime role. Do not use the legacy DATABASE_URL. The existing vault secret must remain stable; a domain-separated HMAC-derived AES-256-GCM key encrypts both summaries and snapshots, binding account, conversation ID, revision and payload kind via authenticated data. Secrets stay server-only. RLS is forced; the restricted role receives SELECT/INSERT/UPDATE, not DELETE. Identity is set with transaction-local set_config, and account advisory locks serialize quota/CAS checks. Deleted records retain ID, revision and timestamps until account deletion; both ciphertexts are nulled.

Unit tests run `node --import tsx --test tests/account-conversations.test.ts`. HTTP tests use fixture dependencies; live RLS testing still requires an isolated PostgreSQL branch. No real account or production database is used in the unit tests.

For isolated database verification, set `MEGAN_HISTORY_DISPOSABLE_TEST=1`, the restricted disposable branch database URL, and two **synthetic** `MEGAN_TEST_ACCOUNT_A/B` managed-auth fixture UUIDs. Run `node --import tsx tests/account-conversations-live.mjs`. It verifies real encryption-at-rest, forced RLS, denied unauthorized inserts/hard deletes, no auth-directory access, simultaneous revision conflicts, exact long-message round trip and persistent tombstones. The test leaves only fixture tombstones; discard its disposable database branch afterward. Never run it against production.

## Workspace integration
Signed-in public workspaces save the user prompt at the start of a chat and the complete or explicitly stopped/interrupted response at the end. Save operations run asynchronously in a serialized per-conversation queue; optimistic revisions protect other devices. Recent conversations load on sign-in, refresh and browser focus. Guest history remains separate, with no automatic guest-history upload. If a conflict, authentication change or size limit prevents saving, the visible answer remains in the current tab with a clear notice; copy it before refresh. An abrupt browser close during streaming may preserve the prompt but not the unsaved partial response.
