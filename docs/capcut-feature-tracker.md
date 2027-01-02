# Megan Manual edit — CapCut capability tracker
Based on the owner's supplied Jan 2 2027 feature checklist. Features vary by platform and subscription; this is an original implementation roadmap, not a copy of CapCut, a promise of identical proprietary features, or a guarantee on low-memory devices. Manual editing remains device-local and usable without an AI subscription. Prior production baseline includes Phase 1, the dedicated Drive folder, and direct reusable asset placement (main d42fa05499a6b0dbcb02b2c3a059b99e0ad477f9). Each release requires passing regression tests, actual browser media proof, and a production check; no unimplemented control should be presented as working.

Legend: **Verified** = implemented in production baseline; **Partial** = subset; **Build** = current planned release, not complete until verified; **Later** = future engineering; **Conditional** = may require hardware, user credentials, external approval, rights or paid capacity, never silently enabled. Update statuses with evidence.

## Phase 1 production
Independent image overlays and audio/SFX layers verified in production: up to four of each, within base video time; actual local media import, Saved asset placement at playhead, trim/timing/fades/gain, image transforms, undo and device gallery persistence, shared preview/export proof. Multiple independent video/effect tracks, gaps and full multitrack transitions are still pending. 

## Phase 2.1 production: direct audio manipulation
Direct drag/nudge, edge trim and dedicated Stretch mode, output duration bounded to 0.25×–4× resampling, live 0–200% gain, output fades, unchanged source and backwards compatibility. Stretch changes pitch; boosted mixes can clip. Verified in production, including actual 1440/390 exports, with rate and gain preserved across save/reopen. No general video keyframes, arbitrary speed curves or pitch-preserving stretching yet.

## Phase 2.2 production: reusable visual templates
Real Blood WASM estimates cut, fade, flash, directional wipe and apparent motion signatures. Editable original zoom, pan, shake, single-source fades and wipes share the native preview/export graph. Auto-fill local photo/video slots; silent derived native 24fps still clips and source reuse are bounded. No arbitrary original effect-stack recovery, cross-dissolve overlap, masks, 3D reconstruction, music extraction or proprietary template clone. Existing v1 cut-only recipes remain valid.

## Phase 2.3 production: guided template workflow and direct image editing
Original animated recipe cards and a device/account-scoped template gallery, ordered media slots, slot crop/effect settings, native pre-apply rendered preview, explicit Apply and reversible timeline editing. Image Studio gains a standalone browser-only still editor with direct manipulation, export and local editable draft; Video Studio image overlays gain pointer/touch/keyboard move and timing handles. See [CapCut Desktop functional audit](capcut-desktop-functional-audit.md) for 128 documented capability families, including limitations. The guided template workflow and direct placed-image manipulation were released and verified.

## Four-agent Phase 2.4 production: original color looks and local creative math
Production 29b113a8cfff63327447cd19fa1b5bc34d06297d adds original bounded local color looks and validated, reproducible Blood WASM easing/math. Manual freeze frames and stepped speed ramps are held back while strict native recording synchronization is repaired; there are no enabled controls for these unreleased features. See [four-lane roadmap](capcut-four-lane-roadmap.md) and [Blood creative math](creative-blood.md).

## Four-agent Phase 2.5 candidate: motion keyframes and V2
Staged integration adds editable transform/opacity keyframes for V1 clips and image overlays (up to 12 per layer, 96 per project), easing through the validated Blood kernel or explicitly labeled deterministic fallback, and one static independent V2 picture-in-picture video layer with source trim, placement, scale, position, rotation and opacity. V2 is limited to 0.1–6 seconds, source audio muted, native 24 fps cache at up to 480px long edge/48 MiB. Original local bytes, save/reopen and undo remain intact. Ordinary native V1 speed and trim preserve V2 absolute output time; shortening past V2 is rejected. See [motion keyframes](manual-editor-motion-keys.md) and [local V2](manual-editor-v2.md). Independent native lane tests passed; combined native and production checks still required. Manual freeze/ramp, more video/text/effect layers, arbitrary overlap transitions, continuous speed, reverse and other CapCut families remain pending.

