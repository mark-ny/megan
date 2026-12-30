import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_TRANSCRIPT,MAX_SPOKEN,preferredLocalVoice,speechChunks,transcriptOf} from '../src/lib/voice/speech';

test('final transcript accumulates complete results and does not submit interim words',()=>{
 const list=[{isFinal:true,0:{transcript:' First phrase '}},{isFinal:false,0:{transcript:'working'}}];
 assert.equal(transcriptOf(list),'First phrase');
 assert.equal(transcriptOf(list,true),'First phrase working');
 assert.equal(transcriptOf([list[0],{isFinal:true,0:{transcript:'second phrase'}}]),'First phrase second phrase');
 assert.equal(transcriptOf([{isFinal:true,0:{transcript:'a'.repeat(MAX_TRANSCRIPT+10)}}]).length,MAX_TRANSCRIPT);
});
test('only local voices are selectable, including locale fallback',()=>{
 const voices=[{voiceURI:'remote',name:'Remote',lang:'en-KE',localService:false,default:true},{voiceURI:'local-sw',name:'Local Swahili',lang:'sw-KE',localService:true},{voiceURI:'local-en',name:'Local English',lang:'en-GB',localService:true,default:true}];
 assert.equal(preferredLocalVoice(voices,'remote','en-KE')?.voiceURI,'local-en');
 assert.equal(preferredLocalVoice(voices,'','sw-KE')?.voiceURI,'local-sw');
 assert.equal(preferredLocalVoice(voices,'local-en','sw-KE')?.voiceURI,'local-en');
 assert.equal(preferredLocalVoice(voices.slice(0,1),'remote','en-KE'),undefined);
});
test('bounded speech chunks omit fenced code and remote links; preserve readable text',()=>{
 const text='## Hello\n[Read the guide](https://example.test/private-secret) and **continue**.\n```js\nconst secret="do_not_read";\n```\nhttps://example.test/never-read\n'+('hello world. '.repeat(1800));
 const {chunks,limited}=speechChunks(text);
 assert.equal(limited,true);assert.ok(chunks.length>5);assert.ok(chunks.every(x=>x.length<=200));
 const spoken=chunks.join(' ');assert.ok(spoken.length<=MAX_SPOKEN+chunks.length);assert.match(spoken,/Hello Read the guide and continue\. Code block omitted\./);assert.doesNotMatch(spoken,/private-secret|do_not_read|never-read|https:/);
});
