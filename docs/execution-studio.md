# Megan Phase 3: Execution studio

This milestone gives Megan a useful, browser-local artifact workspace without adding a dependency or silently enabling a remote execution service.

## What works now

- Edit HTML, Markdown, plain text, JSON, JavaScript, TypeScript, Python and CSS.
- Start from a static landing-page, project-brief, JSON or JavaScript template.
- Refresh an isolated static preview and inspect it at desktop/phone widths.
- Format valid JSON, export a chosen artifact as an ordinary file, or export HTML source as plain text.
- Suggest relevant, reviewed Macro Skills names using a bounded task description. These are hints only, not skill installation or execution.
- For JavaScript and Python, prepare an exact dry-run plan with a SHA-256 digest and inspect the fixed limits. No arbitrary code executes, no provider is called and no plan can start a sandbox through the UI.

Drafts are retained only in component state. They are lost on unmount/reload unless explicitly exported or passed into a parent-controlled chat draft. They are not uploaded, persisted in Neon, or transmitted to a model automatically.

## Integration

Mount `ExecutionPanel` from `src/components/ExecutionPanel.tsx`. It is a default-exported client component and needs no props.

```tsx
<ExecutionPanel />
// Optional: explicit user click places source into a reviewable chat draft.
<ExecutionPanel onUseInChat={text => setInput(text)} />
// Optional: a parent may provide an artifact selected by the user.
<ExecutionPanel initialArtifact={{title: 'Example', kind: 'markdown', source: '# Hello'}} />
```

If a callback is connected, it must fill a reviewable draft, not submit a model request. Treat all artifact source as untrusted data when it is supplied to any model. No shared authentication, backend route, DB schema, package or application-page change is required.

## Preview safety

The original HTML is parsed into **inert template content**, never placed in the application DOM. The preview serializer allows only a restricted set of HTML elements and attributes and drops executable elements, event attributes, external URL attributes, SVG/math namespaces, base URLs, redirects, external media, embedded frames, and active forms. Navigation links become inert text. Images can use bounded PNG/JPEG/WebP data only. Inline CSS is supported; resource loads are blocked.

The generated preview includes a restrictive CSP before all user content, and it is mounted through an iframe with `sandbox=""` (no scripts or same-origin permission) and `referrerPolicy="no-referrer"`. Neither the parent’s storage nor DOM is available to it. No top navigation, popup, form submission, remote fetch or JS execution is enabled. Markdown uses a bounded static subset and escapes arbitrary HTML. Code renders as escaped text.

Safe HTML exports use the same sanitized static markup and CSP; original HTML is available only as `.html.txt` for a human to inspect. Other code files are downloaded as source text; the user must review them before running elsewhere. A static preview is not a general-purpose compute sandbox. CSS paint/animation can still consume browser resources; input is limited to 100 KB, 1,400 visited nodes and 45 levels of nesting. No arbitrary JavaScript runs in the app or preview.

Primary references reviewed: [MDN iframe srcdoc](https://developer.mozilla.org/en-US/docs/Web/API/HTMLIFrameElement/srcdoc), [MDN CSP form-action](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/form-action), [Vercel Sandbox create/run](https://vercel.com/docs/sandbox/examples/create-a-sandbox-and-run-code), [Vercel Sandbox workloads](https://vercel.com/docs/migrate/workloads).

## Future isolated remote runner contract

`src/lib/execution/sandbox.ts` provides a verified-plan contract and a dispatcher for a **future server-only** integration. The MVP does not install a provider SDK, register a remote-run HTTP endpoint, expose credentials, create compute resources or grant any spend authorization. The button creates a dry-run plan only. Never invoke the dispatcher from a public client or accept `TrustedRunnerContext` from a request.

A deployment owner could subsequently choose a separately provisioned and approved microVM provider. A reviewed adapter must:

1. use verified server-side credentials (never give them to uploaded code);
2. check an authenticated account/owner and an atomically consumed durable one-time approval bound to the exact plan digest, owner and expiry;
3. enforce fixed direct-executable arguments, no shell interpolation, source-only upload, a 24,000-byte source cap, bounded output, 1 vCPU/2 GiB memory, no exposed ports, deny-all network policy, no persistence, and independent command/session timeouts;
4. enforce provider-side cleanup even if the client request or host disappears, and verify cleanup without reusing stale sandbox credentials;
5. independently enforce per-owner job quotas and billing limits before enabling production.

The SDK's current defaults may allow networking or persistent files; a real adapter must set explicit deny-all/ephemeral policy and test enforcement against the provider. The dispatcher is intentionally separate from provisioning. Tests exercise only an in-memory fake adapter, not real remote compute.

## Reproduce QA

```bash
npm ci
node --experimental-strip-types --test tests/execution.test.mjs
npx tsc --noEmit
npm run build
```

For browser fixture tests, mount the panel in the workspace (or on a temporary local-only fixture route), start Next locally, install Playwright Python and provide a Chromium executable:

```bash
MEGAN_EXECUTION_URL=http://127.0.0.1:3000 CHROMIUM_PATH=/path/to/chromium python tests/execution-browser.py
```

The fixture tests block external browser requests, confirm the preview remains opaque-origin with scripts/navigation disabled, inspect sanitized downloads and local document/JSON export, and exercise dry-run planning at desktop and phone sizes. No model/provider keys are necessary.
