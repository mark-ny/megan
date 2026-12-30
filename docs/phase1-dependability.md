# Phase 1 dependability and private workspace

## What works
- Signed-in chat generation saves a recoverable placeholder, then coalesces changed partial output at 5-second intervals only when the previous account-history request is no longer pending. Final, interrupted, and clarification states continue through the existing revision-checked encrypted history. A reload can restore the last confirmed checkpoint, but does not trigger hidden work or guarantee that the upstream job continued. Recent unsynced tokens may be lost; the history status reports failed saves. Continue/Retry is an explicit user action. Task attachments, source excerpts, instructions, and current free rotation state are retained. Retry resets the rotation state deliberately.
- The server retries **model selection**, not inference, when older whole conversation turns make every current verified free model ineligible. It progressively removes only older complete turns from the provider request, preserving the original task, exact current answer tail, continuation instruction, clarification and attachments. The full chat remains unchanged. No paid fallback.
- Projects save names, instructions and extracted text (not original document binaries) to the signed-in account. PDF/text extraction uses the existing local parser. Select documents, project instructions and optionally manually managed memory in Projects, then stage and review the snapshot in chat. No automatic memory extraction, provider access or attachment forwarding. Limits: 20 projects, 12 files each, 160k extracted characters/file, 1 MB account aggregate. Project instructions use explicit user-level guidance; references stay untrusted.
- The Chat Artifact code pane keeps up to 8 recent versions per assistant message, retaining the original generated code separately. Save Version or close the edited preview to store a changed version; reopen and select a version or the original. Account conversation sync limitations still apply. It does not execute code.
- The skills library preserves Markdown/JSON and existing full pack support, adds version-qualified manual copies and a searchable owner-private Macro catalog. GitHub import checks exact catalog commit and Git blob SHA before showing parsed guidance; version-qualified imports do not overwrite a differently pinned version. Skills never install or execute scripts.

## Deployment prerequisites
Apply `migrations/006_account_projects.sql` through the approved migration owner to the dedicated account database, not the legacy conversation database. Runtime account role must be the existing `megan_vault_runtime` role; forced owner-scoped RLS and CAS revision protect the encrypted workspace. Without the migration, the Projects panel explicitly reports unavailable without overwriting content.

Optional private Macro catalog configuration (not necessary for .md/JSON imports):
- `MEGAN_MACRO_ACCOUNT_ID`: verified account UUID explicitly authorized for private catalog access (not an email address).
- `MEGAN_MACRO_CATALOG_JSON`: verified metadata-only catalog matching the exact repository commit/tree and blob hashes.
- `MEGAN_MACRO_GITHUB_TOKEN`: server-only read-only credential restricted to the repository. Never paste into chat or expose via client bundle. Without it, metadata can be viewed but instruction inspection is disabled. Without an explicit authorized owner UUID the endpoint refuses everyone.
The catalog is deliberately not bundled into public assets; root can provision the complete 130-entry snapshot only after verifying pin and authorization.

## Verification
New mocked tests cover checkpoint and version round-trip, exact attachment snapshots, bounded project validation, account/origin/revision isolation, and 32k model-context compaction on a previously failing long-history request with continuation and attachments. No real model/provider calls, credentials or database writes.
