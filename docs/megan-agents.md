# Phase 4: manual, bounded agent workspace

`AgentsPanel` is a standalone client component with no required props. The root application can render it in the Agents navigation view.

- The typed engine routes a goal by keywords to research, coding, marketing and creative roles. If research is selected it precedes the specialist work. A review task depends on all specialists.
- Local mode generates actual role-specific planning documents and a synthesis, not simulated external work or a completed research/coding claim.
- Optional model mode calls one explicit OpenRouter free-router request per dispatched specialist/review task. It sends only the user's key, goal, supplied context and bounded dependency drafts; no backend key fallback, remote tools, history persistence or charged model fallback is configured. The key is not saved in React persistence or storage. User-facing model results are labeled unverified drafts.
- Up to eight task starts, two concurrent tasks and a 120-second elapsed budget. Failed or rejected dependencies block downstream nodes; cancellation prevents additional starts and ignores late results.
- Explicit external-action intent adds an approval gate, which records preparation permission only. No action connectors or execution tools are implemented. No sending, publishing, deployment, purchases, remote scheduling or arbitrary code execution is possible.
- Guest task state and drafts are in browser session storage, not the Neon history tables; the private owner uses page memory only. Switching workspace panels keeps an explicitly started run visible in the same page; closing or refreshing the page aborts it. A restored unfinished run is cancelled, never silently resumed. Export is a local download.
- The capability route exposes only non-sensitive limits and modes. The model endpoint validates JSON, user key, size, role and access mode, requires same-origin when present, caps output tokens and duration, and does not read environment provider keys. It does not log responses or secrets.
- A durable runner is explicitly not configured. Future production background scheduling requires a separately authenticated job store, per-owner isolation, idempotent leases, audited action schemas/approvals, per-owner rate limits, budget monitoring, and explicit user consent for tools. Never run third-party scripts or arbitrary code inside the request worker.

The orchestration design follows the principle of a manager owning bounded specialist results and a separate human-review gate, as described by OpenAI's official [orchestration](https://developers.openai.com/api/docs/guides/agents/orchestration) and [guardrails](https://developers.openai.com/api/docs/guides/agents/guardrails-approvals) documentation. Macro's routing guidance informed role selection without redistributing private skill contents.

Tests: `bash tests/run-agents-tests.sh` after `npm ci`. Run the normal `npm run build`; no real model calls, database mutations or deployment are required for tests.

## Verification at first milestone

- Ten deterministic unit tests passed: role routing, dependency order, bounded concurrency, approval and decline, failed-dependency propagation, cancellation and late-result protection, step/time limits, invalid/cyclic dependencies, session restoration, explicit BYOK and a mocked free-model request.
- Next.js production build and TypeScript validation passed. A temporary local-only preview route was used to test the standalone panel and removed before commit.
- Chromium browser fixture checks passed at 1440×900 and 390×844: local plan, approval record, no horizontal overflow, three mocked model draft requests, and absence of the fixture provider key in session storage.
- The real local capability endpoint returned its non-sensitive contract; POST without a user key returned HTTP 400 even with a dummy configured environment key. No external provider request was made.
