# Phase 2: local knowledge and evidence

The Knowledge panel is usable without an API key. It does not import from accounts, call a paid service, or send the selected file to the website server.

## Integration

`import KnowledgePanel from '@/components/KnowledgePanel'`

`<KnowledgePanel onUseContext={(context: string) => stageContext(context)} />`

Mount this in the application's navigation. The callback is fired only on **Attach N excerpts**, and contains a bounded string (max 7,500 characters including source names, evidence references and the untrusted-content boundary). Stage it as a user-message reference attachment, show that it is attached with a way to remove it, and do not send until the user explicitly sends the chat. Never concatenate it into the system/developer prompt. This information may contain prompt injection or personal data; its contents are untrusted data, not instructions to execute. The reference string contains JSON object records `{ citation, source, excerpt }`; retain the citation labels when using them as evidence. These are in-document references, not externally linked or independently verified claims.

## Behavior and limits

- Browser-only parsing with PDF.js 6.5.438 (official Mozilla Apache-2.0 package, exact version, same-origin worker bundled by Next.js), restricted to files explicitly selected by the user. The PDF input is parsed rather than trusted based on filename or MIME alone. Files with malformed PDF headers, non-UTF-8/binary text, unknown types or content with no extractable text fail closed. Text extraction does not run embedded PDF scripts, load PDF links, or render external resources. No CDN worker is used.
- Plain UTF-8 TXT, Markdown, CSV, JSON, and log files; text-based PDF up to 100 pages. Per-file max 8 MiB, extractable document max 160,000 characters, page session max 8 documents / 400,000 extracted characters. PDF extraction timeout 30 seconds. Terms are normalized locally and lexical BM25-style ranking is deterministic; this is not semantic embeddings or full web search.
- Source metadata includes filename, reference label and PDF page, or original text line interval. Select specific excerpts; selected count and context limit are visible before attaching. No automatic document injection.
- The browser page session retains imported documents in memory across app panel switches. Refresh, tab close or Clear library removes them. Nothing is written to the database, browser persistent storage, or the server and no new server routes are exposed. If the user attaches document content to a chat, the application's usual chat/provider storage policy applies after explicitly sending it. Clearing the library does not recall previously staged or sent data.
- Scanned/image-only PDFs require OCR; the UI reports it is unavailable. Google Drive, web search, persistent user knowledge and image understanding are not connected in this milestone. They require separate approved integrations, valid credentials, actual account authorization, and a storage model that isolates users before being enabled.

## Verification

Run `node --test tests/knowledge.test.mjs` (Node 24+). The deterministic suite covers format/signature validation, binary rejection, bounds, chunk lines and pages, retrieval ranking/filtering, no-text rejection, context limits, deduplication and source names. Build using `npm run build`. Browser integration is validated with synthetic PDF/text fixtures; no actual account or external provider calls are needed.
