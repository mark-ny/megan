/** Local-only artifacts. User/model input is never executed or sent anywhere. */
export const ARTIFACT_LIMIT_BYTES = 100_000;
export const ARTIFACT_KINDS = ['html', 'markdown', 'text', 'json', 'javascript', 'typescript', 'python', 'css'] as const;
export type ArtifactKind = typeof ARTIFACT_KINDS[number];
export type Artifact = { title: string; kind: ArtifactKind; source: string };
export type ArtifactDownload = { filename: string; mime: string; content: string };

const EXTENSIONS: Record<ArtifactKind, string> = {
  html: 'html', markdown: 'md', text: 'txt', json: 'json',
  javascript: 'js', typescript: 'ts', python: 'py', css: 'css',
};

export function validateArtifact(artifact: Artifact): string | null {
  if (!artifact || !ARTIFACT_KINDS.includes(artifact.kind)) return 'Unsupported artifact format.';
  if (typeof artifact.title !== 'string' || !artifact.title.trim() || artifact.title.length > 80) return 'Enter a title of 1–80 characters.';
  if (typeof artifact.source !== 'string' || !artifact.source.trim()) return 'Enter some content first.';
  if (new TextEncoder().encode(artifact.source).byteLength > ARTIFACT_LIMIT_BYTES) return 'Content is limited to 100 KB.';
  if (artifact.kind === 'json') {
    try { JSON.parse(artifact.source); } catch { return 'JSON must be valid before export.'; }
  }
  return null;
}

export function safeFilename(title: string, extension: string) {
  let basename = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56).replace(/-+$/g, '') || 'artifact';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(basename)) basename = 'artifact-' + basename;
  return basename + '.' + extension;
}

function escapeHTML(value: string) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}

