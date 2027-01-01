# Strictly free video edit hosting profiles (candidate)

Original local worker stays default if no profile is selected. These optional profiles are **not** promises of unlimited hosting, professional quality, or availability. No paid fallback, no cross-host media transfer. An edit stays pinned to its original worker/owner token; on expired or missing media, ask the user to re-upload to the selected worker rather than copying between providers.

## Exact capabilities

| Limit | railway-free | render-free-light |
| --- | --- | --- |
| Raw bytes per source or reference | 12 MiB (12,582,912) | 4 MiB (4,194,304) |
| Source count / references | 1 / 2 | 1 / 1 |
| Max duration per asset | 20s | 8s |
| Max width or height | 1,280 | 640 |
| Max pixel area | 921,600 (720p landscape/portrait equivalent) | 230,400 (360p equivalent) |
| Max input fps | 30 | 24 |
| Max output | 12s, six segments | 6s, three segments |
| Preview / final | 360p / 720p | 360p / 360p (light only) |
| Global concurrent analysis **or** rendering | 1 total | 1 total |
| Stored global assets / jobs | 9 / 6 | 4 / 3 |
| Stored jobs/account | 3 | 2 |
| Asset/job retention (from creation/update) | 6h, mounted disk | 10min, ephemeral (even earlier on restart) |
| Application storage admission budget | 220MiB | 80MiB |
| Free disk headroom | 64MiB + per-operation reserve | 40MiB + per-operation reserve |
| Overall operation deadline | 140s | 180s |
| Upload-body deadline | 90s | 90s |
| Child address-space / max file | 1 GiB virtual / 16 MiB | 768 MiB virtual / 8 MiB |
| Decoder/encoder thread count | 1 | 1 |

Both constrained profiles accept H264 MP4/MOV, VP8/VP9 WebM, supported container/stream combinations, 64px minimum edge and at most 4:1 aspect ratio, mono/stereo audio up to 96kHz. Unsupported HEVC/AV1 or oversized source/reference must be exported to supported resolution/codec by the user first. Final H264/AAC 24fps (silent if source silent), fixed source-only edits; no reference media enters output. All current HMAC/capability/owner checks, local analysis, actual output verification, syscall network disallow, process limit, source/reference boundaries and restart recovery remain. Constrained native Concat is disabled; optional third-party packages are not in the container.

GET `/v1/capabilities` requires an authentic owner bearer and returns `{limits:{profile,maxAssetBytes,maxReferences,maxDurationMs,maxWidth,maxHeight,maxPixels,maxFps,maxOutputMs,maxSegments,maxResolution,retentionSeconds,maxGlobalJobs,ephemeral}}`. Limits must match the server-provided session and frontend. Cross-host tokens use distinct secrets; an authenticated client may only use a trusted exact worker URL. GET `/healthz` is a small unauthenticated readiness response, no profile/account/media/credentials disclosed, only available after actual guarded decoder startup. Profiles use 429 for competing media work, fixed messages for time/size/storage exhaustion. No network pings to prevent provider idle.

## Railway Free primary

