# Direct image overlay canvas controls

Open **Video Studio → Manual edit**, add a base video, then add or retrieve an image and place it at the playhead. Select an active image layer in the timeline or click the visible image on the composite preview. Selection chrome appears only while the image is active at the playhead and the editor is paused.

- Drag the image or its center handle to place it. The preview uses the actual rendered image, not a CSS substitute.
- Drag any corner handle to resize uniformly around the image center.
- Drag the circular top handle around the center to rotate.
- A selected image's outline and handles use the same native geometry as export, including the source crop and fit/fill from the inspector. On very small or partly off-canvas images, the handles are positioned/clamped to remain accessible inside the video canvas.
- When the image or center handle is focused, arrows nudge position, Shift+arrows move farther, and plus/minus resize. Arrow keys on corner handles resize; arrow keys on the rotation handle rotate (Shift uses larger steps).
- Escape, touch cancellation, a changed project or resizing the viewport during a gesture cancels the transient draft. Each completed gesture is one undoable change. During a drag the preview draws the draft through the real compositor without committing a project, saving an intermediate edit or changing image timing. Original media remains unchanged.
- Crop source edges, change fit/fill, opacity, color and exact values in the image overlay inspector. Timeline handles change the image layer's time span only. The selection outline and handles are UI chrome and never enter the recorded output.

The existing Image Studio remains separately available. This is direct manipulation of still-image overlays on the Manual edit canvas, not masks, freeform AI segmentation, or arbitrary video-layer transforms. Local export remains browser-dependent; supported formats, quotas and other media limits are unchanged.