## 1. Core timeline / edit
| Owner's requested feature | Baseline | Implementation milestone |
|---|---|---|
| Trim, split, merge, crop, reverse | Partial: trim/split/reorder/contiguous cut, contain/cover & transform | Phase 2: crop rectangle, reverse and freeze with validated source time |
| Speed 0.1×–100× | Partial: 0.5×, 1×, 1.5×, 2× | Phase 2: wider safe ranges, benchmark browser decode/audio; extreme speed conditional |
| Speed curves | Later | Phase 2: editable time remap/easing; exact output duration |
| Optical flow slow motion | Later/conditional | Phase 5: actual interpolation with device/worker benchmarks |
| Position/scale/rotation/opacity keyframes | Phase 2.5 candidate: V1/image keyframes and bounded easing | Combined native verification required; additional tracks/effect parameter keys later |
| Multitrack video/audio/text/effects | Phase 2.5 candidate: V1+CC, independent image/audio, one bounded muted V2 | More video/effect/text tracks, gaps, z/order, locks later |
| Chroma key | Later | Phase 3: real pixel mask, color/spill control |
| Stabilization | Later/conditional | Phase 5: motion-estimation implementation, measured quality |
| Freeze frame | Later | Phase 2: exact validated freeze frame duration |
| Scale/rotation/position | Verified static | Phase 2: keyframes and handles |
| Camera/motion tracking | Later/conditional | Phase 5: actual track detection + editable path |
| Multicamera auto-align/switch | Later | Phase 5: audio/time alignment with explicit review |
| Multiple timelines | Later | Phase 4: project-level sequence identifiers and nested/switchable sequences |

## 2. AI
| Feature | Baseline | Milestone |
|---|---|---|
| Auto captions | Later | Phase 4: actual transcription with timestamp correction |
| Text-to-speech | Partial: other workspace voice tools | Phase 4: local/free voice only when supported, user-selected |
| Background removal (video/image) | Later/conditional | Phase 5: real masks with frame coherence, no fake segmentation |
| AI voice dubbing | Later/conditional | Phase 5: user-authorized recording and permitted voice, measured timing |
| Smart trim/scene cut | Partial: reference cut estimates & optional AI plan | Phase 4: analysis and editable suggested cuts |
| Vocal isolation/noise reduction | Later/conditional | Phase 5: real DSP/authorized models |
| Image removal, enhancement/upscale, resize | Partial: Image Studio generation; editor static transform | Phase 4–5: actual image-processing tools |
| Generative text-to-video/images | Partial: separate studios, provider availability | Phase 4: explicit selected outputs into editor; never promise free video models |
| EditPilot-like prompt-based editing | Partial: reference editor/planner, asset assistant | Phase 4: validated timeline actions, preview, undo and explicit apply |
| AI script generator | Partial: Megan text chat | Phase 4: in-editor script/shot planner, no silent timeline changes |

## 3. Audio
| Feature | Baseline | Milestone |
|---|---|---|
| Music library | Conditional | Phase 4: original, user-provided or independently permitted/public-domain material only; never fetch protected songs |
| SFX library | Verified discovery, direct use and private browser saved assets with rights confirmation | Phase 1 complete |
| Extract audio from video | Later | Phase 2: actual local decoded audio extraction with consent |
| Volume/fades | Verified: source volume, independent track gain/fades; new candidate adds live gain to 200% | Phase 1 |
| Volume keyframes | Later | Phase 2: editable gain envelopes |
| Voiceover recording | Later | Phase 3: explicit mic permission, local recording |
| Audio import | Verified | Phase 1: actual local audio decode and independent track |

