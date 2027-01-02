# Local Blood creative math and original color looks

Megan includes a separate original, freestanding Blood-compiled numeric kernel
for creative controls. It is not the prior Blood reference-template inference
module, does not replace that module, and does not load media or execute code
from a project. It only receives normalized progress and a whitelisted easing
ID. The actual Blood math is used when available by the original color look intensity. Motion and stepped speed integrations are separate candidate milestones pending native acceptance tests. No AI model, credit,
external upload, new serverless function or worker is required.

## Original color looks

In the manual editor, choose a base clip and expand **Transform & color**, or
select an image overlay. Under **Original color looks**, choose Neutral, Muted
cinema, Vivid, Mono detail, Soft light or Low key; choose intensity and apply.
They are original bounded brightness/contrast/saturation combinations, not
proprietary filters, imported LUTs, film-stock emulation or arbitrary VFX.

Intensity is interpolated from neutral using Blood's smooth cubic easing and
snapped to the existing inspector's 0.05 steps. Application writes the same
validated editable numeric controls that the native compositor already uses
for preview/export; no effects are applied to the original media file. Changes
remain undoable and stored in the project's local timeline. Other transform
values (including opacity, position, crop, rotation and timing) are preserved.
At 0% all three color adjustments are neutral. The Neutral preset clears color
adjustments alone. Canvas filter support is required, otherwise the preset
controls are disabled.

When the pinned module cannot load, the original color looks explicitly label
their equivalent local fixed-point math fallback. No hidden paid or remote
fallback is attempted. If a Blood call returns an invalid result, the preset
fails without changing the project. Previously saved numeric look values do
not need WASM on playback or export. This is not chroma key, LUT/HSL/curves,
motion tracking, optical flow, automatic background removal or a full effects
catalogue.

## ABI and guards

`creative_ease(progress:u32, kind:u32) -> u32`: progress and result use
0..1,000,000 fixed-point integers; modes 0 linear, 1 cubic-in, 2 cubic-out and
3 symmetric cubic-in-out. The native Blood source rejects unrecognized modes
or progress with an out-of-band value 1,000,001. With p in ticks and q=1,000,000-p,
`cube(x,f)=floor((f*x*x*x+500000000000)/1000000000000)`. Cubics use 64-bit
unsigned arithmetic; the largest numerator fits. This preserves fixed-point
parity including rounding instead of accumulating iterative interpolation error.

The TS API `loadCreativeBloodKernel(signal?)` returns a frozen synchronous
`ease(progress,kind)` function after checking the exact SHA-256, byte length,
zero imports, exact export ABI and fixed memory size. It sends only an
anonymous same-origin static asset request, with bounded response size and
abort support. Progress is rounded to ticks, output is checked and converted
back to 0..1. No function pointers, arbitrary address or user executable data
cross the JS/WASM boundary. Tests compare 40,016 actual WASM samples with the
independent scalar cubic equations, tolerance 2.1e-6, and compare every preset
at all integer intensities to the equivalent local math exactly.

## Build and provenance

- Official Blood source release: https://github.com/anomalyco/blood/releases/tag/v0.0.30 (MIT).
- Pinned audited local compiler: Blood 0.0.30 (#b47e811c, store vintage #0a10e4f8).
  Compiler archive SHA-256
  `634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab`.
- Clang and LLD 19.1.7; no automatic tool download/downloaded scripts.
- Separate Blood sources: `worker/creative-blood/{package.blood,lib.blood}`.
- Compiled artifact: `public/creative-blood-v0.0.30.wasm`, 418 bytes,
  SHA-256 `8a11ce928c29e4e266bc13d9c05f426ee6453531675c7e71fc588fa001f48955`.
  Two pinned build commands yielded identical artifact hashes. Zero host
  imports; exports memory, constructors, trap pointer and scalar
  creative_ease only. Initial memory is 1,114,112 bytes, checked on every call.
  No JS-accessible allocator or pixel buffers.

```sh
BLOOD_BIN=/path/to/blood BLOOD_CC=/path/to/clang BLOOD_WASM_LD=/path/to/wasm-ld \
  sh worker/creative-blood/build.sh
node --import tsx --test tests/manual-editor-creative-blood.test.ts tests/manual-editor-creative-looks.test.ts tests/manual-editor-visual.test.ts
MEGAN_MANUAL_QA_URL=http://127.0.0.1:4223 python tests/manual-editor-creative-looks-browser.py
```

The build runs Blood typecheck, VM tests and lint before compiling; native
Blood tests were also run separately. The browser fixture is for an existing
local Next server, checks the actual compiled artifact response, visible RGB
pixel changes in base/overlay preview and the downloaded native video, undo,
unchanged source files and no remote model/media requests. The integration
release should record the browser result separately; these docs do not assert
production verification.
