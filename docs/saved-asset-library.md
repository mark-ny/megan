# Saved asset library (device-local)

The existing Openverse asset finder has a **Saved assets** tab. Users explicitly
confirm the source/usage rights before each supported download. Megan stores the
same validated bytes in the local asset library and downloads those bytes. The
library keeps the result title, creator, claimed license/version, license link,
source link, credit, file type, size and SHA-256 fingerprint. Freesound previews
remain labelled **audio preview**, not originals. Openverse metadata is not a
rights guarantee; verify the source. No music-search or protected-recording
retrieval was added.

- Supports PNG, JPEG, WebP, MP3 and OGG through the existing source-bound,
  no-redirect CORS downloads. If the source only supports an external link,
  Megan cannot fetch/save it automatically.
- The private library also accepts user-selected local PNG, JPEG, WebP, MP3,
  OGG or WAV after rights confirmation. Imported metadata says user-provided;
  preserve original license/attribution independently.
- 60 records or 150 MiB per device account, 25 MiB/file, checked before writes.
  Remote results deduplicate per type and source ID; local imports deduplicate
  by exact SHA-256 and MIME. If a remote source ID changes bytes, its prior copy
  is preserved until the user explicitly removes it.
- Metadata and bytes are separate stores in IndexedDB with compound scope/ID
  keys, one read/write transaction for saves/deletions, and quota/abort rollback.
  Loading checks type, byte size, signature and exact digest. Account scope is
  browser-local segregation, not encryption or cross-device cloud sync. Guest
  data stays separately scoped. Clearing site/browser data can lose the copies.
- Preview, download again, local filter/search, saved attribution and explicit
  removal do not need another Openverse request. A failed library save does not
  block downloading the already-verified file; the UI distinguishes that error.
- The editor assistant can reuse this finder via the optional
  `externalSearch: {requestId, kind, query, license}` prop; a new explicit
  request uses the existing authenticated free asset endpoint and cancels the old
  search. Account owners are not required to leave the editor. The reusable
  SavedAssetLibrary can hand an explicitly selected verified File to a compatible
  consumer using `onUseAsset(file, metadata)`; without a consumer, preview and
  download again remain available. The current manual timeline accepts videos
  only, so no automatic insertion of unsupported image/audio tracks is shown.

No new remote storage, provider credentials, migrations, API routes or paid
fallback. Test the browser storage with `python tests/saved-assets-storage-browser.py`
and the shared React fixture with `python tests/saved-assets-ui-browser.py`.
The broader `tests/openverse-browser.py` verifies integration in actual video and
image studio pages using synthetic mocked media, not live provider uploads.
