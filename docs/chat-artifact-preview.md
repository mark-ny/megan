# In-chat artifact previews

Megan recognizes a complete `html` or `htm` Markdown code fence in a successfully completed assistant answer. Adjacent `css` fences in that same answer are combined with the HTML; a CSS-only response opens a clearly marked demo with sample markup. Regular prose, unrelated languages, multiple alternative HTML pages, unfinished fences, interrupted responses and over-limit content do not create an automatic preview.

The artifact opens next to chat on desktop and as an independent workspace view on mobile. It includes a static preview, optional phone-size canvas, editable source, clipboard copy, safe HTML/stylesheet download and a text-only download of original HTML. Close the pane to continue chatting, or choose **Open artifact preview** under the original reply. An already dismissed artifact does not automatically reopen merely because of another response or navigation.

The detector runs once on successful completed replies, never for individual streamed tokens. The detector and panel load lazily; ordinary streaming and mobile account/skill controls are unchanged. The preview does not execute scripts, grant permissions, load remote fonts/images, navigate, or submit forms. It uses the shared inert-template sanitizer, fixed restrictive CSP and an iframe with no sandbox permissions and no referrer. Unsupported markup such as script, SVG, external assets and iframes can be absent from the canvas. Download original HTML as text if you need the unchanged code for a separately controlled development environment.

Edits are local to the open panel and do not rewrite model transcript or cloud data. Reopening from a reply restores the original generated code. No additional AI request is made to detect, preview, edit, or export an artifact.
