# Reference-led Video Studio backend (optional)

Megan's existing paid generation and account history remain unchanged. The edit workflow is separate and has no paid model fallback or new database schema. It requires a verified Megan account and the account's **saved** OpenRouter connection; browser/API keys in requests, server-wide fallback keys and guests are not supported. Private password-gated deployments also require their existing workspace authentication. Free-model availability and quotas still apply.

Configure the separately operated render worker before enabling the edit workflow:

- Set `MEGAN_VIDEO_EDIT_WORKER_URL` to the worker's HTTPS origin (no path, query, fragment, or credentials). Loopback HTTP is allowed only outside production.
- Generate a dedicated ≥32-character random `MEGAN_VIDEO_EDIT_WORKER_SECRET` on a secure machine; set the identical value on Megan and the worker. Never expose the secret in the browser, logs or a public env variable.
- Worker `MEGAN_VIDEO_EDIT_ORIGIN` must be the exact canonical Megan origin, also configured as Megan's `MEGAN_PUBLIC_ORIGIN` when needed. Rotating the dedicated secret invalidates existing capabilities and changes the pseudonymous owner namespace; old files remain subject to worker cleanup.
- The worker needs TLS, persistent private disk, bounded CPU/process resources and its own operational availability. No infrastructure is automatically provisioned.

Same-origin `POST /api/video/edit/session` exchanges the verified account session for a 15-minute, HMAC-signed worker bearer capability. The optional accountId only checks for a changed login; it never establishes identity. `expiresAt` is Unix seconds. In production, no secret or worker URL means HTTP 503; do not claim editing is enabled. Refresh the session capability when expired; do not send browser keys or cookies to the worker. The browser must send the capability only to the configured worker origin and retain it in memory.

Video upload/rendering is directly between browser and worker, not via Vercel. `POST /api/video/edit/plan` receives bounded metadata and optional prior plan, preview observations and sampled JPEG sheets only. Provider consent is mandatory for sending metadata/brief; visual consent separately authorizes only sampled JPEG sheets. Source videos are not forwarded to the model; supplied references inform decisions but cannot be selected as the output source. The decision model is bounded and free-only, and output is validated before returning. Real worker metadata and independent plan validation remain final render authority. Do not submit third-party or unlicensed media unless rights allow the intended use.

No live account, worker, or paid provider setup is implicit in this implementation.
