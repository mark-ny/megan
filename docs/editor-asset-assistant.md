# Inline editor asset assistant

The Manual edit workspace can use the existing licensed asset search without
navigating back to another tab. The user describes a single non-musical sound
effect or an image, chooses optional category and license filters (CC0 is the
default), and picks **Find with free AI** or **Search directly**.

- Free AI sends **only the typed description** (plus selected category and
  bounded planning instructions) through Megan's existing signed-in /api/chat
  route, automatic free OpenRouter routing, with no Google/paid fallback,
  tools, context, conversation persistence, timeline or media. The server
  verifies current free catalog pricing, requires the private account's key
  via Connections, and checks requested account scope. The browser accepts
  only a completed strict JSON category and 2–120-character search query
  backed by the same response's verified concrete :free server route event.
  The provider's canonical model ID may omit the :free suffix on completion;
  this alias is accepted only if it exactly matches that selected free model's
  base ID, with fallback disabled and a nontruncated terminal event. A bare
  response, different model, tool event, or interrupted generation is not
  treated as verified AI search. Links, credentials, extra fields and music requests are
  rejected. No executed model tool action or invented asset.
- Direct search needs no AI key. It removes common conversational filler,
  detects an explicit sound/image category, and uses the chosen license. Common nonmusical sound-effect spelling variants and
  concise terms are normalized without adding another search: "find me a
  cinematic smooth transsion sound" becomes "smooth whoosh"; named effects
  and image descriptions remain their own search. If AI cannot refine the request, a clearly labeled direct search is used
  when possible, with a truthful short connection/capacity/timeout/response
  explanation; ambiguous direct requests need a category. A stale sign-in
  or explicit cancellation does not dispatch a fallback.
- The validated query is passed one time to the **same Openverse finder**
  running inside the editor, with its actual account/rights/origin/quota
  checks. No new serverless route. Search does not automatically download
  source files. Supported previews, Use in editor, Save for later and optional downloads use the existing
  validated source-bound media path; verify the original source and license
  before use. Save for later stores verified bytes and attribution locally without a browser download.
- The assistant never uploads project footage or silently inserts assets.
  Explicit Use in editor sends validated media into the current local project at
  the playhead, or provides a project chooser when used outside it. Source credit
  stays with the project. It is a lookup/interface tool,
  not a media generator or autonomous editor. Public sources may reject
  cross-origin transfer or reach free quotas. Preview bytes are not the
  original audio recording. Saved library scope and size limits are shown
  in its own UI.

Tests: run the unit tests in tests/editor-asset-assistant.test.ts via
node --import tsx --test tests/editor-asset-assistant.test.ts. The Chromium
test in tests/editor-asset-assistant-browser.py exercises mocked provider
responses and actual browser asset preview/download without real provider
credentials. It can run against the integrated Manual edit route or an
isolated local fixture mounting EditorAssetAssistant with accountId set
to the synthetic test account. No live provider or protected audio used. The tests include the actual
server completion logic with a synthetic zero-price catalog/provider and
canonical model alias, strict rejection of missing or mismatched free-route
proof, and the exact misspelled transition prompt. The responsive fixture
measures the prompt width inside the real Manual edit panel rather than an
isolated form; desktop and mobile use a full-width textarea, compact controls,
and the same real asset finder without navigating away.