## 4. Effects/color
| Feature | Baseline | Milestone |
|---|---|---|
| Trending effects | Later | Phase 3: original procedural effects, no imitation of protected templates |
| Filters | Partial: brightness/contrast/saturation | Phase 3: original deterministic presets with adjustable strength |
| Transitions | Partial: Phase 2.2 original single-source fades/flash/wipes; no overlapping dissolve | Phase 2: overlap and audio crossfade later |
| Brightness/contrast/etc | Verified subset | Phase 3: exposure, white balance, shadows/highlights |
| Color wheels/HSL/curves/RGB | Later | Phase 3: actual per-pixel transform and performance |
| Keyframe effects/filters | Later | Phase 3: parameter curves shared preview/export |
| Stylize/distort/blur/grading/AI effects | Later/conditional | Phase 3 local effects, Phase 5 AI only with actual model |

## 5. Text/stickers/fonts
| Feature | Baseline | Milestone |
|---|---|---|
| Text/font controls | Partial: text captions, size/colors/background/position | Phase 3: independent text tracks and richer text layout |
| Local font import | Later | Phase 3: bounded local fonts; license and sandbox validation |
| Text templates/animated styles | Later | Phase 3: original presets/keyframes and editable text |
| Stickers library | Partial: image overlays; no dedicated sticker library | Phase 3: original/authorized reusable stickers |
| Subtitle editing/placement | Partial: timed captions, top/center/bottom | Phase 3–4: draggable per-caption styles, actual subtitle import/export |

## 6. Templates/assets/aspect
| Feature | Baseline | Milestone |
|---|---|---|
| Template library | Partial: local Blood style inference, editable original effects, automatic mixed replacement, JSON import/export | Phase 3–4: original reusable catalogue, no copied protected soundtrack |
| Aspect presets (9:16,16:9) | Verified incl 1:1 | Phase 3: more bounded ratios, custom framing |

## 7. Collaboration/cloud
| Feature | Baseline | Milestone |
|---|---|---|
| Team Spaces and Admin/Member/Collaborator roles | Later | Phase 6: explicit identity/permissions and isolation |
| Single-editor collaboration / transfer permissions | Later | Phase 6: revision/lock server, verified owner boundaries |
| Share for Review/comment | Later | Phase 6: opt-in media/share scope, revocation, moderation |
| Duplicate projects | Partial: named Save as new, local | Phase 4: gallery duplicate exact media/reference reuse |
| Cloud storage/cross-device sync | Partial: Megan cloud account history/images; editor local | Phase 6: explicit authorized sync, quotas, encryption; Drive folder save implemented; owner live authorization test pending |
| Free/paid tiers | Conditional | Phase 6: bounded free storage; no paid tier activation without separate approval |

## 8. Export/sharing
| Feature | Baseline | Milestone |
|---|---|---|
| 720p,1080p,2K,4K | Partial: 360p and experimental 720p browser | Phase 5: deterministic/offline or authorized worker render, actual native decode at each supported resolution |
| Up to 60fps | Partial: 24fps target | Phase 5: explicit FPS plus timestamp/codec validation |
| Bitrate | Later | Phase 5: verified codec support/bitrate and honest estimate |
| MP4/MOV | Partial: browser-dependent MP4/WebM | Phase 5: compatible encoder and validated output; separate MOV support |
| HDR | Conditional | Phase 5: preserve/decode transfer/color metadata and compatible display/encoder |
| TikTok/YouTube/Instagram/WhatsApp/Facebook | Later/conditional | Phase 6: share/download handoff, only actual platform-supported authorized integrations, no automatic public posts |

## 9. Platform scope and free-only
The web editor should provide desktop and responsive mobile workflows, with CapCut-style gallery/assistant/asset reuse already verified. Desktop native apps are separate future packaging work; no false claims native Windows/macOS/iOS/Android support. Web cloud 4K only with actual free worker capacity or explicit approved budget and uploads. Advanced keyframes, curves, chroma and multi-timeline milestones above. No premium stock, proprietary effects, watermarks removal from third-party content, silent paid services or storage upgrades.
