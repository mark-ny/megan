# Manual Image Studio

Open **Image Studio → Manual edit**. Import a local, still PNG/JPEG/WebP
(up to 25 MiB, 4096 px maximum source edge and 16M source pixels); or open
an existing generated/saved image in the generation tab and choose
**Use current generated image** in the editor. Original bytes and existing
account images remain unchanged.

The editor has a single nondestructive source layer, shared Canvas2D preview
and export graph, and these controls:

- Drag on the canvas to position the image, use the corner handle to resize
  proportionally and the round handle to rotate. Handles also accept arrows;
  canvas arrow keys move and plus/minus resize.
- Pick square, portrait, story or landscape output presets, or a custom canvas
  size (64–2048 px per dimension). Fit shows the source; Fill crops to canvas,
  with editable pan, scale and rotation. Canvas may be transparent/white/black.
- Adjust opacity, brightness, contrast and saturation; compare original;
  undo/redo and reset adjustments.
- Download actual PNG (transparent when selected) or JPEG (transparent areas
  fill white). Actual encoded dimensions are locally verified.
- Explicitly save one editable device draft per signed-in account or guest
  scope. Reopen it after navigation or browser reload; delete the device draft
  without deleting the current canvas. This is browser-local IndexedDB, not
  cross-device sync or encrypted cloud storage.

Original generated-image account save/reopen and Drive export remain as they
were. The editor does not upload any original or edited bytes, invoke AI, or
automatically save edited images into the generated-image cloud library.
Export edited output explicitly to the device. No multi-layer composition,
AI background removal, image animation, or arbitrary source-crop polygon is
included. Crop is editable canvas framing.

CapCut public reference (workflow inspiration, no copied asset or UI):
[photo editing from crop to export](https://www.capcut.com/resource/how-can-i-edit-my-image-online-capcut).

Verification:
```sh
node --import tsx --test tests/local-image-edit.test.ts
MEGAN_IMAGE_PROOF_DIR=/tmp/image-editor-proof python tests/local-image-editor-browser.py
```
The isolated actual React component browser fixture tests native Canvas pixels,
direct pointer and touch editing, resize/rotation, undo/redo, actual PNG/JPEG
download, account-scoped IndexedDB save/reopen, original bytes, and zero
external requests; no AI provider traffic.
