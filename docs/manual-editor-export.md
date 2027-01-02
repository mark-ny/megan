# Manual editor local video export

Manual edit works on locally selected video Blobs, independently of models,
provider keys, hosted render workers, and account AI quotas. It does not
upload source footage or send any media to an external service. It is an
independently authored single video lane with a caption overlay, not a
native Concat implementation or a full nonlinear compositing suite.

- Explicit Export records the canvas and source audio through browser-native
  MediaRecorder, at a **24 fps target** in real time. Use 360p by default on
  a lower-memory machine. Landscape 360p is 640×360, portrait 360p 360×640,
  square 360p 360×360. Framing preserves aspect ratio inside black bars.
- 720p is **experimental / device dependent**. Both resolutions check
  actual muted playback of decoded frames. A valid completed file can have
  sparse presentation callbacks on a busy device; if container, decoded
  dimensions and duration are valid and playback reaches the end, lower
  observed cadence or gaps show a review warning and retain the preview and
  Download button. This does not prove smooth encoded motion. Decode errors,
  invalid timestamps, no decoded frames, interrupted playback, and incorrect
  dimensions/duration still refuse delivery. Review the preview before sharing;
  retry with fewer active tabs or 360p if needed. No silent resolution downgrade.
- The browser must advertise an exact supported MediaRecorder MIME.
  Tested Chromium supported VP8/Opus WebM, **not** the exact H.264/AAC MP4
  combination. The supported browser may use exact AVC/AAC MP4 when it
  advertises it; this Chromium test does not claim MP4 acceptance. Output
  checks the actual MIME/container header, decoded dimensions and observed
  duration. WebM is saved with .webm; it is never renamed to .mp4.
- Export uses two alternating local video elements for prepared trims; only
  one may play and contribute to one Web Audio destination at once. Switch
  between prepared trim boundaries without recording seek pauses. Identical
  contiguous split segments share a continuous decoder run without changing
  the editable timeline; the output clock prevents accumulated startup drift. If a new
  cut cannot be prepared in time, fail instead of inserting a hidden gap.
  Each clip's selected speed and volume/mute are applied to its source
  audio, with native browser pitch preservation when available. No generated
  music, unrelated audio or additional track is silently added.
- Preview and export share the same canvas compositor, aspect fit and safe
  caption rendering. Timing is browser real time, variable frame-rate
  capture may vary around the 24fps target, and cut/caption times can vary
  slightly with scheduling. The output is re-inspected as a local video
  with a decoded frame and finite measured duration. A duration difference
  beyond the bounded tolerance (220–500ms depending on timeline length and
  clips) rejects the output. This is not frame-exact offline rendering.
- Keep the page visible/foreground until export and verification are done.
  Leaving the foreground, cancelling, timeouts, decode failure, inability
  to keep up, or a recording over 64 MiB stops the export without publishing
  an incomplete file. The project/source data remains available. Exporting
  a 60-second timeline takes at least approximately twice that long, including
  the decoded playback verification pass. No background render
  or server fallback.
- MediaRecorder may not write initial WebM duration metadata; the local
  inspection path uses a bounded seek to obtain the recorded duration.
  Save/download the finished file locally. If a target app does not accept
  WebM, convert the file through an authorized local editor; this feature
  does not pretend to offer a browser MP4 encoder when it does not.

## Actual browser regression

```sh
mkdir /tmp/manual-export-proof
CHROMIUM_PATH=/path/to/chromium python tests/manual-editor-export-browser.py "$PWD" /tmp/manual-export-proof
```

Prerequisites: existing Node/TypeScript dependencies, Python Playwright and
NumPy, FFmpeg/ffprobe, Chromium binary. The test uses the actual source
modules transpiled to a local static harness. It generates original colored
synthetic short WebM clips and nonmusical diagnostic tones, file-picker
imports them, cancels a real export then retries, records both ordinary
and same-source split 360p edits including rate/trim and muted second source,
checks caption pixels and timing, checks decoded frame timestamps and PCM
with FFmpeg, and tests documented 720p guarded behavior. No external
requests or source changes are permitted. An interrupted or fully rejected
experimental 720p test is reported, not represented as successful 720p
media. Actual host performance, MP4 codec support and other browsers vary.
