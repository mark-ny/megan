# Megan Video Studio

## Scope
The `/video` workspace has two different modes. Generate supports original short silent text-to-video and optional first-frame image-to-video clips using the OpenRouter asynchronous API. It is not an unlimited free video generator. The six supported models are a deliberate allowlist of known billing structures with current provider capability and pricing metadata. Public model metadata was fetched and normalized successfully on 2026-12-29; actual generation has not been performed and no credits were spent.

| Model | Example verified silent rate (USD/second) |
|---|---:|
| TBC Mischief 1 (first frame required) | 480p $0.005; 720p $0.01 |
| Google Veo 3.1 Lite | 720p $0.03; 1080p $0.05 |
| MiniMax H3 Max | 480p $0.05; 768p $0.08 |
| Google Veo 3.1 Fast | 720p $0.08; 1080p $0.10 |
| Runway Gen-4.5 | 720p $0.12 |
| Google Veo 3.1 | $0.20 at 720p or 1080p |

Rates are examples only, not a guarantee. Live model discovery and an independent pre-submission recheck determine the per-job estimated charge. No unknown or additional pricing SKU is accepted. OpenRouter may charge differently, reserve credits, or pass through separate BYOK provider charges. The API doesn't provide a hard maximum fee. The user must explicitly authorize one paid job against the exact input, model and price estimate. A $5 estimated-cost ceiling, 10-second clip limit, 1080p maximum and 1.5 MB local reference file limit are enforced.

## Reference-led editing

Edit uses your rights-cleared source clip and up to three separate references. The configured private CPU worker analyzes cuts and audio timing locally, and a verified free model proposes a bounded source-only timeline. Metadata and optional sampled visual sheets require separate consent; no reference video or audio is copied into the result. Review a real preview, optionally request one model revision, then explicitly render and download the final edit. Setup, operational limits and actual FFmpeg/Concat/OpenTimelineIO support are documented in [the worker README](../worker/video-edit/README.md); model and backend contracts are in [video-edit-intelligence.md](video-edit-intelligence.md) and [video-edit-backend.md](video-edit-backend.md). This feature requires at least one separately configured worker; it shows setup required if unavailable. Standard short editing and explicitly selected quick editing use independent, host-pinned worker profiles with distinct output resolutions, input budgets and retention. Quick never silently replaces standard quality; no cross-host source transfers. See [hosting setup](../worker/video-edit/hosting/README.md). No paid editing fallback. Professional creative quality is not guaranteed.

## Security and job lifecycle (Generate)
- Existing account credentials are obtained server-side from the user's encrypted vault (saved once in Workspace → Connections; shared with Image Studio); a public guest may supply their own key in memory for this tab. No shared or platform API key is used. `MEGAN_KEY_ENCRYPTION_KEY` (existing 32-byte base64 vault secret) is required. Same-origin requests and existing private workspace authorization apply.
- AES-GCM authenticated receipts are cryptographically bound to the verified account (or random HttpOnly guest cookie) and exact provider key; raw job ID, prompt, image, and key are not stored by Megan. Short-lived quote tokens cover the input digest, price and random nonce. A quote does not send media contents to the external provider. An explicit confirmed submission does.
- The provider owns queued rendering and the page polls every 15s with short independent requests. An opaque receipt restores on same-tab refresh with the same account/key for up to 24h. Jobs can continue on the provider after closing a page; there is no durable cross-device job gallery.
- Identical retries of an unresolved confirmed submission use the same `Idempotency-Key` within the 10-minute quote lifetime (provider supports 24h after an accepted submission). When original inputs are lost on reload, or the quote expires, do not retry; check the OpenRouter Activity page. No automatic paid retries, no provider cancellation. Clearing the local receipt does not cancel the job or undo credits.
- Polling and download use the exact authenticated URLs returned by OpenRouter, constrained to `https://openrouter.ai/api/v1/videos/{jobId}` and its /content?index=0 endpoint. Only this origin receives the key. Regional-host-specific accounts are not supported in this initial version. No arbitrary input or fetch URLs, redirects, or remote reference images are accepted. Signed media URLs are intentionally not used because they grant bearer-like access and return storage redirects. The documented authenticated unsigned content endpoint returns bytes directly; any unexpected 302 fails closed. MP4 MIME/container signature and 64 MB streamed maximum are verified.
- Provider output retention can expire earlier than the local receipt; download promptly. No audio model/provider is called and Veo explicitly requests audio disabled.

## Verification
For Edit, run `node --import tsx --test tests/video-edit-{backend,intelligence}.test.ts` and `node --import tsx tests/video-edit-e2e.ts` on Linux with the worker prerequisites. The latter uses a real local HTTP worker, synthetic source/reference videos, real rendering, actual sampled preview review inputs, and a mocked free provider. Run `python tests/video-edit-browser.py` for the mocked desktop/mobile UI workflow. No real account credentials or paid tools are required.

Run `node --import tsx --test tests/video-studio.test.ts` for mocked pricing, consent, replay, altered settings, stale prices, expired/cross-account/cross-browser/key receipts, malicious URL/redirect and invalid video checks. Run `python tests/video-browser.py` against a local Megan server with Playwright/Chromium; browser tests mock all provider/account routes, including the generated MP4. Typecheck with `tsc --noEmit --incremental false`.

## Official documentation
- https://openrouter.ai/docs/api_reference/videos (request, statuses, pricing, idempotency, authenticated content)
- https://openrouter.ai/docs/guides/overview/multimodal/video-generation (signed vs unsigned output; retention)
- https://openrouter.ai/docs/cookbook/video-generation/image-to-video (first-frame inputs)
- https://openrouter.ai/api/v1/videos/models (live pricing/metadata)

Navigation integration: link to `/video` in the existing workspace; update the common privacy notice to describe provider submission of prompts/reference images after paid confirmation and same-tab receipt storage. No database migration is required.
