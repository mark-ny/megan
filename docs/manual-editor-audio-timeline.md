# Direct audio editing on the manual timeline

In Video Studio → Manual edit, open a local project and import a compatible audio file or copy it from Saved assets. Place it at the playhead as before.

- **Move:** drag the audio bar horizontally with a mouse or touch. The output time and source range stay bounded by the main video duration. The selected audio bar shows its gain and rate. Click the bar to select it without moving the playhead.
- **Trim:** select the audio bar, choose **Trim edges**, and drag its left/right handle. Trimming adjusts the source range and preserves the opposite edge and playback rate. Extending can recover available source; it cannot invent audio.
- **Stretch:** select **Stretch edges** instead. Drag the boundary to change the audio output length while keeping exactly the same source range. Playback changes from 0.25× to 4×; pitch changes too. An exact Output length field is available in the inspector. Pitch-preserving processing is not supported.
- **Gain:** use the inspector Volume range (0–200%). The selected percentage updates while dragging; releasing applies it directly with one undo entry. Keyboard changes apply directly too. Above 100% gain can clip when mixed with source audio. Mute and Restore volume toggle silence/last selected gain (100% default when no earlier audible value is available).
- **Precision:** select a larger Timeline zoom (up to 400 px/s) for short sound effects. Scroll horizontally on the blank timeline area. Focus the audio bar or an edge handle and use Left/Right (50 ms), Shift+Left/Right (500 ms), Home/End (clamp to boundary). Escape or touch cancel discards an active drag. Each successful drag is one undoable edit; the original files remain unchanged.
- **Playback/export:** explicit Play previews the actual source trim, placement, volume and rate. Export records the same local mix; audio fades operate on output time. Project saves retain timing and gain. All operations are device-local and independent of AI quota; no new backend, API key, upload or paid service is required.

This is direct audio clip manipulation, not automatic beat snapping, pitch-preserving stretching, volume automation or a full replacement of a professional desktop DAW.
