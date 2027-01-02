# Template shot styles in the local manual editor

A v1 clip may optionally carry a validated, editable `templateStyle`. Projects
without this field retain their exact previous shape and pixel output. Each
style is composed from bounded original procedures: zoom in/out, pan
left/right, deterministic shake, fades to/from black or white, a decaying
white flash, and incoming wipes. Wipe reveals the current shot from black;
no crossfade, optical flow or two-source transition is implied. Effects use the
edited output clock, combine with the existing manual transform, and leave
independent image overlays and captions above the styled source. Effects do
not alter the clip's time, source samples, audio fades or duration.

Transition duration is a 0–1000 ms integer and strength a finite 0–1 number.
The effective duration is capped to half the clip's current output span,
including after trim and speed changes. A split retains the original outer
transitions and cuts the new internal edges; motion restarts per resulting clip.
Strength zero disables all style effects. All effects are deterministic at a
given timestamp and share the renderer used by manual preview and local
capture. Style metadata contains only enum and numeric values; no executable
input, remote URL, proprietary effect file, or downloaded source content.
Flashes are individual decaying white overlays; do not treat repeated flashes
as an accessibility-safe sequence without review.

Verification:

```sh
node --import tsx --test tests/manual-editor-template-style.test.ts
MEGAN_TEMPLATE_PROOF_DIR=/tmp/template-proof python tests/manual-editor-template-style-browser.py
```

Native fixture uses locally generated geometric color cards, checks actual
Canvas RGB values for every effect and normalized shared preview/export graph
at different output resolutions; no source fetches or uploads occur.
