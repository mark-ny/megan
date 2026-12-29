# Reasoning Studio

Route: /reasoning. Add an entry to the shared Workspace/landing navigation without replacing the existing chat.

**OpenRouter:** the public models endpoint is fetched for the catalog and revalidated before each explicit reasoning request. Only text models with verified zero prompt, completion and other declared charges and explicit free IDs are selected. Supported metadata defines each offered depth; the endpoint requires reasoning parameters, excludes private thought traces and restricts endpoint routing to zero prompt/completion/request price. Optional fallback is another endpoint for the same model, never a different paid model. Automatic model choice ranks context fit rather than promising speed or quality. Unsupported mode or failed catalog lookup stops rather than guessing.

**Google AI Studio:** documented thinking levels/budgets are offered only for supported model IDs in Megan's model list. Google requires an existing connection and explicit consent for every request, including continuation; a model's availability and actual billing depend on project access. Google does not use OpenRouter's price constraint.

Both providers stream the visible answer, with actual routed model, declared control and elapsed time. Structured thought fields and explicit thinking wrappers are excluded, and the server prompts for useful explanations, uncertainty and verifiable details, not private deliberation. The user can stop generation; partial output is preserved and continuation requires a separate manual request. The existing bounded runtime/output limits still apply. This does not add browsing or external tool execution. Higher effort does not guarantee quality or accuracy.

Controls are based on:
- https://openrouter.ai/docs/guides/best-practices/reasoning-tokens
- https://openrouter.ai/docs/guides/routing/provider-selection
- https://ai.google.dev/gemini-api/docs/generate-content/thinking

Verification: `node --import tsx --test tests/reasoning.test.ts tests/intelligence.test.ts` (all provider traffic mocked). A public catalog read on 2026-12-29 confirmed actual free candidate metadata without a key. No paid inference was performed, so live generation and account-specific Google access remain unverified.

UI integration smoke: start the local build at port 4131 and run `python tests/reasoning-browser.py` with Playwright and Chromium (override CHROMIUM / MEGAN_REASONING_URL as needed). The browser intercepts all inference and account requests.
