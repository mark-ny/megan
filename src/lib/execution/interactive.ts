import {ARTIFACT_LIMIT_BYTES,PREVIEW_CSP,sanitizeHTML,validateArtifact,type Artifact} from './artifacts';
import {compileSubset,SUBSET_LIMITS,TRUSTED_SUBSET_RUNTIME} from './subset';
export type InteractivePreview={html:string;removed:number};
const esc=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
/** Only this trusted interpreter runs in opaque-origin iframe. Untrusted JavaScript is AST data. */
export function buildInteractivePreview(artifact:Artifact,doc:Document):InteractivePreview{
 const error=validateArtifact(artifact);if(error)throw Error(error);
 if(!['html','javascript'].includes(artifact.kind))throw Error('Interactive run supports HTML and the limited JavaScript subset only.');
 let source=artifact.source,body='',removed=0;
 if(artifact.kind==='html'){
  if(new TextEncoder().encode(source).byteLength>ARTIFACT_LIMIT_BYTES)throw Error('HTML exceeds 100 KB.');
  const template=doc.createElement('template');template.innerHTML=source;
  if(template.content.querySelector('[id^="__megan_"]'))throw Error('Reserved preview element ID.');
  const scripts=Array.from(template.content.querySelectorAll('script'));
  if(scripts.length>6||scripts.some(s=>s.hasAttribute('src')||!['','text/javascript','application/javascript'].includes((s.getAttribute('type')||'').toLowerCase())))throw Error('Only local inline scripts are supported; no modules, imports or remote scripts.');
  source=scripts.map(s=>s.textContent||'').join('\n');
  const sanitized=sanitizeHTML(artifact.source,doc,{interactive:true});body=sanitized.body;removed=Math.max(0,sanitized.removed-scripts.length);
 }
 const program=source.trim()?compileSubset(source):[];
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
 const csp=PREVIEW_CSP.replace("script-src 'none'",`script-src 'nonce-${nonce}'`);
 // JSON is inert data, escaped before embedding into trusted script. No source concatenation/eval.
 const encoded=JSON.stringify(program).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
 const style=':root{font:16px/1.5 system-ui,sans-serif;color:#202b2b;background:white}body{margin:0;overflow-wrap:anywhere}img{max-width:100%}#__megan_run_panel{padding:10px;color:#222;background:#eee;border-top:1px solid #bbb;font:12px/1.5 monospace}#__megan_run_output{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0}';
 const html='<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+esc(csp)+'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(artifact.title)+'</title><style>'+style+'</style></head><body><div id="__megan_artifact">'+body+'</div><section id="__megan_run_panel"><strong id="__megan_run_status">Preparing limited JavaScript</strong><pre id="__megan_run_output"></pre></section><script nonce="'+nonce+'">'+TRUSTED_SUBSET_RUNTIME+'\nrunSubset('+encoded+','+JSON.stringify(SUBSET_LIMITS)+',document);</script></body></html>';
 return {html,removed};
}
