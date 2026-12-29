import { ARTIFACT_LIMIT_BYTES, type Artifact } from './artifacts';

export type ChatArtifact = { artifact: Artifact; cssOnly: boolean };
type Fence = { kind: string; source: string };

// A bounded, line-based Markdown fence reader. Ignore fence-like text inside
// other languages, and never accept an unclosed block.
const LIMIT = 100_000;
export function readFencedCode(answer: string): Fence[] {
  if (answer.length > LIMIT) return [];
  const blocks: Fence[] = [];
  let open: { char: string; length: number; kind: string; lines: string[] } | null = null;
  for (const line of answer.replace(/\r\n?/g, '\n').split('\n')) {
    const boundary = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/.exec(line);
    if (open) {
      if (boundary && boundary[1][0] === open.char && boundary[1].length >= open.length && !boundary[2].trim()) {
        blocks.push({ kind: open.kind, source: open.lines.join('\n').trim() }); open = null;
      } else open.lines.push(line);
    } else if (boundary) {
      const kind = boundary[2].trim().toLowerCase().split(/\s+/)[0] || '';
      if (boundary[1][0] === '`' && boundary[2].includes('`')) continue;
      open = { char: boundary[1][0], length: boundary[1].length, kind, lines: [] };
    }
    if (blocks.length > 30) return [];
  }
  // Avoid pairing a complete HTML snippet with partly generated CSS, or
  // auto-opening an answer still containing an unfinished fenced block.
  return open ? [] : blocks;
}

const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const OPTIONAL = new Set('li dt dd p rt rp optgroup option colgroup thead tbody tfoot tr td th'.split(' '));
const RAW = new Set(['script','style','textarea','title']);

// HTML repair in browsers is intentionally permissive, so first require
// an actually closed page or substantial, balanced HTML fragment. This is
// detection only, not sanitization; buildArtifactPreview remains the guard.
export function completeHTML(source: string): boolean {
  if (!source || source.length > LIMIT) return false;
  if (!/<(?:html|body|main|section|article|header|footer|nav|div|form|table|h[1-6]|p|aside|ul|ol|figure)\b/i.test(source)) return false;
  const full = /<!doctype\s+html\b|<html\b/i.test(source);
  if (full && (!/<html\b/i.test(source) || !/<\/html\s*>\s*$/i.test(source) || !/<body\b/i.test(source))) return false;
  const stack: string[] = [];
  let count = 0;
  let i = 0;
  while (i < source.length) {
    const start = source.indexOf('<', i);
    if (start < 0) break;
    if (source.startsWith('<!--', start)) {
      const end = source.indexOf('-->', start + 4);
      if (end < 0) return false;
      i = end + 3; continue;
    }
    const hit = /^<\/?([a-z][a-z0-9:-]*)\b/i.exec(source.slice(start));
    if (!hit) {
      const declaration = /^<!doctype\s+html[^>]*>/i.exec(source.slice(start));
      if (declaration) { i = start + declaration[0].length; continue; }
      // Plain lower-than operators may occur in text.
      if (/^<[/!]|^<[a-z]/i.test(source.slice(start))) return false;
      i = start + 1; continue;
    }
    const name = hit[1].toLowerCase();
    const closing = source[start + 1] === '/';
    // Quoted attributes may contain >; require a literal complete tag.
    let end = start + hit[0].length, quote = '';
    for (; end < source.length; end++) {
      const ch = source[end];
      if (quote) { if (ch === quote) quote = ''; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '>') break;
      else if (ch === '<') return false;
    }
    if (end === source.length || ++count > 1600) return false;
    const tagText = source.slice(start, end + 1);
    i = end + 1;
    if (closing) {
      if (VOID.has(name)) continue;
      while (stack.at(-1) !== name && OPTIONAL.has(stack.at(-1) || '')) stack.pop();
      if (stack.pop() !== name) return false;
      continue;
    }
    if (VOID.has(name) || /\/\s*>$/.test(tagText) && (name === 'svg' || stack.includes('svg'))) continue;
    if (OPTIONAL.has(name) && stack.at(-1) === name) stack.pop();
    if (name !== 'p' && /^(main|section|article|div|header|footer|ul|ol|h[1-6]|table)$/.test(name) && stack.at(-1) === 'p') stack.pop();
    if (RAW.has(name)) {
      const close = new RegExp('</' + name + '\\s*>', 'ig'); close.lastIndex = i;
      const found = close.exec(source); if (!found) return false;
      i = close.lastIndex; continue;
    }
    stack.push(name);
    if (stack.length > 45) return false;
  }
  // A snippet must have at least one completed element, and no dangling
  // non-optional tags; the closing Markdown fence must also exist.
  while (OPTIONAL.has(stack.at(-1) || '')) stack.pop();
  return count >= 2 && stack.length === 0;
}

// Lexically complete stylesheet: reject unterminated quoted strings,
// comments, brackets or blocks. CSS is never interpreted as HTML.
export function completeCSS(source: string): boolean {
  if (!source || source.length > 32_000 || /<\s*\/\s*style/i.test(source)) return false;
  const stack: string[] = [];
  let quote = '', comment = false, rules = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i], next = source[i+1];
    if (comment) { if (ch === '*' && next === '/') { comment=false;i++; } continue; }
    if (quote) { if (ch === '\\') i++; else if (ch === quote) quote=''; continue; }
    if (ch === '/' && next === '*') { comment=true;i++; continue; }
    if (ch === '"' || ch === "'") { quote=ch;continue; }
    if (ch === '\\') { i++;continue; }
    if (ch === '{' || ch === '(' || ch === '[') { stack.push(ch);if(ch==='{')rules++; }
    if (ch === '}' || ch === ')' || ch === ']') {
      const needed=ch==='}'?'{':ch===')'?'(':'[';
      if(stack.pop()!==needed)return false;
    }
    if(stack.length>45)return false;
  }
  return !comment&&!quote&&!stack.length&&rules>0;
}

export const CSS_SAMPLE = '<main class="container"><header class="header"><nav>Preview · Sample</nav></header><section class="hero"><h1>Style preview</h1><p>Your stylesheet is applied to this sample HTML.</p><div class="card"><h2>Example card</h2><p>Typography, colour and layout.</p><button class="button btn primary">Example button</button></div></section><footer class="footer">Sample markup</footer></main>';

export function chatArtifact(answer: string): ChatArtifact | null {
  const blocks = readFencedCode(answer);
  const html = blocks.filter(b=>b.kind==='html'||b.kind==='htm');
  const css = blocks.filter(b=>b.kind==='css');
  if (html.length > 1 || html.some(b=>!completeHTML(b.source)) || css.some(b=>!completeCSS(b.source))) return null;
  const cssSource = css.map(b=>b.source).join('\n\n');
  if (cssSource.length>32_000 || (!html.length&&!cssSource)) return null;
  if (!html.length) {
    const artifact:Artifact={kind:'css',title:'CSS stylesheet',source:cssSource};
    return new TextEncoder().encode(cssSource).byteLength<=ARTIFACT_LIMIT_BYTES?{artifact,cssOnly:true}:null;
  }
  let source = html[0].source;
  if (cssSource) {
    const style='<style>\n'+cssSource+'\n</style>';
    // Attach CSS to the document; full-document closing tags are preserved.
    source = /<\/head\s*>/i.test(source) ? source.replace(/<\/head\s*>/i, m=>style+'\n'+m) : style+'\n'+source;
  }
  if (new TextEncoder().encode(source).byteLength>ARTIFACT_LIMIT_BYTES) return null;
  return {artifact:{title:'Generated website',kind:'html',source},cssOnly:false};
}
