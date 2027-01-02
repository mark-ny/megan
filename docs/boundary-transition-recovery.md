# Original dual-source transitions: isolated recovered candidate

Rebuilt after workspace reset from live baseline
`c45e6612703d3cc8ac188ed417ac2545b0ea9d58`. This is new local source,
not a claim that the prior unpublished source survived. No existing
files on main are modified. Existing entry/exit fades and wipes are
single-source; this candidate provides actual dual-source overlap math,
draft state and a native decoder adapter, not full template reconstruction.

The separate Blood 0.0.30 source was freshly compiled from verified release
archive SHA-256 634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab.
Debian Clang/LLD 19.1.7 (3+b1) packages were locally extracted after checking
the signed official Trixie InRelease, matching Packages.xz digest and all
package hashes. No system install or automatic fetched script.
Artifact `public/transition-blood-v0.0.30.wasm` is 744 bytes, SHA-256
693875ff66b0864534fabef0ecc5f9605aaa10eebd296c088558d87eb37b13b8, matching
the previous measured artifact. Zero imports; fixed scalar ABI, 1,114,112
byte memory, exact SHA check before execution. The prior creative/reference
artifacts remain unchanged. Seven original transitions (crossfade, two dips,
two wipes, two pushes) with four cubic/linear easing modes, exact integer
fallback parity; no arbitrary imported effects or protected tracks.

## Dedicated document and clock

The existing sequential project remains intact. A separate
`megan-boundary-edit` document contains validated base snapshot, adjacent
cut recipe and exact used source SHA-256/metadata; explicit JSON save/open
rejects missing, changed or relinked media. The legacy project parser
rejects this envelope. Recipe max 23 transitions in ordered adjacent pairs,
100–1000ms and half either clip max; rejects unsupported audio (any nonzero
source volume) and absolute tracks (even muted/hidden). No silent data loss.
Draft controls are unmounted until renderer integration; preview/export
disabled without an explicit renderer. Undo/redo is bounded at 20 steps.
Account-scoped library record integration remains future work; JSON
document is not a copied media archive.

The overlap clock reduces total output by transitions. A 24fps integer
microsecond frame schedule supplies both exact source IDs, trim-relative
times/speeds and transition progress in half-open overlap windows. The
native provider separately verifies original local Blob digests, metadata,
seek time and VideoFrame construction; two distinct opaque 360p surfaces
use the existing one-source transformation/motion/style compositor. Both
must complete before painting; stale/missing/cancelled second source cannot
paint the target. Source rasters bounded to 2.1MP, source video/URLs and
canvases disposed on failure/close. The authored VideoFrame timestamp
is output time, not measured source PTS.

The dedicated browser preview and deterministic offline encoder should
both call the adapter using the same authored frame schedule. Existing
timing encoder's frame plan can use this structural superset; its VP8
packet timing/verification/mux contracts remain unchanged, with exact
digital silence for the **shortened** duration in this explicitly muted
mode. Do not use ordinary sequential export or silent fallback if the
dedicated renderer is unavailable. Non-muted source overlap and layer
rebasing require independent explicit design. Native encoding and
account-scoped persistence are not wired yet.

## Evidence and run instructions

```sh
BLOOD_BIN=/path/to/blood BLOOD_CC=/path/to/clang BLOOD_WASM_LD=/path/to/wasm-ld \
  sh worker/transition-blood/build.sh
node --import tsx --test tests/manual-editor-boundary-recovered.test.ts
# Only in exclusive browser QA slot:
python tests/manual-editor-boundary-native-browser.py
```

Actual local Blood check/VM tests/lint and WASM compilation succeeded.
Focused tests use the actual freshly compiled artifact and independent
fallback equations over 8,736 plans, strict source-bound JSON, immutable
undo/redo, 24fps clock, stale/cancelled frame guards, native optional Canvas
pixels/odd-width seams. A separate native browser provider fixture is
prepared but **not yet run**, and no encoded native output or public editor
feature is claimed.
