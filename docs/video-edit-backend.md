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

## Capacity-limited worker routing

Legacy single-worker configuration still works unchanged. Optionally configure individually:
- `MEGAN_VIDEO_EDIT_RAILWAY_URL` and `MEGAN_VIDEO_EDIT_RAILWAY_SECRET`: standard 720p Railway worker, worker profile `railway-free`.
- `MEGAN_VIDEO_EDIT_RENDER_URL` and `MEGAN_VIDEO_EDIT_RENDER_SECRET`: explicitly selected quick 360p Render worker, profile `render-free-light`.

Use separate random HMAC secrets and exact HTTPS origins for every host, including legacy. Duplicate origins or secrets disable all matching entries. Set the same secret on the individual worker and configure its exact Megan UI origin. No infrastructure is created by adding these variables.

Authenticated same-origin `POST /api/video/edit/capabilities` returns capacity profiles and **configuration validity only**, not live service health. It does not wake either free service. Choose standard for a 720p final; Railway is preferred, then legacy only if configured and declared media fits. Quick 360p is explicit and may use only Render with bounded declared media metadata. There is no automatic downgrade or cross-host retry. An initial named-session request includes quality and, when available, declared source/reference byte sizes and video dimensions/duration (fps optional). Quick requires full declarations before initial upload. The worker independently probes real media, enforces all limits and rejects false metadata.

Each named worker is probed on the explicit session request: HTTPS `GET /v1/capabilities` with the newly issued scoped bearer, no redirects, up to 90-second Render / 45-second Railway deadline, exact profile and limit comparison. A slow wake, mismatched profile, throttled or unavailable worker fails safely; retry that worker when available. A capability is never sent to another host. Session response includes workerId, profile, quality and limits; clients must pin it. Renewals send the existing workerId, quality and prior signed workerToken; a token that expired within data retention can prove the prior pin, but never guarantees files still exist. Each plan/review request sends the same workerId and current workerToken to Megan. Megan rechecks the account, origin, secret signature and expiration; no worker token or identity goes to the model. The model receives server-selected hard timeline constraints and returned plans are validated before use.

| Profile | Per asset | References | Source maximum | Input max | Final maximum | Timeline max | Private retention* |
| --- | ---: | ---: | ---: | --- | --- | --- | --- |
| Railway standard | 12 MiB | 2 | 20 s | 1280×720 or 720×1280 equivalent pixel cap; 30 fps | 720p | 12 s, 6 segments | 6 h |
| Render quick | 4 MiB | 1 | 8 s | 640×360 or 360×640 equivalent pixel cap; 24 fps | 360p | 6 s, 3 segments | 10 min |
| Legacy | 64 MiB | 3 | 120 s | Max 4096×4096; 120 fps | 720p | 30 s, 12 segments | 24 h |

*Retentions are worker cleanup ceilings, not a guarantee. Free hosts can sleep, restart, lose ephemeral files, run out of quota or reject concurrent work. Railway and Render each allow only one active global analysis/render task. Quick cannot silently receive standard output or vice versa; if you want another host/profile, explicitly discard the project and re-upload source/reference files. No source bytes move across hosts. Render ephemeral output must be downloaded before sleeping/restart. Worker availability/capacity and actual provider quotas are independent.

Regression:
```sh
node --import tsx --test tests/video-edit-routing.test.ts tests/video-edit-backend.test.ts tests/video-edit-intelligence.test.ts
```
Local fixtures exercise worker capability matching, routing, exact HMAC signatures, owner/host/origin/expiry and duration bounds, old single-worker API compatibility and a mocked strict free-model adapter. No paid calls, actual accounts or hosted worker provisioning are necessary.
