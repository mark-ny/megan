# Optional device-local timeline media analysis

The manual editor can analyze currently imported local sources on demand. It requires no AI model quota, account credit, render worker, provider, external asset, or upload.

- **Analyze media** captures the current local media files. Later imports or restored replacement Blobs are not silently analyzed.
- Thumbnail strips sample up to five small JPEGs per asset in this UI, cropped to the clip's source-time range. Short trim ranges between sample positions may show the nearest sampled image; these are visual previews, not exact boundary frames.
- Audio peak envelopes show source amplitude, not loudness normalization or tempo analysis. Gold markers indicate deterministic estimates of strong local audio rises; they are not guaranteed beats and do not automatically cut or retime the project.
- Audio analysis supports browser-decodable source audio tracks up to 60 seconds and 24 MiB per source. A video with no compatible audio, or a longer/larger source, remains editable; the interface marks analysis as limited.
- Analysis uses one bounded native browser task at a time and at most eight queued requests. Thumbnail count is capped at 12 (160 px long edge), peak output at 512 bins; this UI requests 240 bins. Temporary local object URLs are revoked after decode and never use a supplied network URL.
- Playback, import, export and leaving the manual editor pause/abort analysis; explicit **Pause analysis** also pauses the request. Analysis may resume when the editor is idle again. Native offline decodeAudioData cannot be forcibly interrupted, so its result is discarded after cancellation and the decoder gate remains occupied until it settles. Do not claim zero browser-native decoding overhead or universal codec support.
- Session-local analysis caches are keyed to the exact Blob and account scope. They are cleared on source removal, replacement, account switch or component unmount. They are neither persisted in project JSON nor uploaded.

## Verification

    node --import tsx --test tests/manual-editor-media-analysis.test.ts
    python tests/manual-editor-media-analysis-browser.py
    python tests/manual-editor-media-analysis-ui-browser.py

Tests use original synthetic moving test patterns and tone bursts generated locally by FFmpeg, real Chromium decode, actual H.264/AAC and VP8/Opus containers when browser-supported, an actual browser-generated WebM, source hashes, scoped UI cancellation/resumption and waveform/thumbnail rendering. They block all external requests. They do not substitute for full editor integration tests or testing on a physical low-RAM computer.
