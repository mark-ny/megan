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

## Professional edit v2 negotiation (optional)

The existing default is v1. Discovery remains configuration-only; it does not contact hosts or assert v2 availability. During a signed-in user's explicit session request the existing worker-profile probe checks the exact configured origin and limits, with its own bearer. Session responses now include a strict feature object:

- Existing workers and unprobed legacy workers: `{editPlanVersions:[1],captions:false,speedRamps:false,beatHints:true}`.
- A new named worker may advertise `{editPlanVersions:[1,2],captions:true,speedRamps:boolean,beatHints:true}` only if its actual renderer supports it. Render quick must advertise speedRamps false. Missing or malformed features, including unknown flags or contradictory capabilities, result in v1 only. No worker feature is trusted from a browser.

Select v2 explicitly only after a session reports it, then send `planVersion:2` on each plan and review request with the same worker ID and current HMAC bearer. The backend validates the account/owner/origin/expiry/pin, checks request shape, then re-probes that exact worker's profile and features (named only) before contacting the user's saved OpenRouter connection. Unsupported v2 returns HTTP 409; unavailable or mismatched worker returns 503. No silent fallback, worker migration, new music, or paid model is used. v1 callers may omit planVersion; no additional live profile probe occurs during default v1 planning. The user must explicitly choose v1 if professional capability is unavailable.

Version 2 keeps the source-only plan and adds an editable ordered `captions` array (possibly empty). Captions are brief original suggestions from the user's brief, **not transcription**. Strict one-line 1–36 Unicode letters/numbers/basic punctuation, min 400 ms, no overlap, no markup/paths/commands, max three standard or two quick. Caption times are output milliseconds. Standard may propose one optional monotonic 3–4-step discrete speedRamp (when advertised); quick has none. Equal source substeps use integer-floor boundaries, each ≥300ms. A step replaces the base speed for duration; transitions remain at original segment boundaries.

Both backend and worker enforce the selected profile. Exact duration is represented in units of 1/30ms (speeds .5/.75/1/1.25/1.5/2 → 60/40/30/24/20/15 units per source millisecond). Each step rounds 24fps frames ties-to-even. Nominal and frame-rounded total duration must fit the output cap; caption end is no later than the smaller floor of nominal duration and frame-rounded duration. The worker independently probes actual media and verifies real output. A passing review must preserve the complete exact plan including captions and ramp values; a requested revision must alter segments or captions, not just rationale. Existing one-revision UI limit is unchanged.

Source asset cues remain approximate measured shot/onset candidates, not a verified musical beat grid. For v2, silent media with alleged audio cues is rejected; the model is explicitly told to preserve silence, use supplied timing only, and not invent beats, words, footage, or reference audio. Visual transfer remains opt-in bounded sampled JPEGs. Model requests remain exact verified zero-price, no fallback, and never expose the worker token or account identity. Renderer font/glyph support is independently verified, so a model-proposed valid Unicode caption may still fail safely if the worker cannot draw it legibly.

Regression:
```sh
node --import tsx --test tests/video-edit-professional.test.ts tests/video-edit-routing.test.ts tests/video-edit-backend.test.ts tests/video-edit-intelligence.test.ts
```
These tests use actual local HTTP handlers, fixture accounts and a mocked free-provider HTTP adapter. They do not prove any currently deployed worker has professional features or real provider quota.
