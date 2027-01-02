# Local independent-track rendering

The manual editor supports still-image overlays and independent audio/SFX tracks within the existing base-video duration. Overlay times and sound positions use the **edited output clock**, not the source video clock. The existing video clips and captions retain their original behavior; no-track projects retain v1 byte/shape compatibility.

- All used image source Blobs are inspected and decoded once before playback/export. Each produces a still ImageBitmap; arrays stack in order (last is uppermost), captions draw last, and the half-open start/end times determine visibility. Fit/fill, position, scale, rotation, opacity and color controls use the same output-relative canvas transforms as base clips. Image decode failure or a missing bitmap is reported, never silently omitted in export.
- On explicit Play, independent audio is locally decoded into bounded mono/stereo AudioBuffers and scheduled against the actual decoded video position; seeks and cuts stop the current sound schedule, then re-anchor when decoded base playback advances. Scrubbing does not start audio. Pause, stop, project changes, export, navigation and account changes release the audio session.
- In export, independent audio shares the existing browser WebAudio capture destination with original clip audio. Source trims remain in the decoded source clock; placement, gain and linear fades are evaluated in the edited output timeline. Independently changing the track output duration stretches/compresses its selected source samples by 0.25–4× playback rate; pitch changes with playback rate (not pitch-preserving DSP). Gain applies up to 200%, and can clip when mixed with loud sources. Sources are decoded before the real-time recorder starts; no independent-track decode competes on the output clock. Export retains source seek/drift/decode and duration guards, and never fetches a source URL. Mixing several high-volume sources may clip: adjust each track's volume.
- Used images are capped at 16 million decoded pixels collectively; independent audio source durations total no more than 180 seconds, each <=120 seconds, <=80 MiB decoded PCM and mono/stereo. Individual track assets are <=25 MiB. Browser codecs may reject malformed files, unsupported sample rates, or a decoded duration differing by more than 120 ms from its observed container duration. Small verified encoder-padding tails are silent instead of causing a failed full-duration trim. Unsupported files need converting locally or shortening. No cloud uploads or paid services.
- This release does not implement independent video tracks, arbitrary timeline gaps, reverse/keyframes/transitions, voice dubbing, studio-quality effects, offline render, or universal reliable high-resolution export. Real-time recording may still be rejected if the browser cannot maintain synchronization. Current export resolution and codec limits remain.

## Verification

```sh
node --import tsx --test tests/manual-editor-tracks-render.test.ts
MEGAN_TRACK_PROOF_DIR=/tmp/track-proof python tests/manual-editor-tracks-render-browser.py
MEGAN_STRETCHED_EXPORT=1 MEGAN_TRACK_PROOF_DIR=/tmp/track-stretch-proof python tests/manual-editor-tracks-render-browser.py
python tests/manual-editor-visual-browser.py
python tests/manual-editor-export-browser.py "$PWD" /tmp/legacy-export-proof
```

The track fixture uses original generated red/green/blue color cards, independently generated non-musical diagnostic signals and actual Chromium playback/decoding. It checks overlay half-open boundaries, stacking, caption priority, bitmaps cleanup, missing-image rejection, native offline PCM envelopes and source trim, real WAV 0.5× and MP3 2× playback with boosted gain and output-clock fades, full-duration MP3/OGG decoding (including nominal encoder padding), preview source start/stop/context close, mid-attempt cancellation, independently decoded export RGB and PCM (base + two overlapping independent sounds with fade), immutable source file hashes and zero network requests. Preview uses a native audio context; microphone/speaker listening and physical low-RAM device measurements are not claimed.
