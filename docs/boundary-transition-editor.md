# Boundary transition editor integration candidate

This isolated patch is based on the tested timing-on-audio tree (exact source
hashes in the checkpoint base lock). The previous native provider all-frame
proof is unchanged: actual 84 frames in the 3.5-second crossfade schedule,
12 actual Blood overlap frames, max RGB component deviation from ideal
3.001 at the midpoint sequence; no remote requests, source bytes untouched,
native decoders removed. This full editor/encoded-output candidate subsequently passed the native QA
listed below against exact published timing main 6119f76796e275baf314fda4fb3facc8f785ac6b.
This candidate has not been deployed.

## User workflow

Manual editor → **Boundary transitions** when at least two eligible base
clips are present. It explains why the initial mode is unavailable; every
base clip must be explicitly muted, all independent/caption layers must
be absent even when hidden/muted, and local source rasters must be up to
1080p. It never automatically strips tracks or changes volume. The ordinary
editor/library stays mounted and inert while the separate draft is open,
base playback stops, and it is restored unchanged on return. This preserves
the original project and library selection/undo state.

In the dedicated mode, choose an adjacent cut, transition and curve,
100–1000ms (at most half either clip). Apply to separate draft, undo/redo,
render selected frame or play the authored preview at available decoder
speed. The shortened output duration is shown. Export deterministic 360p
WebM with digital silence. Actual Blood math must load for preview/export;
no fallback to ordinary sequential export. Save draft JSON explicitly, and
reopen that document from the same unchanged base edit with matching
source IDs, SHA-256 and metadata. The JSON does not embed media. Returning
with unsaved changes prompts before discarding the draft. This is explicit
file persistence; independent account-scoped boundary slot persistence
remains future work. Account-scope changes close the draft, original base
record stays unchanged.

## Exact shared native clock and encoder

The verified transition draft/clock plans each frame at exact 24fps authored
integer microsecond timestamps. Preview and the new `exportBoundaryDraft`
use the same `renderBoundaryOfflineFrame` and verified two-source native
provider; all source bytes, dimensions and seek checks remain. The actual
Blood module is mandatory for any overlap. Video raster output is native
360p (640x360, 360x640 or 360x360), no remote service/AI/model/upload.

The existing timing encoder gained a generic internal trusted draw callback,
`encodeOfflineFrames`, used by both ordinary sequential timing export and
boundary export. The native VP8 configuration, packet timestamps/durations,
keyframe cadence (24), flush batching (12), size cap, guard checks and cleanup
remain. Ordinary source preparation/overlays/seek/native VideoFrame and
drawManualFrame are retained; only the callback extraction and exports
of existing Opus/decoded-frame verifier helpers change. The existing WebM
mux, native wait/seek helpers, audio renderer and ordinary editor/export
behavior otherwise remain unchanged. Never provide project executable code
as a renderer callback.

Boundary export independently revalidates exact source bytes and draft,
uses a shorter authored frame schedule, native Opus encoding of exact
rounded digital silence (since every allowed source is explicitly muted),
strict native packet/mux duration, decoded video frame and audio channel/
sample count checks, and near-zero decoded sample amplitude guard. No actual
source audio is uploaded/dropped by policy; unsupported audible/layered
projects must remain ordinary edits. Existing audio+layer rebasing and
crossfade still require separate future design.

Preview/export cancel on hidden tab, native timeout, close or explicit cancel;
no output on incomplete/digest/source/clock failure. Decoder/encoder resources
and object URLs released. Actual source time seek observations are not
claimed as native measured source presentation timestamps; authored output
frame clock is exact, source decoder verification stays bounded.

## Validation and pending proof

Nine focused tests passed: the six prior recovered tests (8,736 actual Blood
plans, source-bound JSON, exact overlap clock, cancelled/stale second frame
guard, native Canvas RGB/seams, initial draft controls), three new tests
(eligibility without modifying layers, exact shortened silence sample count,
shared VP8 encoder host mock proving old clock/config/keyframes/cleanup).
Scoped TypeScript typecheck passed including UI and timing helpers; proof-only
Next type declarations are separate from production source.

```sh
node --import tsx --test tests/manual-editor-boundary-integration.test.ts tests/manual-editor-boundary-recovered.test.ts
# After exclusive native slot + actual release candidate build:
MEGAN_MANUAL_QA_URL=http://127.0.0.1:4223 CHROMIUM_PATH=/tmp/chromium python tests/manual-editor-boundary-editor-browser.py
```

Prepared browser fixture uses actual editor UI to reject unmuted clips,
apply/undo/redo crossfade, render native midpoint, save JSON, return to
original (unmuted-state guard checked), reopen same draft, download native
WebM, independently FFprobe 84 frames and 3.5s timing, decode all RGB frames
and actual 168,000 silent samples. It also checks actual Blood binary hash,
source SHA parity and no remote model/media calls. It passed at desktop 1440 and mobile 390: actual Blood midpoint [126,0,128],
84 native frames with authored PTS verified (<=1.1 ms mux rounding), exact
3.5 seconds, all decoded RGB frames and 168,000 decoded silent PCM samples,
undo/redo, save/reopen, unchanged original and two pinned WASM loads each.
525 regression tests, full TypeScript and production Next build passed.
All six ordinary direct native timing modes were byte-identical to the
exact timing baseline, and existing timing UI freeze/ramp passed both
widths. Three ordinary UI outputs were byte-identical; baseline mobile
ramp had one late red source frame at its authored transition (frame 96),
where candidate preview/export output was the expected green, plus tiny
VP8 residue within that GOP. Both outputs passed original timing assertions
with unchanged PTS/PCM, and decoded PCM hashes were identical. This is
local candidate QA, not a production deployment confirmation.
