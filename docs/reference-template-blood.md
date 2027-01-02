# Local reference-video templates (Blood 0.0.30)

The manual editor's reference-template extractor uses a genuine compiled Blood
core, not a language-model prompt or a JavaScript cut detector. No keys,
credits, render worker, server-side media processing, or audio retrieval are
required. The only network operation is fetching the small same-origin static
WebAssembly artifact; original video frames and samples remain in the browser.
The extractor purposely does not play, extract, copy, or reproduce reference
audio, captions, graphics, or original footage.

## Workflow and constraints

1. Choose a local, browser-decodable MP4/WebM/MOV reference between 0.25 and
   60 seconds (max 100 MiB, 4096×4096). Source files are never changed.
2. The browser samples 48×27 downscaled visual frames at intervals of about
   125 ms, up to 480 frames, holding only a few pixel buffers at a time.
   A bounded visual-difference statistic combines RGB spatial differences and
   a 64-bin color histogram; additional measured luminance, near-black/white
   fractions, edge-weighted centroid and spread, edge energy and left–right
   change balance provide visual signature inputs. Blood receives numeric statistics through a
   fixed-size WebAssembly scratch-buffer interface.
3. Blood estimates abrupt cut boundaries with an adaptive visual baseline,
   short-flash rejection and temporal suppression, retaining at most 23
   candidates for a 24-shot edit. It has no host imports. The browser returns a
   strict, versioned, reusable template containing observed reference duration,
   size and sampling interval, plus approximate reference intervals, cut
   strength, visual-change estimates and editable shot durations. The same
   compiled Blood core refines false cuts around monotonic endpoint fades,
   detects directional two-stage sweeps near a cut, and classifies limited
   entry/exit fades, a short near-entry white flash, apparent zoom/pan/shake
   from spatial moments. Unsupported or weak signals leave a plain cut. Only
   one inferred white flash is allowed per portable template; a mid-shot flash
   is not moved to the entry. Approximate, bounded style parameters are editable.
   These are observable screen-space signatures, not camera pose, exact effect
   identification or original parameters; footage subject movement may produce
   similar measurements. A flattened video cannot reveal arbitrary underlying
   effects, exact optical flow, beat recognition, OCR, original keyframes,
   blend modes, 3D reconstruction, or dissolve/speed-ramp recovery.
4. The user may modify target shot lengths and aspect, download or reimport the
   recipe JSON and bind each placeholder to their own media already imported in
   the editor. The user can replace each slot with locally imported video or an editor-created silent still clip, using the same validated video timeline. The user may select a replacement's start time and constant
   speed manually. Every slot must resolve to an existing local asset with
   sufficient duration. The reference itself is not automatically imported.
   Each style is optional; legacy no-style JSON stays exactly compatible. Applying uses the validated existing editable timeline with bounded generated effects (duration capped to half each shot), with replacement
   audio muted by default, all original files unchanged, and no text/logo/audio
   assets reconstructed. The user explicitly approves replacing the timeline;
   saved device projects stay unchanged.

The template parser rejects arbitrary fields, script/URL parameters, unknown
versions, noncontiguous intervals, mismatched slot IDs and invalid timing. The
existing manual editor's 8 asset, 24 clip, 60 second and 200 MiB total bounds
still apply. Cancellation and playback/export pause abort in-progress analysis;
the wave of media sampling is bounded to 90 seconds and releases its decoder
and object URL on completion or cancellation. Analysis can fail honestly on
unsupported codecs or low-end browsers. No automatic alternative analysis
algorithm silently replaces Blood.

## Build and provenance

- Official source/release: https://github.com/anomalyco/blood/releases/tag/v0.0.30
  (MIT).
- Build tool: `blood 0.0.30 (#b47e811c, store vintage #0a10e4f8)`.
  Linux x86_64 release archive `blood-0.0.30-linux-x86_64.tar.gz`
  SHA256 `634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab`.
  Verify the official release checksums before extracting; compiler/toolchain
  dependencies and caches are intentionally not checked in.
- Local build compiler/linker: Debian LLVM clang 19.1.7 (3+b1) and LLD 19.1.7.
  The Debian Trixie official package index supplied package hashes.
- Blood source: `worker/reference-template-blood/{package.blood,lib.blood}`.
  Runtime license and third-party notices are adjacent to the source.
- Artifact: `public/reference-template-blood-v0.0.30.wasm`, SHA256
  `da8f6da18cf7cae6034f7c8ba0d57090cc68f0699b18222148da19bcb39025a4`.

Rebuild reproducibly with the pinned Blood compiler and LLVM toolchain already
available, no automatic installer:

```sh
BLOOD_BIN=/path/to/blood BLOOD_CC=/path/to/clang BLOOD_WASM_LD=/path/to/wasm-ld \
  sh worker/reference-template-blood/build.sh
```

The compiler's store cache is local. The produced artifact is freestanding
wasm32-unknown-unknown and exposes only its memory, allocator/free, constructors
and cut/style classifiers, has zero host imports, and requires no native execution on
the user's Lubuntu PC. The build runs `blood check`, `blood test --engine vm`
and `blood lint` first. Verify the output hash and run the test suite as part of
any source update. The original cut-only artifact hash was ac45d8d5668076857af3da27ddce7f107ff6360bfdd1ccfb9d5fc8a0685afaf5 (retained in prior revision); the new classifier is a reproducible new artifact, validated by the test hash. Byte-for-byte equality can depend on the compiler/linker.

Run focused validation:

```sh
node --import tsx --test tests/reference-template-blood.test.ts
python tests/reference-template-blood-browser.py
python tests/reference-template-effects-browser.py
```

The browser fixture exercises actual WebAssembly and real synthetic video
sources in a test-only React harness; it does not invoke paid APIs or use
private media. Full application integration is separately verified by the
integrating release team.
