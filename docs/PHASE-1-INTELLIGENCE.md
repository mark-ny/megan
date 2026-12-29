# Megan Phase 1 — Intelligence

## Runtime contract

- Chat POST supports `stream: true` and emits newline-delimited JSON (route, delta, terminal done/error). Cancellation aborts the provider request. Completed content only is written to history. The legacy JSON response remains for Compare.
- `routing: "reasoning"` is available only with `openrouter/free`: fetches the current OpenRouter catalog, selects a verified zero-inference-cost text model with advertised reasoning support and enough context. The deterministic ranking prioritizes context capacity, not benchmark superiority. No hidden reasoning traces are requested or rendered.
- `allowFallback: true` permits one same-provider cross-model fallback to `openrouter/free` before visible output on a transient failure. Never retry refusals or partial outputs, never cross to Google. Free-only OpenRouter identifiers and maximum zero prompt/completion/request price are enforced in code. No paid tools/plugins are exposed.
- Google must be directly selected and `allowGoogle:true` present. Google keys may belong to a billed project; Megan cannot verify its free quota. Confirm current provider limits before use.
- Optional explicit `context: [{title,text}]` max four excerpts, 8k chars each and 16k total, interpreted as untrusted user-level reference material. No attachment contents stored in legacy cloud chat history. Caller must show what is being sent to the chosen provider.
- Bounds: request bytes 160k, max 100 messages and 120k message chars, 55s provider deadline, max 4096 output tokens (8192 reasoning route), 1.5MB provider response and 60k visible reply chars. No tool execution path.

## Identity and next step

Megan's existing single-owner Basic authentication remains authoritative. A private workspace rejects unauthorized requests; public visitors must supply their own key. Existing owner credentials and global Neon conversation tables are never available to visitors. Guest session history is stored under a dedicated per-tab namespace; owner in-memory history is never written to it. The pre-existing unscoped sessionStorage key is left untouched but is not automatically imported because its owner cannot be verified.

Do not enable public accounts merely by adding a login UI. For a real multi-user setup:
1. Enable an isolated development Neon Auth (Managed Better Auth) branch, configure trusted origins and production SMTP/email verification. Use the official `@neon/auth` SDK, no handcrafted cookie or password infrastructure.
2. Add a separate authenticated user principal with server-verified stable subject. Keep the legacy owner principal distinct; a verified normal account must not pass owner checks.
3. Create owner-scoped account conversation/document/job/artifact tables with account_id as a composite ownership key; apply RLS or a server-side ownership gate to every CRUD route. Migration must be reviewed and tested on an isolated branch; do not assign the legacy owner history to new accounts.
4. Keep BYOK ephemeral or use explicit per-user encrypted credential storage; default BYOK for public accounts. Rate limits, resource quotas, account deletion, storage and job isolation must be enforced server-side before launch.
5. Verify sign-up/in/out, restoration, cross-account denial, CSRF, account deletion, and migrations in a real development environment. The current phase is not a multi-user authentication implementation; no live DB, Neon Auth config or provider credentials have been accessed.

Official references:
- https://openrouter.ai/docs/api_reference/streaming
- https://openrouter.ai/docs/guides/routing/model-variants/free
- https://openrouter.ai/docs/guides/routing/provider-selection
- https://openrouter.ai/docs/api_reference/models
- https://ai.google.dev/api/generate-content
- https://ai.google.dev/gemini-api/docs/pricing
- https://neon.com/docs/auth/introduction
