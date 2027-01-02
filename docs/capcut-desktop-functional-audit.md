# CapCut Desktop behavior audit — Megan / Blood

**Date:** 2 January 2027. **Baseline:** production Megan main `39c8b060c9899553e176cc7936bd82dcd5c08cbf`. This is a functional, clean-room analysis, not CapCut source-code or private API access. Feature availability depends on platform, version, region, plan and hardware. The 128 rows are capability families, not a count of every proprietary effect, UI icon or experiment.

## Research scope and provenance

Used Macro’s Reverse API Engineer (REA) constrained workflow: identify public evidence, describe input/output and invariants, design Megan-native typed contracts and verify locally. The upstream tool is not a license to access undocumented third-party APIs. Read-only public CapCut website UI was inspected; the link to its online editing workspace redirected to an incompatibility page reporting absent WebGL2. No sign-in, account access, app binary inspection, hidden API probing, media scraping, asset copying or DRM/plan bypass occurred. Desktop app behavior is documented via official guides/screenshots rather than a running Windows/macOS installation.

Primary sources:

- [CapCut desktop walkthrough](https://www.capcut.com/resource/how-to-use-capcut) (media, transform, speed, adjustment, text, transitions, export).
- [Desktop tutorial and shortcuts](https://www.capcut.com/resource/capcut-desktop-tutorial) (timeline control families).
- [Desktop AI and professional tools](https://www.capcut.com/tools/desktop-ai-power) (keyframes, graphs, cutouts, tracking, scene detection).
- [Template use and export](https://www.capcut.com/help/use-and-export-templates-in-capcut), [replaceable materials](https://www.capcut.com/help/how-to-set-replaceable-material-clips), [template reuse](https://www.capcut.com/resource/how-to-choose-a-video-template-and-reuse-it-for-your-next-video) (platform differences, slot replacement, preview and editable fields).
- [Online editor public page](https://www.capcut.com/tools/online-video-editor), [web vs studio editing](https://www.capcut.com/resource/generate-edit-ai-videos-capcut-browser-without-installing).
- [Photo editor](https://www.capcut.com/tools/online-photo-editor), [photo editing workflow](https://www.capcut.com/resource/how-can-i-edit-my-image-online-capcut).
- Prior 115-row audit (official individual-feature links and screenshots) remains supporting background; current status here independently updated against the exact Megan source and release proof.

## Functional model (independent contract)

CapCut Desktop centers editing on a project library, media/effect tabs, a central player, a selection-dependent inspector, and a stacked timeline. User operations must be real media transformations, not decorative buttons. Megan keeps its own UI and code; native project source paths are `src/lib/manual-editor/timeline.ts`, `export.ts`, `storage.ts` and `src/app/video/ManualEditor.tsx`.

| Operation family | Input → result | Required invariant |
|---|---|---|
| Source import | User-selected file → validated asset metadata and local bytes | Original immutable; never silently upload; unsupported decode fails visibly |
| Timeline | Current project + operation → validated next revision | Stable ID, nonnegative integer time, bounded duration, one gesture = one undo, no stale/account-crossing writes |
| Effects | Project clip/overlay + editable parameter → deterministic output sample | Preview/export use same graph; never change source time unintentionally |
| Template selection | Original preset or inferred Blood recipe → ordered typed placeholders | Recipe contains timing/effect settings only, no reference media or protected audio |
| Template assignment | Ordered local media IDs + crop/source offset → candidate project | Fill all required slots, explicit repeat policy, preserve target duration, show errors before commit |
| Template preview | Candidate timeline + local assets → actual playback | No mutation until Apply; same visual graph as final export; unknown effects clearly marked |
| Apply and reuse | Validated candidate → one undoable timeline change; saved recipe → reusable slot list | Device/account scope, explicit destructive confirmation, no original private media in catalogue |
| Photo edit | Local still + framing/transform/color → canvas draft and image | Bounded dimensions, reversible edits, image PNG/JPEG export, source unchanged |
| Export | Validated graph + actual supported codec → downloadable verified file | Actual rendered/decoded timing and quality, no silent resolution downgrade, free-only by default |

## Why Blood must change

CapCut Desktop and Web template availability differ, and slot workflows are most explicit in the supported web/mobile template tools. An authored template is an editable recipe with designated replacement slots; it is not just a flattened export. The old Blood screen exposes inferred cut times and technical inputs up front. New workflow: template gallery → select and preview style → Use template → fill ordered slots with user photos/videos → actual preview → reframe/replace a slot → Apply, edit or export. Save original recipes for later; advanced controls belong behind a disclosure. A flattened reference cannot uniquely reveal hidden layers, exact effect stack, source clips or protected soundtrack. Blood will estimate supported visible patterns and mark uncertainty; it must not promise perfect extraction.

## Inventory and current status

Baseline: **9 implemented, 53 partial, 66 missing** across 128 documented capability families. “Implemented” covers the stated bounded operation, not identical platform behavior. Development lanes are not counted as live. D = desktop, W = web, Mob = mobile; F/basic and V/conditional are not current price guarantees.

| ID | Editing capability | Platform/availability | Megan status | Baseline assessment |
|---|---|---|---|---|
| A1 | Compact workstation with top tool groups, central player and docked bottom timeline | D/W · F | Partial | Three-panel light workstation and docked timeline improvements; some scrolling and separate controls remain. |
| A2 | Context-adaptive inspector tabs (video, speed, animation, audio, adjustment, text, effects) | D/W · F/V | Partial | Inspector changes for video/image/audio. Fine-grained category tabs still missing. |
| A3 | Preview zoom/fit and full-screen viewer | D/W · F | Partial | Canvas fit/aspect and scrub, not independent viewer zoom or full-screen mode. |
| A4 | Frame-by-frame navigation and shuttle playback | D · F | Partial | Playback/scrub, step controls; no full J/K/L shuttle. |
| A5 | Keyboard editing shortcuts and shortcut reference | D · F | Partial | Space, split, Delete, undo/redo, audio keyboard nudge; no comprehensive shortcut set. |
| A6 | Timeline zoom in/out and fit-to-sequence | D · F | Implemented | Timeline zoom includes fit and higher magnification. |
| A7 | Video thumbnail strips and searchable visual media grid | D/W · F | Partial | Optional thumbnail strips and media bin, no searchable grid. |
| A8 | On-canvas selectable layers with handles and placement controls | D/W/Mob · F | Partial | Numeric/image inspector transforms, no direct video-canvas manipulation yet. |
| B1 | Multiple stacked video, image, text, effect, caption and audio lanes | D/W/Mob · F/V | Partial | Single contiguous V1, captions, up to four image and four audio layers. No independent V2 or effect layer. |
| B2 | Drag-and-drop clips and drag clip-edge trim handles | D/W/Mob · F | Partial | Video drag reorder; audio drag, trim and stretch. Image direct controls under construction. |
| B3 | Free clip placement, intentional gaps and main-track magnet toggle | D · F | Missing | No equivalent verified in the Manual edit baseline. |
| B4 | Auto snapping to clips/playhead | D · F | Missing | No equivalent verified in the Manual edit baseline. |
| B5 | Timeline/clip markers | D · F | Missing | No equivalent verified in the Manual edit baseline. |
| B6 | Track lock, visibility, mute | D · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| B7 | Multi-select, select-all and grouping | D/Mob · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| B8 | Cut/copy/paste/duplicate clips and nudge | D · F | Partial | Audio keyboard nudge; undo/redo. No complete clip clipboard/group workflow. |
| B9 | Ripple-trim left/right, delete and close gap, blade/select modes | D · F | Partial | Contiguous ripple sequence and manual split/trim/delete; no independent blade/magnet controls. |
| B10 | Clip linkage and split across tracks | D · F | Missing | No equivalent verified in the Manual edit baseline. |
| B11 | Compound clips/nested groups | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| B12 | Multicam with audio/marker sync and live angle switching | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| C1 | Import still photos/graphics | D/W/Mob · F | Implemented | Local JPEG/PNG/WebP import and picture overlays; Blood also creates temporary still clips. |
| C2 | Import standalone audio | D/W/Mob · F | Implemented | Independent local MP3/OGG/WAV import. |
| C3 | Cloud/Drive/Dropbox or QR transfer | W · V | Partial | Megan Drive save to dedicated folder is implemented; owner real grant re-test outstanding. No manual editor Dropbox/QR. |
| C4 | In-editor searchable stock footage, image, SFX, music library | D/W/Mob · F/V | Partial | Image and nonmusical SFX search, preview, save and direct placement; no stock footage or music catalogue. |
| C5 | Browse, sort/filter and organize media | D/W · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| C6 | On-device screen/webcam recording to project | D/W · V | Missing | No equivalent verified in the Manual edit baseline. |
| C7 | More canvas aspect presets and editable framing | D/W/Mob · F/V | Partial | 9:16, 16:9, 1:1 canvas; no arbitrary video framing ratios. |
| C8 | Color, image and blurred backgrounds | D/W/Mob · F/V | Partial | Black canvas and image overlays; no true blur/background fill controls. |
| D1 | Crop and resize per clip, fill/fit | D/W/Mob · F | Partial | Contain/cover, static transforms; no free crop rectangle. |
| D2 | Position, scale and rotate | D/W/Mob · F | Implemented | Static scale/position/rotation for video and images. |
| D3 | Horizontal and vertical flip/mirror | D/W/Mob · F | Missing | No equivalent verified in the Manual edit baseline. |
| D4 | Reverse video | D/W/Mob · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| D5 | Freeze frame | D/Mob · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| D6 | Position, scaling, rotation keyframes | D · F | Partial | Parameterized template zoom/pan/shake only; no arbitrary keyframe track. |
| D7 | Keyframe graphs and easing | D · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| D8 | Opacity keyframes | D · F | Missing | No equivalent verified in the Manual edit baseline. |
| D9 | Arbitrary constant speed/duration | D/W/Mob · F | Partial | 0.5×,1×,1.5×,2× fixed video speeds; audio .25–4× resampling. |
| D10 | Speed ramp curves, presets and custom ramp | D/Mob · V | Partial | Reference AI v2 plan may render limited speed steps outside manual; no general manual speed curve. |
| D11 | Smooth slow motion/frame interpolation/optical flow | D/W/Mob · Pro/V | Missing | No equivalent verified in the Manual edit baseline. |
| D12 | In/out/combo motion animation presets | D/W/Mob · F/V | Partial | Original Blood zoom, pan and shake applied to selected clips, not full animation presets. |
| E1 | Transition presets: dissolve, slide, blur, zoom, wipes | D/W/Mob · F/V | Partial | Hard cuts, single-source black/white fades, flash and directional wipes. No overlap dissolve. |
| E2 | Adjustable transition duration and preview | D/W/Mob · F/V | Partial | Duration and intensity for existing styles, preview/export same renderer. |
| E3 | Layer blending modes and adjustable opacity | D/W · F/V | Partial | Static alpha for overlays and clip transforms; no blend modes. |
| E4 | Shape masks with position/feather | D/Mob · V | Missing | No equivalent verified in the Manual edit baseline. |
| E5 | Custom/manual subject cutout and compositing | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| E6 | Chroma key/green screen | D/W/Mob · V | Missing | No equivalent verified in the Manual edit baseline. |
| E7 | Attach graphics/text/effects to moving subject; camera/face/body/hand tracking | D/Mob · Pro/V | Missing | No equivalent verified in the Manual edit baseline. |
| E8 | Separate editable effect strip with duration and parameters | D/W · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| E9 | Video/body/photo effects library | D/W/Mob · F/V | Partial | Original limited motion and transition effects; no complete independent effects catalog. |
| E10 | Motion blur | D · Pro/V | Missing | No equivalent verified in the Manual edit baseline. |
| E11 | Stabilization | D/W · Pro/V | Missing | No equivalent verified in the Manual edit baseline. |
| E12 | Auto reframe with subject-aware framing/camera motion | D · Pro/V | Missing | No equivalent verified in the Manual edit baseline. |
| F1 | Filter/look presets with intensity | D/W/Mob · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| F2 | Exposure, brightness, contrast and saturation | D/Mob · F/V | Partial | Brightness, contrast, saturation sliders. No exposure/highlights etc. |
| F3 | White balance temperature and tint | D/Mob · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| F4 | Highlight/shadow tonal adjustments and skin-tone protection | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| F5 | HSL targeted colour controls | D/Mob · V | Missing | No equivalent verified in the Manual edit baseline. |
| F6 | Luma/RGB curves | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| F7 | Colour wheels | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| F8 | LUT presets/import | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| F9 | Auto correction and match colour across clips | D · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| F10 | Adjustment layers and copy/paste colour attributes | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| G1 | Multiple title/text layers, overlapping labels and lower thirds | D/W/Mob · F/V | Partial | Single non-overlapping caption lane; no arbitrary text-layer stack. |
| G2 | Font, size, line/letter spacing | D/W/Mob · F/V | Partial | Caption font scale only, no font family/import/spacing. |
| G3 | Fill, opacity, backgrounds, outline/shadow, gradients/effects | D/W/Mob · F/V | Partial | Caption fill, background, background opacity only. |
| G4 | Alignment/position/size and preview dragging | D/W/Mob · F | Partial | Caption placement top/center/bottom; no drag text in viewer. |
| G5 | Animated text, directional entry/exit and word-level styles | D/W/Mob · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| G6 | Reusable text/caption templates and presets | D/W/Mob · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| G7 | Automatic speech-to-text captions | D/W/Mob · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| G8 | Batch caption editing, punctuation, speaker identification where offered | D/W/Mob · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| G9 | Translation and bilingual/multilingual captions | D/W · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| G10 | Timed subtitle import/export (desktop SRT/timecoded TXT; web SRT/ASS/LRC import; SRT supported builds) | D/W · V | Missing | No equivalent verified in the Manual edit baseline. |
| G11 | Transcript search, text-based cutting, filler-word/silence detection | D/W · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| G12 | Auto lyrics captions | W · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| H1 | Independent simultaneous audio lanes/mixing: music, ambience, dialogue, SFX | D/W/Mob · F/V | Implemented | Four independent audio layers, mixed with base video; other track categories separately limited. |
| H2 | Extract/detach audio | D/W · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| H3 | Waveform timeline | D/W · F | Implemented | Optional native thumbnails, peak envelope and candidate transients. |
| H4 | Detailed clip/track volume | D/W/Mob · F | Implemented | Per-clip source gain and independent audio gain 0–200%; mute/restore. |
| H5 | Audio fade in/out | D/W · F | Implemented | Independent output-time fades. |
| H6 | Audio volume keyframes | D/W · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| H7 | Ducking under narration | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| H8 | Loudness normalization | D · Pro/V | Missing | No equivalent verified in the Manual edit baseline. |
| H9 | Noise reduction, voice enhancement/echo cleanup | D/W · Pro/V | Missing | No equivalent verified in the Manual edit baseline. |
| H10 | Vocal isolation/separation | D · Pro | Missing | No equivalent verified in the Manual edit baseline. |
| H11 | Voice changer/effects/filters | D · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| H12 | Beat detection and rhythm markers | D/W · V | Partial | Audio transient candidates; explicitly not verified beat markers. |
| H13 | Record voiceover in editor | D/W · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| H14 | Text-to-speech/multiple voices/custom voice where offered | D/W · AI/V | Partial | Separate workspace voice functions, no manual timeline TTS. |
| H15 | Independent audio speed/pitch | D · F/V | Partial | Independent audio duration stretch .25–4×, pitch changes; no independent pitch-preserving speed. |
| I1 | Autosaved drafts and reopening | D/W/Mob · F/V | Implemented | Named local gallery plus recovery autosaves, CAS and queued explicit save. |
| I2 | Project library, duplication, saved versions | D/W/Mob · V | Partial | Six named device-local saved projects, recovery revision and save-as-new; no complete version/duplicate manager. |
| I3 | Cross-device cloud projects/media sync via Spaces | D/W/Mob · V | Partial | Megan cloud chat/images and Drive exports; manual projects local, not collaboration sync. |
| I4 | Shared team spaces, review/edit collaboration and roles | W/D/Mob · V/Teams | Missing | No equivalent verified in the Manual edit baseline. |
| I5 | Proxies, adjustable preview quality, original-quality final render | D · V | Partial | 360p preview/export and experimental 720p; no compressed proxy generation. |
| I6 | MP4/MOV format selection | D · F/V | Partial | Browser-negotiated WebM/MP4, no selector or MOV export. |
| I7 | 1080p, 2K/4K, potentially 8K on supported desktop | D/W/Mob · V/Pro | Partial | 360p default, 720p experimental; no verified 1080/2K/4K/8K. |
| I8 | Selectable export frame rate | D/W/Mob · F/V | Partial | 24fps target, not selectable. |
| I9 | Quality/bitrate/codec choices incl. CBR/VBR where supported | D/W · F/V | Partial | Browser chooses encoder and quality; no advanced adjustable bitrate/codec. |
| I10 | Export selected timeline in/out range | D · F/V | Missing | No equivalent verified in the Manual edit baseline. |
| I11 | Cover/thumbnail, title, filename/output location | D/W/Mob · F/V | Partial | Named projects and output download; no complete output cover/filename/destination workflow. |
| I12 | Audio-only MP3/WAV/AAC/FLAC export where offered | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| I13 | Direct selected social sharing with account permissions | D/W/Mob · V | Missing | No equivalent verified in the Manual edit baseline. |
| I14 | Built-in copyright-check option | D · V | Missing | No equivalent verified in the Manual edit baseline. |
| I15 | Native non-real-time offline export from original source/edit graph | D · F/V | Partial | Foreground browser recording with native verification, no non-real-time full frame export. |
| J1 | Auto scene detection/splitting | D · AI/V | Partial | Blood analyzes reference cut candidates and applies mixed-media template; no generic one-click scene-split in manual. |
| J2 | Auto Cut: beat-, speech-pause- or prompt-based editing | D/Mob · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| J3 | Long video to shorts/highlight suggestions | D/W · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| J4 | Smart Search of objects, faces, environments, speech | D · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| J5 | Automatic background/subject removal | D/W · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| J6 | AI removal, expansion, remix, repair of visuals | D · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| J7 | Enhancement/upscale, denoise, deflicker, relight | D/W · Pro/AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| J8 | Voice translation/dubbing with optional lip sync | D · Pro/AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| J9 | EditPilot conversation applying editable changes to active timeline | D · AI/V | Partial | Editor asset assistant and separate reference-driven edit planning; no live unrestricted prompt-to-timeline executor. |
| J10 | Script/storyboard/presenter generation into editable media, title and audio tracks | D/W · AI/V | Partial | Separate generation/editor tabs; no complete editable generated storyboard. |
| J11 | Generated stickers/elements in timeline | D/W/Mob · AI/V | Missing | No equivalent verified in the Manual edit baseline. |
| T1 | Saved template gallery with preview and slots | D/W/mobile varies | Partial | Blood JSON import/extract; guided gallery under construction. |
| T2 | Template use: ordered media replacement in existing timing | D/W/mobile varies | Partial | Blood auto-fill user local photos/videos; current workflow is technical. |
| T3 | Replace or reframe each slot without disturbing timing | D/W/mobile varies | Partial | Source start/speed and image stills; explicit simpler slot crop review being rebuilt. |
| T4 | Editable template effect/motion recipe | D/W/mobile varies | Partial | Blood supported styles; not arbitrary original effect-stack extraction. |
| T5 | Save a reusable template for next project | D/W/mobile varies | Partial | JSON download/import only; account-scoped device gallery being built. |
| T6 | Retain authored text/audio fields and editable placeholders | Desktop availability varies | Missing | No fully authored multi-layer template recipe; no protected soundtrack reconstruction. |
| P1 | Image import/generation in one workspace | Web/desktop varies | Partial | Image Studio generation and saved images; native direct edit handoff in development. |
| P2 | Direct image drag, scale, rotation and crop | Web/desktop varies | Partial | Video overlays have static inspector values; native Image Studio interaction being built. |
| P3 | Image resize, fit/fill and format export | Web/desktop varies | Partial | Generated image download; manually edited still export in development. |
| P4 | Image adjustments, filters and opacity | Web/desktop varies | Partial | Video overlay color sliders; Image Studio manual controls in development. |
| P5 | Saved editable still image projects | Web/desktop varies | Missing | Private generated-image saving is not editable image project persistence. |
| P6 | Still-image text, stickers, layers and templates | Web/desktop varies | Missing | Not available as a full image editor. |
| P7 | Image removal, enhancement, upscaling and retouch | Web/desktop varies | Missing | No verified local photo processing pipeline for these tools. |

## Build sequence and acceptance

1. **Current:** guided Blood template workflow, original reusable recipes, direct image overlay manipulation, Image Studio local photo editor. Unit and real browser preview/export tests, account isolation and save/reopen checks before publication.
2. **Editing engine:** true independent video/text/effects lanes, trim handles, snapping, gap/ripple controls, transform keyframes, free crop, freeze/reverse, overlap transitions, audio automation; document data schema and migration before implementing renderer.
3. **Creative tools:** effects library, masks/chroma, grading, titles, captions and subtitle import, recording, user-owned audio; all adjustable effects must share preview/export engine.
4. **Professional runtime:** measured low-memory performance/proxies, verified higher-resolution exports, real model-assisted tools, reusable image templates, privacy-preserving project sync/review and platform sharing where explicitly authorized.

Do not represent absent functionality as available. New features must be independently implemented, tested against synthetic or authorized material, and passed through final integration before publishing. This audit does not establish CapCut vendor API credentials, source-code ownership or permission to download its proprietary editor assets.
