# Megan Image Studio

## Provider choices (verified 29 December 2026)

- OpenRouter's dedicated live image catalog returned 68 models, no `:free` variants. The generic image-output filter returned 79, no `:free` variants. The studio uses the dedicated live catalog and explicitly checks image-output modality, text input, supported aspect ratios, and fixed single-image prices. Any free claim additionally requires both a `:free` ID and a verified zero-price provider. [OpenRouter image docs](https://openrouter.ai/docs/guides/overview/multimodal/image-generation).
- Google AI Studio native image-generation APIs were not available on its free tier. Google text/vision remains separate. No Google image generation route is presented as free. [Google model pricing](https://ai.google.dev/gemini-api/docs/pricing).
- Hugging Face's current Inference Providers pricing does not include free usage credits for Free users. [HF pricing](https://huggingface.co/docs/inference-providers/en/pricing).
- Cloudflare Workers AI is the separate approved route: its Workers Free plan provides 10,000 neurons/day at no charge, shared at the account level, reset at 00:00 UTC. Further calls fail on Free once the allocation is exceeded. Workers Paid can charge above the allowance. FLUX.1-schnell supports text-to-image, model-controlled dimensions, and a default 4 diffusion steps. The model has Apache-2.0 licensing; the service terms also apply. [Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [FLUX model](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/), [model license](https://huggingface.co/black-forest-labs/FLUX.1-schnell).

## Setup

Open /image. Cloudflare is the initial provider. In the Cloudflare dashboard, select Workers AI → Use REST API → Create a Workers AI API Token. Review account scope, and copy the token and account ID. The documented token requires Workers AI Read/Edit, scoped to the chosen account, not a global key. Check that the account is on Workers Free and that today's quota remains. Paste both credentials into Image Studio; the token stays in memory during the session and is never persisted. Confirm both checks each time as needed. [Official REST setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/).

Megan cannot verify the plan or remaining allowance from the minimally scoped token. The Free label therefore represents a provider allowance, not a guarantee of unlimited usage or a verified account balance. Do not confirm Free if on a paid plan. The server refuses to request Cloudflare generation without explicit confirmations. It sends one single-model request; no Gateway billing, retry, or fallback.

OpenRouter uses a signed-in user's verified encrypted vault key or an explicitly entered session key. No workspace owner credential is used. With paid models enabled, select a model, ratio and prompt, obtain a price quote, approve the estimate and generate. Server revalidates fresh catalog, endpoint, provider and exact quote before dispatch. Variable token/megapixel costs and unknown charges are rejected. Quoted price is an estimate, not a hard provider spending cap; price can change upstream, and failure can still bill. One provider, n=1, no fallback.

Responses must be inline PNG/JPEG/WebP up to 4 MB. No provider URLs are fetched; no uploaded reference images or public storage. Outputs remain downloadable browser object URLs until replaced or the session closes. Generation can take up to the deployment's duration limit; no automatic retry on failure or quota exhaustion.

## Local checks

`node --import tsx --test tests/image-studio.test.ts` verifies catalog distinction, fixed price and consent, price/prompt changes, refusal/no retry, raster decoding, Cloudflare confirmation and quota handling, and cross-origin rejection using mocked fetches. No provider inference requests were sent during testing.

The isolated snapshot also completed a Next.js production build using `next build --webpack` (symlinked shared dependency layout is incompatible with default isolated Turbopack resolution), including TypeScript and route generation. Playwright `MEGAN_TEST_ORIGIN=http://127.0.0.1:4133 python tests/image-studio-browser.py` passed in Chromium against the production build with mocked responses: Free-plan/allowance confirmation, empty OpenRouter free catalog, paid quote confirmation, image preview/download, absence of stored keys, and 390px layout without page overflow. Start the local server bound to `127.0.0.1` to bypass sandbox interface enumeration. No model inference performed.
