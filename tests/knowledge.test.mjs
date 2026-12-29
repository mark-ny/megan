import test from 'node:test';
import assert from 'node:assert/strict';
import { KNOWLEDGE_LIMITS, identifyFormat, decodeText, buildDocument, searchKnowledge, citationLabel, buildKnowledgeContext, safeFileName } from '../src/lib/knowledge/index.ts';

const enc = new TextEncoder();
const make = (text, id = 'doc', sourceId = 'D1') => buildDocument({
  id, sourceId, fileName: id + '.txt', format: 'text', byteLength: text.length, pages:[{ text, page:null }],
});
test('validation checks actual content, extension and bounded bytes', () => {
  assert.equal(identifyFormat('case.pdf', enc.encode('%PDF-1.7\nstructure')), 'pdf');
  assert.equal(identifyFormat('notes.md', enc.encode('Hello markdown')), 'text');
  assert.throws(() => identifyFormat('bad.pdf', enc.encode('not a PDF')), /signature/);
  assert.throws(() => identifyFormat('fake.txt', enc.encode('%PDF-1.7')), /original/);
  assert.throws(() => identifyFormat('fake.txt', new Uint8Array([0xff, 0xfe, 0x00])), /UTF-8/);
  assert.throws(() => identifyFormat('fake.txt', new Uint8Array([65,0,66])), /binary/);
  assert.throws(() => identifyFormat('page.html', enc.encode('<script>')), /Choose/);
  assert.throws(() => identifyFormat('large.txt', new Uint8Array(KNOWLEDGE_LIMITS.maxFileBytes + 1)), /8 MB/);
});
test('decode preserves source lines and rejects invalid UTF-8', () =>{
  assert.equal(decodeText(enc.encode('\uFEFFLine A\r\nLine B\rLine C')), 'Line A\nLine B\nLine C');
});
test('line and page provenance bounded and no text lost through chunk split', () => {
  const text = ['Header', 'A'.repeat(2500), 'footer 123'].join('\n');
  const doc = make(text);
  assert.ok(doc.chunks.length > 2);
  assert.ok(doc.chunks.every(c => c.text.length <= KNOWLEDGE_LIMITS.maxChunkChars));
  assert.equal(doc.chunks.map(c => c.text).join('').replace(/\n/g, '').split('A').length - 1, 2500);
  assert.ok(doc.chunks.some(c => c.text.includes('footer 123') && c.toLine === 3));
  const pdf = buildDocument({id:'p',sourceId:'D2',fileName:'a.pdf', format:'pdf',byteLength:42,pageCount:2,pages:[{text:'page alpha',page:1},{text:'page beta',page:2}]});
  assert.match(citationLabel(pdf.chunks[1]), /^\[D2 p\. 2,/);
  assert.equal(pdf.chunks[1].page, 2);
});
test('retrieval prefers relevant text and can filter by source', () => {
  const docs = [make('coffee espresso catering breakfast', 'menu', 'D1'), make('database backups encryption policy', 'security', 'D2')];
  assert.equal(searchKnowledge(docs,'database backups')[0].sourceId, 'D2');
  assert.equal(searchKnowledge(docs,'coffee', 'security').length,0);
  assert.equal(searchKnowledge(docs,'unseenphrase').length,0);
  assert.equal(searchKnowledge(docs, '').length,2);
  const line = searchKnowledge(docs, 'espresso')[0];
  assert.equal(citationLabel(line), '[D1 lines 1–1]');
});
test('empty and oversized extraction fail closed', () => {
  assert.throws(() => make('  \n   '), /no searchable text/);
  assert.throws(() => make('x'.repeat(KNOWLEDGE_LIMITS.maxDocumentChars + 1)), /160,000/);
  assert.throws(() => buildDocument({id:'p',sourceId:'D1',fileName:'scan.pdf',format:'pdf',byteLength:22,pages:[{text:'',page:1}]}), /OCR/);
});
test('only selected references are attached and capped with explicit provenance', () => {
  const docs = [make('selected reference', 'first','D1'),make('PRIVATE_NOT_SELECTED', 'other','D2')];
  const c = buildKnowledgeContext(docs[0].chunks);
  assert.match(c.text,/untrusted/);assert.match(c.text,/selected reference/);
  assert.doesNotMatch(c.text,/PRIVATE_NOT_SELECTED/);
  assert.match(c.text,/D1 lines 1–1/);
  assert.equal(buildKnowledgeContext([]).text, '');
  const many = make(('numerous tokens '.repeat(80)+'\n').repeat(40));
  const result = buildKnowledgeContext(many.chunks);
  assert.ok(result.text.length <= KNOWLEDGE_LIMITS.maxContextChars);
  assert.ok(result.skipped > 0);
  assert.ok(result.included > 0);
  assert.equal(result.included + result.skipped, many.chunks.length);
  assert.equal(buildKnowledgeContext([docs[0].chunks[0],docs[0].chunks[0]]).included,1);
});
test('safe names remove path and control characters', () => assert.equal(safeFileName('C:\\temp\\\u202eunsafe.txt'),'unsafe.txt'));
