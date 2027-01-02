# Use sound effects and images without a browser download

Both Video Studio's Find assets/SFX and the Manual edit asset assistant
expose **Use in editor** and **Save for later** for supported direct
source-bound files. Each action requests explicit confirmation that the
original source and usage rights were checked (ordinary sound effects,
not music). No server proxy, paid provider, upload, new route or DB migration.

- **Save for later:** validated source bytes and source/claimed license
  metadata go into the existing account-scoped private IndexedDB asset
  library. No download dialog, Downloads file, browser link click or
  project change. Open Saved assets to preview, use, remove, or optionally
  download later. Existing explicit Download and Download again actions
  remain available for users who want an exported file.
- **Use in editor (inline):** the explicit action loads the supported
  image/audio directly into the current local project and places it on
  a separate image/audio layer at the current playhead. Selected asset
  bytes are validated, fingerprinted and natively decoded before
  placement. It requires base footage, capacity and at least 100 ms
  of remaining timeline time. If placement fails the project and its
  media bin remain unchanged. A separately saved library item is not
  created by direct use. Source title, creator, license, source URL and
  credit stay with the imported project media even if no copy was saved
  in the library, and are visible under Source & credit in the media bin.
- **Use in editor (standalone Find assets):** a single account-bound
  pending local transfer opens Manual edit. If a project is already open,
  it remains open and untouched. Otherwise choose a saved or recovered
  project, or create a new one in the existing gallery. Add base video if
  needed, set the playhead and explicitly press Add at playhead. Cancel
  transfer releases the pending selection without modifying any project.
  Pending transfer is in-memory, not a saved project or library item.
  Account changes clear pending transfers; a separate guest workspace
  cannot receive a signed-in account's media.
- **Use saved file:** selects verified bytes directly from the local
  library and uses the same placement/transfer path. No source re-fetch or
  OS file selection. A loaded matching preview can also be reused for
  Use/Save without fetching it again; no background fetching.
- Browser-based media access may be blocked by CORS, type/size or source
  restrictions; the original source remains available for manual review.
  Freesound's supported audio is an indexed preview, not the verified
  original recording. The index license is not a guarantee; no protected
  music may be used through this workflow. Device storage quota and editor
  limits are enforced. Nothing is uploaded or cloud synced; browser data
  deletion can remove projects and saved files.

Tests: tests/editor-asset-transfer.test.ts covers direct nonpersistent
preparation, exact bytes, source/format/license/cancel rejection, project
metadata validation and safe display-only links. The browser fixture
tests/editor-asset-transfer-browser.py exercises real Video Studio,
project gallery and independent audio tracks on desktop and mobile using
simulated source/API responses and original synthetic noise (no actual
provider, paid request or copyrighted music). Existing native renderer
and project storage tests apply to the same project model.
