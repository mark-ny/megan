import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isTransientTemplatePreviewError,renderTemplatePreviewOnceMore} from '../src/app/video/reference-template-preview-retry';
const drift=new Error('Local playback fell behind the edit timeline (-159 ms). Close other tabs and try again.');
const sync=new Error('Local playback could not stay synchronized with the selected trim. Close other tabs and try again.');
test('exact transient messages are eligible, invalid and abort errors are not',()=>{
 assert.equal(isTransientTemplatePreviewError(drift),true);assert.equal(isTransientTemplatePreviewError(sync),true);
 assert.equal(isTransientTemplatePreviewError(new Error('Local playback stalled. Keep the editor visible and try again.')),true);
 assert.equal(isTransientTemplatePreviewError(new Error('Recorded video did not complete valid decoded playback.')),true);
 assert.equal(isTransientTemplatePreviewError(new Error('Recorded duration (2650 ms) drifted beyond the selected edit (3000 ms). Try 360p or a shorter timeline.')),true);
 for(const e of [new Error('Local playback fell behind the edit timeline invalid value'),new Error('Browser audio export requires an active foreground user gesture.'),new Error('A selected local video is unavailable or changed. Reattach it.'),new Error('Recording exceeded the 64 MiB export limit. Try a shorter timeline or 360p.'),new Error('The local video cannot be decoded.'),new DOMException('Cancelled','AbortError'),'Local playback stalled. Keep the editor visible and try again.'])assert.equal(isTransientTemplatePreviewError(e),false)
});
test('a verified first result returns directly without a retry',async()=>{
 let calls=0,retries=0;const result=await renderTemplatePreviewOnceMore(async()=>{calls++;return 'verified'},{signal:new AbortController().signal,isCurrent:()=>true,onRetry:()=>retries++,wait:async()=>{}});
 assert.equal(result,'verified');assert.equal(calls,1);assert.equal(retries,0)
});
test('exactly one retry reuses the same closure and returns only verified second result',async()=>{
 const prepared={source:'same actual bytes'};const seen:object[]=[];let calls=0,retries=0,settled=0;
 const result=await renderTemplatePreviewOnceMore(async()=>{seen.push(prepared);if(++calls===1)throw drift;return 'verified second result'},{signal:new AbortController().signal,isCurrent:()=>true,onRetry:()=>retries++,wait:async()=>{settled++}});
 assert.equal(result,'verified second result');assert.equal(calls,2);assert.equal(retries,1);assert.equal(settled,1);assert.equal(seen[0],seen[1])
});
test('persistent drift fails after two attempts with no hidden third retry',async()=>{
 let calls=0,retries=0;
 await assert.rejects(renderTemplatePreviewOnceMore(async()=>{if(++calls===1)throw drift;throw sync},{signal:new AbortController().signal,isCurrent:()=>true,onRetry:()=>retries++,wait:async()=>{}}),/stay synchronized/);
 assert.equal(calls,2);assert.equal(retries,1)
});
test('invalid input, abort, changed recipe or hidden editor do not retry',async()=>{
 for(const kind of ['invalid','abort','changed'] as const){const c=new AbortController();let current=true,calls=0,retries=0;
 await assert.rejects(renderTemplatePreviewOnceMore(async()=>{calls++;if(kind==='abort')c.abort();if(kind==='changed')current=false;throw kind==='invalid'?new Error('Invalid media'):drift},{signal:c.signal,isCurrent:()=>current,onRetry:()=>retries++,wait:async()=>{}}));
 assert.equal(calls,1);assert.equal(retries,0)
 }
});
test('aborting or changing recipe during retry wait prevents second render',async()=>{
 for(const kind of ['abort','changed'] as const){const c=new AbortController();let current=true,calls=0,retries=0;
 await assert.rejects(renderTemplatePreviewOnceMore(async()=>{calls++;throw drift},{signal:c.signal,isCurrent:()=>current,onRetry:()=>retries++,wait:async()=>{kind==='abort'?c.abort():current=false}}));
 assert.equal(calls,1);assert.equal(retries,1)
 }
});
