import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rollingChatHistory,continuationDelta,continuationInstruction} from '../src/lib/intelligence/continuation';
import {validateChat,MAX_REQUEST_BYTES,type ChatMessage} from '../src/lib/intelligence/protocol';
const metadata={provider:'openrouter',modelId:'openrouter/free',routing:'reasoning',allowFallback:true,stream:true};
test('rolling history retains exact original task and latest assistant tail for >60k answer',()=>{
 const task={role:'user' as const,content:'Build a dashboard with the specified feature.'};
 const partial=('a long answer with unique blocks\n').repeat(10_000)+'LAST-LINE';
 const h=rollingChatHistory([task],partial,metadata);
 assert.deepEqual(h[0],task);
 assert.ok(h[1].content.endsWith('LAST-LINE'));
 assert.equal(h[1].content.length,28_000);
 assert.match(h[2].content,/most recent portion/);
 const request={...metadata,messages:h};
 validateChat(request,new Set());
 assert.ok(Buffer.byteLength(JSON.stringify(request))<=MAX_REQUEST_BYTES);
});
test('serialized bytes, UTF16, attachments and complete recent turns stay within protocol limits',()=>{
 const history:ChatMessage[]=[];
 for(let i=0;i<55;i++)history.push({role:'user',content:'Earlier '+i},{role:'assistant',content:'𐀀"\\'.repeat(10_000)});
 const task={role:'user' as const,content:'Exact last task '+('🙂'.repeat(10_000))};
 history.push(task);
 const meta={...metadata,context:[{title:'Skill',text:'🙂'.repeat(24_000),kind:'skill'}]};
 const h=rollingChatHistory(history,'🙂'.repeat(40_000)+'LAST',meta);
 assert.deepEqual(h.at(-3),task);assert.ok(h.at(-2)!.content.endsWith('LAST'));assert.doesNotMatch(h.at(-2)!.content,/^[\uDC00-\uDFFF]/);
 const request={...meta,messages:h};
 validateChat(request,new Set());
 assert.ok(Buffer.byteLength(JSON.stringify(request))<=MAX_REQUEST_BYTES);
});
test('open fence continuation and exact overlap removal',()=>{
 assert.match(continuationInstruction('Intro\n```html\n<div>'),/Do not emit another opening fence/);
 assert.doesNotMatch(continuationInstruction('```html\n<div>\n```\n'),/still open/);
 const overlap='long unique code block '.repeat(12);
 const previous='intro\n'+overlap;
 assert.equal(continuationDelta(previous,overlap+'NEW',true),'NEW');
 assert.equal(continuationDelta(previous,overlap,true),'');
 assert.equal(continuationDelta(previous,'\n</div>\n```',true),'\n</div>\n```');
 assert.equal(continuationDelta('<div><div></div>','</div>',true),'</div>');
});