Official [Free plan](https://docs.railway.com/pricing/free-plan): $0 subscription and $5 monthly resource usage, no card requirement; CPU/RAM/egress/storage draw the same allowance, services stop for billing cycle when exhausted. One project/up to three services, 1 vCPU/0.5 GB RAM each, one 0.5GB volume and one 10GB bucket. No bucket needed. Use actual Free plan rather than relying on temporary trial, no paid upgrade, no card, no additional service. Free sleeps after 5–10 minutes outbound inactivity: actual user work/status requests only, no artificial keepalive. No quota/availability promise. Free container domains are provider HTTPS endpoints; no custom domain needed. [Public networking specs](https://docs.railway.com/networking/public-networking/specs-and-limits) require TLS, request body upload within 5min, request up to 15min with transfer, otherwise 5min inactivity. Worker limits are shorter. Actual proxy Content-Length preservation and 12MiB raw-body acceptance still require synthetic testing; no chunked/unbounded media intake.

### Owner-approved service settings (manual)

- Source exact reviewed/published Git commit in `mark-ny/megan`, root directory **`/worker/video-edit`**, Dockerfile path `Dockerfile` relative to root, no custom start command. [Dockerfile guidance](https://docs.railway.com/builds/dockerfiles).
- 1 replica, max 1 vCPU and 0.5GB RAM, enable **serverless sleep**, no periodic external probes, no scheduled jobs, no public other ports, no paid scaling. Set compute hard limit $5/no paid upgrade and check actual resource settings/remaining free allowance before use. Auto-deploy should remain off until new revisions are independently approved.
- Create/attach the sole permitted **500 MB volume at `/data`**. Runtime mount (not during build/pre-deploy); Railway supplies `RAILWAY_VOLUME_MOUNT_PATH`. [Volume behavior](https://docs.railway.com/volumes/reference). A volume preserves files over sleep/restart if platform retention permits; interrupted jobs are failed, partial Scratch removed, not claimed resumed. No backups or external object storage automatically created.
- Env values: `MEGAN_VIDEO_EDIT_PROFILE=railway-free`, `MEGAN_VIDEO_EDIT_WORKER_SECRET` (dedicated random ≥32 char secret shared server-to-worker ONLY, never in chat/repo/browser), `MEGAN_VIDEO_EDIT_ORIGIN` exact authorized UI origin (scheme + hostname, no path); `RAILWAY_RUN_UID=0` is solely for minimal mount initialization because Railway docs warn about root-owned volumes. The image entrypoint checks real mount path, rejects symlinks and privilege errors, creates UID 10001-owned private subdirectories then **permanently drops to non-root UID/GID 10001, clears groups/drops capability sets and enables no-new-privileges before Python/network/user input**. The worker refuses root. If platform cannot safely mount or drop privileges, stop; never bypass. `MEGAN_VIDEO_EDIT_DATA_DIR=/data/private`, `TMPDIR=/data/tmp`, port defaults 8080 baked in, Railway can inject valid port. Entry binds container 0.0.0.0:$PORT, only named HTTPS app domain exposed after approval. No user/media input during init.
- Healthcheck path `/healthz`, timeout 60s. [Railway healthchecks](https://docs.railway.com/deployments/healthchecks) checks serverless services only during deploy, so does not keep them awake. Do not add uptime monitors or dummy requests. No legacy railway.json/toml: [config-as-code](https://docs.railway.com/config-as-code) docs deprecate for new services as of Jan1 2027; `railway.ts.example` is illustrative new IaC schema, not auto applied or active. Prefer above manually reviewed settings. Confirm actual Free region available if using optional IaC, no plan upgrades.
- Container Dockerfile source is simple Debian 13 stable official packages. Build with no secrets args. Capture actual image/base/package digests on provider build; no local container engine is installed in test environment. Provider-specific Linux seccomp/prlimit/root-transition availability not guaranteed by docs. On startup `run_media(ffmpeg -version)` executes under those guards; a real 200 readiness means at least startup succeeds, never disable them. Provider media smoke must still verify actual syscall ban, access, volume, rendering and memory.

## Render secondary light work only

[Render Free](https://render.com/docs/free), [compute plans](https://render.com/docs/compute-plans): 0.1 CPU, 512MB RAM, shared 750 free instance hours/workspace/month, 15min idle shutdown, ~one minute cold start, free local disk ephemeral and no persistent volume. Strictly no new service without confirming no payment overage/allowance and not jeopardizing existing services; docs advise free not for production. Only an optional on-demand **light 360p** host, never overflow normal Railway 720p projects. Exact smaller caps above. `hosting/render-light.example.yaml` is a reviewed deployment example, not auto applied. Existing 750h is shared across other important services, prioritize them, no keepalive and no automatic health polling. Render host can only serve independently started short supported edits, no transfer of raw media from Railway. Restart/spin down means the user may have to reupload; show explicitly in UI. On cloud use own secret, profile `render-free-light`, exact UI origin, separate trusted HTTPS URL, no volumes paid. Render body-size compatibility and seccomp execution remain unverified on provider, test synthetic first. If resource limits or safety compatibility fail, leave Render media disabled.

## Test evidence and production gate

Actual tests used local Linux x86_64 Python/FFmpeg, no third-party inputs/media, no cloud deployment, provider credentials, public domain, or resource changes. Synthetic red/blue source, green reference, technical tone, cut/speed/fade/grade preview/final, verified source-only decodes and audio/cross-owner auth/invalid size/profile/global busy/restart/delete. Single-core taskset affinity and sampled process-tree RSS/USS, not a provider cgroup. Test:
```sh
MEGAN_TEST_PROFILE=railway-free python worker/video-edit/test_profiles.py
MEGAN_TEST_PROFILE=render-free-light MEGAN_TEST_THROTTLE=1 python worker/video-edit/test_profiles.py
MEGAN_TEST_PROFILE=render-free-light python worker/video-edit/benchmark_profile.py
```
Test optional duty cycle suspends/resumes the local test process and children on CPU affinity to approximate 0.1 CPU; not actual cgroup/proxy/carrier timing. Sampling RSS overlaps shared libraries and misses sub-50ms peaks; no unconditional 512MB cloud guarantee. Maximum duration patterned benchmark provides specific local upper-bound evidence, not proof hostile inputs won't trigger OOM.

Before enabling production config: provider returns healthy, worker process demonstrably non-root and guard functioning; actual selected resource/volume/Free quotas visible; authenticated capability matches profile exactly; verify source+reference upload on real TLS, status, decoded preview+final audio/cuts, frame clock, cross-owner denial, 429 busy, CORS, size cap, download, cancellation and delete; Railway restart/volume durability and interrupted-job status; no provider paid fallbacks, no polling outside active user work. Only then configure server trusted URLs/worker secrets and verify UI separately. If any fail, leave host unconfigured. No private production input until owner approves actual platform.

Measured initial acceptance: Railway final security revision on one core, source 2.80s, reference 1.57s, preview 7.07s, final 13.63s, complete authenticated workflow 32.452s; 184.35MiB sampled aggregate peak RSS, 155.94MiB USS. Render light approximate 0.1-core duty cycle, source 14.22s, reference 7.82s, preview 51.48s, final 64.60s, complete authenticated workflow in 145.011s; 100.49MiB sampled peak RSS, 87.23MiB USS. Render light max-duration 8s 640×360 patterned source, 6s 360×640 actual final result, one core unthrottled: analysis 5.59s, final 9.66s, observed CPU across both 10.30s (roughly ≥103s aggregate CPU budget at 0.1 CPU; not cloud timing), RSS 97.03MiB/USS 82.10MiB. Both final outputs decoded with source audio and exact requested clocks. These results justify testing light on-demand use, not a general promise or pooled capacity spillover.

### Render-only non-root startup compatibility

Live Render testing of main 0dc706571f2d69e98ad13ac5f64a3ed4b56a40ba built the shared Railway image but startup failed closed at "setpriv: apply bounding set: Operation not permitted". Render light uses no mounted volume, so the compatible candidate is a **separate Dockerfile.render** (same worker, profile and limits, unchanged Railway image). Set Root Directory worker/video-edit and Dockerfile path ./Dockerfile.render. Build-time root creates /data/private and /data/tmp with UID/GID 10001 and mode 0700, then the container starts directly as UID/GID 10001. No runtime root bootstrap or root fallback. A standalone entrypoint verifies real/saved/effective/filesystem UID/GID, supplementary group, zero actual permitted/effective/inheritable/ambient Linux capabilities, sets and checks irreversible no-new-privileges, checks private storage ownership/mode and executes the existing non-root worker. The provider's capability bounding set is not mutated; with those actual capability sets zero and no-new-privileges irrevocably enabled, the process cannot gain capabilities through exec. The worker's separate seccomp-denied network subprocess startup test remains intact. If any guard is unavailable, retain failed/disabled status rather than bypass. This candidate requires genuine provider-side verification; no container is available in the local test environment.
