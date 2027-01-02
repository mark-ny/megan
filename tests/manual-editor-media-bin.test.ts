import test from 'node:test';
import assert from 'node:assert/strict';
import {organizeMedia,duplicateProjectName} from '../src/lib/manual-editor/media-bin';
import type {AssetMetadata} from '../src/lib/manual-editor/timeline';

const make=(name:string,mime:string,size:number)=>({meta:{name,mime,size,id:name,durationMs:1000,width:320,height:180} as AssetMetadata,extra:'original object'});
const video10=make('Clip 10.webm','video/webm',100),image=make('Café.png','image/png',50),video2=make('clip 2.webm','video/webm',100),audio=make('Voice.wav','audio/wav',200);
const assets=Object.freeze([video10,image,video2,audio]);

test('view filters by real media kind and preserves import order and object identity',()=>{
 for(const [filter,expected] of [['all',assets],['video',[video10,video2]],['image',[image]],['audio',[audio]]] as const){
  const result=organizeMedia(assets,'',filter,'imported');
  assert.deepEqual(result,expected);
  result.forEach((a,i)=>assert.equal(a,expected[i]));
 }
 assert.notEqual(organizeMedia(assets,'','all','imported'),assets);
});
test('search case, Unicode normalization, whitespace, combined kind and no matches',()=>{
 assert.deepEqual(organizeMedia(assets,'  CLIP ','video','imported'),[video10,video2]);
 assert.deepEqual(organizeMedia(assets,'cafe\u0301','image','imported'),[image]);
 assert.deepEqual(organizeMedia(assets,'clip','audio','imported'),[]);
 assert.deepEqual(organizeMedia(assets,'no match','all','imported'),[]);
});
test('natural name ordering, reverse ordering, stable size ties and no mutation',()=>{
 assert.deepEqual(organizeMedia(assets,'','video','name-asc'),[video2,video10]);
 assert.deepEqual(organizeMedia(assets,'','video','name-desc'),[video10,video2]);
 assert.deepEqual(organizeMedia(assets,'','all','size-desc'),[audio,video10,video2,image]);
 assert.deepEqual(assets,[video10,image,video2,audio]);
});
test('named copies are unique, case-insensitive and Unicode-normalized',()=>{
 assert.equal(duplicateProjectName('Draft',['Draft']),'Draft (copy)');
 assert.equal(duplicateProjectName('Draft',['Draft','DRAFT (COPY)','Draft (copy 2)']),'Draft (copy 3)');
 assert.equal(duplicateProjectName('Café',['Cafe\u0301 (copy)']),'Café (copy 2)');
});
test('long Unicode names retain complete code points and copy suffix',()=>{
 const name='😀'.repeat(120),copy=duplicateProjectName(name,[]);
 assert.equal(Array.from(copy).length,120);assert.ok(copy.endsWith(' (copy)'));
 const second=duplicateProjectName(name,[copy]);assert.equal(Array.from(second).length,120);
 // The longer suffix truncates a different base, but still uses copy numbering.
 assert.ok(second.endsWith(' (copy 2)'));
});
