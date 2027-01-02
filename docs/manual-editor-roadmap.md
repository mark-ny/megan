# Manual editor roadmap (CapCut documented feature-family audit)
This is a staged engineering list, not a clone of CapCut or a promise of all paid or proprietary effects. Device-local, free manual editing is always the baseline. This foundation release has implemented several original features; the remaining capability families must be built, verified and released separately.
## Current slice candidate (do not call released until production verification)
- A1 compact workspace/phone arrangement (still not a true docked multitrack workstation); A4 frame-step keyboard navigation, A5 shortcuts, A6 zoom, A7 local thumbnails and strips (not searchable media grid).
- B2 drag reorder, not edge trim handles; B5 estimated transient markers, not persistent manual markers; B8 keyboard editing subset, not clipboard/duplicate/grouping. Single contiguous V1 + CC remains.
- D1 fit/fill; D2 scale, position, rotation; E3 opacity but not blend modes; F2 brightness, contrast, saturation (not full exposure/tonal correction); G2 size only; G3 colors/opacity/background, not effects; G4 top/center/bottom placement, not directly draggable text.
- H3 local audio waveform; H12 estimated transient ticks, not exact beat grid. I1 autosave recovery; I2 six saved slots and revision guards, not historical versions; improved export retention but no offline renderer. Existing 360/720 and browser codecs remain.
## Project entry and reusable assets
- CapCut-style device project gallery before the timeline, recovery and guarded named project reopens, with existing v1 data intact. Inline Assets & AI assistant uses existing free model and Openverse finder (direct search without a model key), with license-confirmed supported bytes retained privately for reuse. Saved files can be previewed and retrieved in the editor. Independent audio / image placement in the timeline remains the next phase; no false insertion control or automatic upload.
## Next priority: independent visual and audio tracks
- B1/B3/B6/B7/B8/B9/B10: schema migration from validated v1, explicit track time/z-order, independent placement, trim/duplicate/selection/snapping/track visibility/lock/mute, explicit gaps, independently mixing audio. Existing projects retain exact render behavior.
- C1/C2/C4/C5/C7/C8: image/audio sources, media organize/select, explicit local imports from authorized assets, additional supported aspects and backgrounds. No automatic external uploads.
- D3–D12/E1–E12: flip, safe freeze/reverse, source-time keyframes/easing, speeds/ramps, transition primitives, masks, chroma, overlays/effects. Optical flow, stabilization and tracking require real tested implementations, not fake buttons.
- G1/G5–G12/H1–H15: rich independent text and audio tracks, caption import/export, fades, gain envelopes, ducking, voiceover, authorized transcript/caption assistance, user-supplied or original/license-appropriate audio only.
## Finishing and AI
- F1/F3–F10: looks, white balance, curves/HSL/LUT, adjustments, matching only where actual color transforms work.
- I3–I15: explicit cloud/review/sharing opt-in, local proxies, real supported export settings including range/filename/cover, robust deterministic frame-driven renderer, no false 4K or paid fallback promises.
- J1–J11: editable validated plans, observed reference analysis, scene/transient detection, reviewed AI operations, user-controlled media, no arbitrary tool execution. Distinguish inferred motion/cut observations from exact original project data; no reconstruction of protected music or proprietary assets.