export const PREVIEW_CSP = [
  "default-src 'none'", "script-src 'none'", "style-src 'unsafe-inline'",
  "img-src data:", "font-src 'none'", "connect-src 'none'", "media-src 'none'",
  "object-src 'none'", "frame-src 'none'", "child-src 'none'", "worker-src 'none'",
  "manifest-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

const SAFE_ELEMENTS = new Set(('a article aside b blockquote br button caption code col colgroup dd details div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr i img input label legend li main mark nav ol option p pre s section select small span strong style sub summary sup table tbody td textarea tfoot th thead tr u ul').split(' '));
const DROP_SUBTREES = new Set(('script noscript iframe frame frameset object embed template svg math canvas video audio picture source track link meta base title head portal fencedframe').split(' '));
const VOID = new Set(['br', 'col', 'hr', 'img', 'input']);
const SAFE_ATTRIBUTES = new Set(['id', 'class', 'title', 'style', 'role', 'dir', 'lang', 'width', 'height', 'colspan', 'rowspan', 'scope', 'alt', 'placeholder', 'value', 'rows', 'cols', 'checked', 'selected', 'open', 'start', 'reversed', 'type']);
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const MAX_NODES = 1400;
const MAX_DEPTH = 45;
/** Strip CSS resource-bearing tokens; CSP adds an independent denial layer.
 * Escaped CSS and image-set string URLs are intentionally omitted rather than reconstructed.
 */
function safeCSS(css:string):string|null{
  if(/\\|(?:image-set|src)\s*\(/i.test(css))return null;
  const cleaned=css.replace(/@import\s+[^;]+;?/gi,'').replace(/url\s*\((?:[^"'\)]|"[^"\n]*"|'[^'\n]*')*\)/gi,'none');
  if(/\burl\b|@import|image-set|@namespace/i.test(cleaned))return null;
  return cleaned;
}


export type SanitizedMarkup = { body: string; removed: number };
/**
 * Parse in inert template content; never mount the original HTML.
 * Output a limited HTML tree with no URL-bearing navigation, remote assets,
 * executable markup or active forms. CSP + opaque sandbox form independent
 * defense layers. Non-HTML namespaces are dropped in full.
 */
export function sanitizeHTML(source: string, doc: Document, options:{interactive?:boolean}={}): SanitizedMarkup {
  if (new TextEncoder().encode(source).byteLength > ARTIFACT_LIMIT_BYTES) throw new Error('HTML exceeds 100 KB.');
  const template = doc.createElement('template');
  template.innerHTML = source;
  let visited = 0;
  let removed = 0;

  function visit(node: Node, depth: number): string {
    if (++visited > MAX_NODES || depth > MAX_DEPTH) throw new Error('Preview is too complex. Reduce the number or nesting of elements.');
    if (node.nodeType === 3) return escapeHTML(node.nodeValue || '');
    if (node.nodeType !== 1) return '';
    const element = node as Element;
    const tag = element.localName.toLowerCase();
    if (element.namespaceURI !== HTML_NS || DROP_SUBTREES.has(tag)) { removed++; return ''; }
    if (!SAFE_ELEMENTS.has(tag)) {
      removed++;
      return Array.from(element.childNodes).map(n => visit(n, depth + 1)).join('');
    }
    if (tag === 'style') {
      // Serialize style as raw text only after rejecting literal closing tags.
      const css = element.textContent || '';
      if (css.length > 32_000 || /<\s*\/\s*style/i.test(css)) { removed++; return ''; }
      // Meta CSP blocks external resources. Strip import rules even in offline files.
      const clean=safeCSS(css);if(clean===null){removed++;return '';}if(clean!==css)removed++;return '<style>' + clean + '</style>';
    }

    const outputTag = tag === 'form' ? 'div' : tag;
    let attributes = '';
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase();
      const allowedNative = options.interactive && ((outputTag==='label' && name==='for') || (outputTag==='input' && ['name','min','max','step'].includes(name)) || (outputTag==='select' && name==='multiple'));
      if (attr.namespaceURI || (!SAFE_ATTRIBUTES.has(name) && !allowedNative)) {
        if (tag === 'img' && name === 'src' && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(attr.value)) {
          attributes += ' src="' + escapeHTML(attr.value) + '"';
        } else {
          removed++;
        }
        continue;
      }
      if (name === 'type' && tag === 'input' && !/^(text|email|number|search|password|checkbox|radio|range|color|tel|url|date|time)$/i.test(attr.value)) { removed++; continue; }
      if (name === 'type' && tag === 'button') continue;
      if(name==='style'){const clean=safeCSS(attr.value);if(clean===null){removed++;continue;}if(clean!==attr.value)removed++;attributes += ' style="'+escapeHTML(clean)+'"';continue;}
      attributes += ' ' + name + '="' + escapeHTML(attr.value) + '"';
    }
    // Interactive controls only opt in to native browser state, not scripts, navigation or forms.
    // Password inputs stay disabled to avoid deceptive credential prompts.
    const enableNative = options.interactive && !(outputTag==='input' && element.getAttribute('type')?.toLowerCase()==='password');
    if (['input', 'textarea', 'select', 'button'].includes(outputTag) && !enableNative) attributes += ' disabled';
    if (outputTag === 'button') attributes += ' type="button"';
    if (VOID.has(outputTag)) return '<' + outputTag + attributes + '>';
    return '<' + outputTag + attributes + '>' +
      Array.from(element.childNodes).map(n => visit(n, depth + 1)).join('') + '</' + outputTag + '>';
  }

  const body = Array.from(template.content.childNodes).map(node => visit(node, 0)).join('');
  return { body, removed };
}

const DOCUMENT_STYLE = `
:root{color-scheme:light;font:16px/1.6 system-ui,sans-serif;background:#fff;color:#202b2b}
body{margin:0 auto;padding:30px;max-width:900px;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.22}h1{font-size:2rem}h2{font-size:1.5rem}h3{font-size:1.2rem}
p,ul,ol,pre{margin:12px 0}pre{background:#f2f5f4;padding:16px;overflow:auto;border-radius:8px;white-space:pre-wrap}
code{font-family:ui-monospace,monospace}img{max-width:100%;height:auto}
table{border-collapse:collapse}th,td{border:1px solid #d0d9d5;padding:8px}
@media (max-width:420px){body{padding:16px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

function documentHTML(title: string, body: string, style = DOCUMENT_STYLE) {
  // Fixed CSP is placed first, before any user content can be interpreted.
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + escapeHTML(PREVIEW_CSP) +
    '"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeHTML(title) +
    '</title><style>' + style + '</style></head><body>' + body + '</body></html>';
}

/** Small safe, deterministic Markdown subset; raw HTML and URLs stay text. */
export function markdownToHTML(source: string): string {
  let out = '';
  let list: 'ul' | 'ol' | null = null;
  let fence = false;
  const closeList = () => { if (list) out += '</' + list + '>'; list = null; };
  const inline = (value: string) => escapeHTML(value)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*```/.test(line)) {
      closeList();
      out += fence ? '</code></pre>' : '<pre><code>';
      fence = !fence;
      continue;
    }
    if (fence) { out += escapeHTML(line) + '\n'; continue; }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const bullet = /^(\s*[-*+]\s+|\s*\d+\.\s+)(.+)$/.exec(line);
    if (bullet) {
      const type = /^\s*\d/.test(bullet[1]) ? 'ol' : 'ul';
      if (list !== type) { closeList(); list = type; out += '<' + list + '>'; }
      out += '<li>' + inline(bullet[2]) + '</li>';
      continue;
    }
    closeList();
    if (heading) out += '<h' + heading[1].length + '>' + inline(heading[2]) + '</h' + heading[1].length + '>';
    else if (/^\s*---+\s*$/.test(line)) out += '<hr>';
    else if (line.trim()) out += '<p>' + inline(line) + '</p>';
  }
  closeList();
  if (fence) out += '</code></pre>';
  return out;
}

export function buildArtifactPreview(artifact: Artifact, doc: Document, options:{interactive?:boolean}={}): { html: string; removed: number } {
  const error = validateArtifact(artifact);
  if (error) throw new Error(error);
  if (artifact.kind === 'html') {
    const sanitized = sanitizeHTML(artifact.source, doc, options);
    return { html: documentHTML(artifact.title, sanitized.body,
      ':root{font:16px/1.5 system-ui,sans-serif;color:#202b2b;background:#fff}body{margin:0;overflow-wrap:anywhere}img{max-width:100%}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}'),
      removed: sanitized.removed };
  }
  const body = artifact.kind === 'markdown' ? markdownToHTML(artifact.source) : '<pre><code>' + escapeHTML(artifact.source) + '</code></pre>';
  return { html: documentHTML(artifact.title, body), removed: 0 };
}

/** HTML exports default to safe, static output. Unmodified HTML is text only. */
export function createArtifactDownload(artifact: Artifact, doc: Document, originalHTML = false): ArtifactDownload {
  const error = validateArtifact(artifact);
  if (error) throw new Error(error);
  if (artifact.kind === 'html') {
    if (originalHTML) return { filename: safeFilename(artifact.title, 'html.txt'), mime: 'text/plain;charset=utf-8', content: artifact.source };
    return { filename: safeFilename(artifact.title, 'html'), mime: 'text/html;charset=utf-8', content: buildArtifactPreview(artifact, doc).html };
  }
  const content = artifact.kind === 'json' ? JSON.stringify(JSON.parse(artifact.source), null, 2) + '\n' : artifact.source;
  // Executable code is downloaded as plain text with its chosen extension; it
  // is never executed here. JSON and Markdown remain editable source files.
  return { filename: safeFilename(artifact.title, EXTENSIONS[artifact.kind]), mime: 'text/plain;charset=utf-8', content };
}

export const ARTIFACT_TEMPLATES: ReadonlyArray<Artifact> = [
  { title: 'Landing page', kind: 'html', source: `<style>
body{background:#101a19;color:#e9f6f1;font-family:system-ui,sans-serif}
main{min-height:65vh;display:grid;place-items:center;padding:4rem 2rem}
section{max-width:38rem}
small{letter-spacing:.16em;color:#b0f0cd}
h1{font-size:clamp(2.4rem,7vw,4.5rem);line-height:1.05;margin:1rem 0}
p{color:#bed0c9;font-size:1.05rem}
.cta{display:inline-block;background:#b0f0cd;color:#102c20;border-radius:.6rem;padding:.8rem 1rem;font-weight:700}
</style>
<main><section><small>YOUR NEXT PROJECT</small><h1>Make the first impression count.</h1><p>A simple, focused static landing page. Add your own product, story and style.</p><span class="cta">Discover more</span></section></main>` },
  { title: 'Project brief', kind: 'markdown', source: '# Project brief\n\n## Goal\nDescribe the outcome and target audience.\n\n## Scope\n- Define deliverables\n- Identify constraints\n- Set review milestones\n\n## Next step\nWrite one measurable action.' },
  { title: 'Data record', kind: 'json', source: '{\n  "project": "Megan",\n  "status": "draft",\n  "tasks": []\n}' },
  { title: 'JavaScript utility', kind: 'javascript', source: 'let quantity = 3;\nlet unitPrice = 14;\nconsole.log("Total:", quantity * unitPrice);\n' },
  { title: 'Interactive counter', kind: 'html', source: `<main style="padding:2rem"><h1>Interactive counter</h1><button id="counter">Increment</button><p id="output">0</p></main><script>let n=0; document.getElementById('counter').addEventListener('click',()=>{n++; document.getElementById('output').textContent=String(n);});</script>` },
];
