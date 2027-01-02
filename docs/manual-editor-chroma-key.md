# Local V2 chroma key

In Video Studio → Manual edit, import a base video for V1, then import and
place a local video as a V2 overlay. Select the V2 clip and expand **Chroma key
(green screen)**. Choose a saturated screen color, whole-percent tolerance
(0–60), edge softness (0–40) and dominant-channel spill reduction (0–100),
then **Apply chroma key**. The editor rebuilds the bounded local V2 alpha
frame cache before playback/export. Move the playhead into the V2 span to
inspect the result. **Remove chroma key**, Undo and Redo restore the relevant
settings; saved named projects retain the optional recipe, not altered source.
The base video shows through the keyed regions. Crop, transforms, opacity,
timing, hidden/locked state, and compositing order remain separate.

The algorithm uses per-pixel source RGB normalized by the largest channel;
maximum absolute normalized channel difference is quantized into 256
distance bins. This removes darker shades of a similar screen hue, including
shadows. Tolerance maps the fully removed interval; softness maps the
transition to the fully preserved interval using the original Blood cubic
ease-in-out. Existing source alpha is multiplied by the matte; pixels with a
zero resulting alpha are cleared. A unique dominant screen channel can be
reduced toward the greatest other channel in partially transparent pixels
only. Black has no chromaticity and is preserved. Highly desaturated screen
color choices are rejected. Similar-colored foreground details may vanish;
this is neither AI segmentation, automatic tracking, arbitrary masks, nor
a guarantee of professional keying with uneven illumination or heavy spill.

## Blood and render behavior

The verified existing freestanding Blood kernel is loaded as the same-origin
static `creative-blood-v0.0.30.wasm` asset. Only 256 scalar progress values
cross its zero-import ABI. Every result must match the exact integer local
fallback; no media pixels enter WASM. If the static artifact cannot load,
the UI explicitly labels the equivalent local math fallback; the matte
is identical. Invalid runtime parity fails closed. See
[Blood creative math](creative-blood.md) for its exact source/compiler/hash.

Keying is processed once per sampled frame before ImageBitmap caching.
The ordinary no-key opaque path remains untouched. Both native preview and
normal/offline timing export reuse the same renderer and bounded cache
preparation function. V2 remains one muted video overlay, 0.1–6 seconds,
24fps, at most 144 frames/48 MiB nominal RGBA and a 480px cached long edge.
An extra temporary RGBA readback for one cached frame is bounded by that
size; no repeated full-frame reads during playback. Applying settings may
take seconds; the existing 35s preparation deadline and cancellation remain.
The output is an editable recipe and local composited footage, not a
transparent-background video export or a source file modification. No
new network provider, paid tools, uploads or serverless operation.

## Verification

```sh
node --import tsx --test tests/manual-editor-chroma-key.test.ts tests/manual-editor-v2-model.test.ts tests/manual-editor-layer-controls.test.ts tests/manual-editor-video-crop.test.ts
MEGAN_MANUAL_QA_URL=http://127.0.0.1:4223 python tests/manual-editor-chroma-key-browser.py
```

The first suite checks strict additive storage, geometry/cache compatibility,
source alpha and spill, lock/clear, monotonic matte, and actual compiled Blood
versus local math parity at 29,952 samples. The browser fixture generates
original red V1 plus green-screen V2 with a blue subject that changes sides;
it checks the actual canvas preview, selectable screen color, Undo and remove,
save/reopen, native downloaded export RGB, muted V2 PCM, source hashes and
absence of remote requests. It needs a local Next server and native browser.
No claim about production deployment or passing browser tests is made here.
