# Independent layer controls

Select an image, V2 video or audio row to find its **Independent layer controls** in the inspector.

- **Hide/Show layer** for images and V2 is reversible; hidden layers stay on the timeline but are omitted from preview/export. Source files and other visual settings are unchanged. The editor skips native bitmap/cache preparation for hidden sources.
- **Mute/Unmute audio layer** persists without resetting gain, trim, speed or fades. Muted sources are not decoded or scheduled for preview/export. Gain remains editable separately when unlocked. Legacy files with zero gain remain silent; this feature does not invent their prior volume.
- **Lock/Unlock layer** protects timeline placement, trims, transforms, motion keys, stack moves and removal. Visibility/mute toggles and unlocking remain available. Undo/redo may restore an earlier complete timeline state. Global base-video duration checks still prevent truncating independent layers; lock is not a file permission or security boundary.
- Images can **Bring forward** or **Send backward** one layer at a time. Higher image index composites in front. A swap cannot move or cross a locked layer. The V1 → V2 → image stack → caption render order is fixed. Audio mix order remains independent. Source media, timing and styles are retained unchanged. V2 remains one bounded muted picture-in-picture, with no V2 audio mixing.
- Flags are optional version-1 project metadata; absent means visible/audible/unlocked, and false canonicalizes to absent. All operations are single undoable timeline mutations. Account/device storage remains unchanged; no migration, new API or upload.
- Unit tests: node --import tsx --test tests/manual-editor-layer-controls.test.ts. Native desktop/mobile shared preview and decoded export: MEGAN_MANUAL_QA_URL=http://127.0.0.1:PORT python tests/manual-editor-layer-controls-browser.py.
