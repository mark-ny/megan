# Motion keyframes (video and image layers)

## Use

In Video Studio → Manual edit, select a video clip or image overlay and move the playhead into that layer. Open **Motion keyframes** in its inspector. Add a keyframe at the playhead to capture the current pose. Move to another time and add a keyframe, or change an existing animated layer's transform sliders (and image-canvas move, resize or rotation handles) to author the pose at that time. Each edit is undoable; canvas drafts only commit when the gesture ends.

Select a key marker to seek to that time. Edit its time in seconds relative to the selected layer, horizontal/vertical position, scale, rotation, opacity and outgoing easing, and apply. Removing/clearing keys does not alter source files: clearing motion returns to the layer's static visual settings. Key markers are UI only, never recorded. Fit, crop, color and procedural template style remain independently editable; the existing motion presets compose with authored transforms.

## Time model and limits

- A portable version-1 project optionally holds 12 transform keys per video/image layer and 96 total keys per project. Each key contains a normalized integer time tick (0–1,000,000; 0 is the layer start, 1,000,000 its end) and the five validated visual values. Unkeyed legacy projects remain unchanged.
- Keys use linear, cubic ease-in, ease-out, or ease-in-out interpolation over the outgoing segment. Pose holds before the first and after the last key. Rotation interpolates the numeric angle rather than guessing a shortest arc.
- Trim, speed changes and image-duration changes proportionally retime **the motion within the layer** (normalized ticks stay the same); moving the layer does not alter its internal motion. Splitting preserves the boundary pose and portions of the outgoing easing curve, within bounded fixed-point/tick precision. Future manual stepped speed ramps may slice these same motion subcurves; freeze/ramp are not released in this candidate. The usual restrictions on trimming past independent image/audio/V2 layers remain in force.
- Video scale remains .25–3; image overlay scale remains .1–5. Position, opacity and rotation keep their existing supported ranges. Resetting a keyed transform authors the pose at the current playhead; use Clear motion keys to return to static transform behavior.

## Blood and rendering

The reviewed same-origin Blood WASM creative math kernel evaluates cubic easing using bounded fixed-point scalars. It is checked against the deterministic bit-for-bit TypeScript fallback before use. The same shared evaluator is called by the native canvas preview and local export, including crop-aware image geometry. When Blood cannot load, the inspector tells the user that the deterministic TypeScript fallback is active. No media or project data enters the WASM kernel; no remote AI, paid API, external upload, migration or new serverless function is required.

This release provides first-class bounded transform keyframes, not generic effect/filter parameter tracks, optical flow, spline editor, or arbitrary CapCut effect reconstruction. Browser capture/export remains subject to existing native quality guards.
