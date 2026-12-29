import test from 'node:test';
import assert from 'node:assert/strict';
import {chatArtifact,completeCSS,completeHTML,readFencedCode} from '../src/lib/execution/chat-artifact';
const fenced=(kind:string,source:string)=>'\x60\x60\x60'+kind+'\n'+source+'\n\x60\x60\x60';
const page='<!DOCTYPE html><html><head><title>Demo</title><style>body { color: red }</style></head><body><main><h1>Hello</h1><img alt=">" src="https://example.invalid/x"></main></body></html>';
test('detects complete fenced HTML pages and complete HTML fragments',()=>{
 assert.equal(chatArtifact('Here you go:\n'+fenced('HTML',page))?.artifact.kind,'html');
 assert.equal(chatArtifact(fenced('html','<main><h1>Hero</h1></main>'))?.artifact.source,'<main><h1>Hero</h1></main>');
 assert.ok(completeHTML('<main><p>hello</p><br><img src=">"></main>'));
 assert.ok(completeHTML('<ul><li>One<li>Two</ul>'));
 assert.ok(completeHTML('<div><script>if(1<2){alert(1)}</script><h1>Demo</h1></div>'));
});
test('HTML with separate CSS includes stylesheet in original document',()=>{
 const result=chatArtifact(fenced('html',page)+'\nSeparate stylesheet:\n'+fenced('css','body { background: #abc; }'));
 assert.ok(result);
 assert.match(result.artifact.source,/<style>\nbody \{ background: #abc; \}\n<\/style>\n<\/head>/);
 assert.ok(completeHTML(result.artifact.source));
});
test('stylesheet alone has plainly indicated sample preview',()=>{
 const result=chatArtifact(fenced('css','.card { color: blue; }'));
 assert.ok(result?.cssOnly);
 assert.equal(result?.artifact.kind,'css');
 assert.equal(result?.artifact.source,'.card { color: blue; }');
 assert.ok(completeCSS('@media (min-width:500px) { .a { color: green; content: "}"; } }'));
});
test('ordinary prose, other languages, raw HTML, unclosed fences and incomplete html do not open',()=>{
 assert.equal(chatArtifact('HTML stands for hypertext.'),null);
 assert.equal(chatArtifact(page),null);
 assert.equal(chatArtifact(fenced('javascript','const x = "<main>hi</main>"')),null);
 assert.equal(chatArtifact('\x60\x60\x60html\n'+page),null);
 assert.equal(chatArtifact(fenced('html','<html><body><main>Unfinished</main></body>')),null);
 assert.equal(chatArtifact(fenced('html','<div><span>unfinished</div>')),null);
 assert.equal(chatArtifact(fenced('html',page)+'\n\x60\x60\x60css\nbody {'),null);
 assert.equal(chatArtifact(fenced('css','body { color:red;')),null);
 assert.equal(chatArtifact(fenced('css','body { content:"</style><script>x</script>" }')),null);
 assert.equal(chatArtifact(fenced('html',page)+'\n'+fenced('html',page)),null);
 assert.equal(chatArtifact(fenced('html',page)+'\n'+fenced('css','body{color:red;}/*unclosed')),null);
});
test('fence parser ignores quoted embedded language fences and limits input',()=>{
 const wrapped='\x60\x60\x60\x60markdown\n'+fenced('html',page)+'\n\x60\x60\x60\x60';
 assert.deepEqual(readFencedCode(wrapped).map(b=>b.kind),['markdown']);
 assert.equal(chatArtifact(wrapped),null);
 assert.equal(chatArtifact(fenced('html','<div>'+'x'.repeat(100001)+'</div>')),null);
});
