# Local audio copy and detach

Manual edit → select a V1 video clip → Clip inspector → **Extract source audio**.
The copied output is a native-decoded, bounded mono/stereo PCM16 WAV at 48 kHz
from the selected source in/out point. Its independent layer's placement is the
clip's existing output position and its rate matches the original clip (with
sub-millisecond inward rounding of fractional output boundaries). Video trim,
motion, captions and other layers remain identical.

- **Copy audio to muted layer** preserves the original video volume, preventing
  doubled audio by initially muting the independent layer.
- **Detach audio and mute video** changes only that clip's gain to zero and moves
  its existing gain to the new audio layer. A previously muted clip produces a
  muted layer, which can be enabled explicitly.
- An independent WAV is now editable with the existing audio trim, move, gain,
  fades, stretch, mute, lock and keyframe features. It is not linked: later
  video timing changes do not automatically move audio. A speed other than 1x
  uses the existing resampling path and changes pitch.
- Source videos up to 60 seconds, 24 MiB, with verifiably present, aligned mono
  or stereo audio are supported when the browser can natively decode the
  container. No-audio, fully silent trim, unknown container metadata,
  unverified audio timing, unsupported decoder and local storage/track limits
  fail without altering the video or project. Up to 120ms of verified
  codec-padding differences can be tolerated; a short tail is padded with zero
  PCM. This is not vocal isolation, music extraction from external sources,
  multichannel mixing or universal demux support.
- The original local Blob is never modified or fetched. A new WAV occupies one
  existing media slot and one audio layer. Undo/redo reverses the single timeline
  operation (the new WAV stays in the media bin for redo, as with native reverse
  and freeze). Named project saves retain it locally. The decode itself is not
  interruptible by browser API, so Cancel suppresses its result and waits for
  native cleanup. No upload, provider, API key or credit is required.

Native test: `tests/manual-editor-audio-extract-browser.py`, with synthetic
seeded nonmusical PCM and silent video. Pure model and interleaved WAV tests:
`node --import tsx --test tests/manual-editor-audio-extract.test.ts`.
