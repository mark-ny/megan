# Manual editor device project library

This upgrade keeps manual editing local. It does not use AI credits, an external
worker, network storage, or cloud synchronization. Device storage is scoped by
guest or signed-in account ID, rather than encrypted against other same-origin
browser scripts. Clearing browser data may remove it. Download the finished
video separately; the library saves the editing timeline and original source
media, not an encoded export.

## Persistence limits and compatibility

- Existing `Save device`/`Load saved`/`Delete saved project` APIs continue to use
  the single legacy record. Opening the new library upgrades the IndexedDB
  schema in place without fetching, reading or converting legacy media. Load an
  old save and explicitly save it to a named library slot to add it there.
- Six explicit project slots plus one separate recovery snapshot per account or
  guest. A new slot requires an explicit creation action; it never evicts an
  existing slot. Recovery is not a saved project and cannot overwrite one.
- A 500 MiB unique-source budget applies to the new library, independently of
  the legacy record. Existing per-project media limits continue to apply.
  Browser storage quota may be lower. Quota failures leave the previous valid
  snapshot intact; explicit deletion releases unreferenced media.
- Source blobs are addressed by SHA-256 digest and MIME within each account
  scope. Same bytes shared by multiple projects or recovery are stored once.
  Every newly encountered immutable Blob is hashed once per session, sequentially
  (bounded by the existing per-file limit). Further timeline-only saves reuse
  that hash and make no media writes. Stored metadata, media and reference-count
  updates are atomic. Loading validates asset metadata and byte size/MIME;
  this is not an independent full cryptographic integrity scan of disk data.
- Revisions are optimistic concurrency guards, not a retained version-history
  archive. A stale tab cannot overwrite a newer revision or silently discard its
  recovery. If another tab has already changed a snapshot, reload before trying
  again. Identical snapshots do not increment their revision.

## API integration

`listLocalProjects(scope)` returns lightweight summaries; call
`saveLocalProject(scope, project, assets)` to create and pass
`{id, expectedRevision}` to update a loaded slot. `loadLocalProject(scope,id)`
returns validated media and project plus the summary. Use
`deleteLocalProject(scope,id,expectedRevision)` only after explicit confirmation.

Recovery uses `getLocalRecovery`, `saveLocalRecovery`, `loadLocalRecovery`, and
`clearLocalRecovery` with the same scope. The first recovery write uses a `null`
expected revision; subsequent writes use the last returned revision. If an
existing recovery is present when opening a workspace, show restore/discard
choices before replacing it. Do not auto-save an untouched or empty editor.
Debounce committed project or media changes, serialize saves, keep the exact
saved revision, do not trigger on playhead/preview/typing changes, and cancel
queued writes when leaving the scope. Account switches must clear prior-scope
visible state. Display any failure rather than claiming a successful recovery.

## Regression

Run `python tests/manual-editor-project-library-browser.py` from a checkout with
existing dependencies and Chromium (`CHROMIUM_PATH` can select its binary).
The test bundles the storage module, blocks external requests, and exercises
real IndexedDB v1 to v2 migration, concurrent revisions, account separation,
content-addressed deduplication, explicit deletion, simulated quota rollback,
slot limits, and reload persistence. It does not upload any media.
