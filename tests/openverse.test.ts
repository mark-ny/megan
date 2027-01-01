import test from 'node:test';import assert from 'node:assert/strict';
import {validateAssetSearch,openverseSearchURL,parseOpenverseResults,searchOpenverse,AssetError,boundedText} from '../src/lib/openverse/search';
import {createAssetHandler,createAssetLimiter} from '../src/lib/openverse/http';
const id='f0bab639-c330-46fa-ac87-9a2c1f5a9708';
const audio={id,title:'Car engine rev',creator:'recordist',source:'freesound',license:'cc0',license_version:'1.0',license_url:'https://creativecommons.org/publicdomain/zero/1.0/',foreign_landing_url:'https://freesound.org/people/recordist/sounds/1234',category:null,mature:false,duration:5000,tags:[{name:'engine'}],url:'https://evil.example/private.mp3',attribution:'unsafe injected text'};
const audioQuery={kind:'audio' as const,license:'cc0' as const,query:'car rev'};
const imageQuery={kind:'image' as const,license:'commercial' as const,query:'mountain & sky'};
const image={...audio,title:'Mountain',source:'flickr',license:'by',license_version:'4.0',license_url:'https://creativecommons.org/licenses/by/4.0/',foreign_landing_url:'https://www.flickr.com/photos/example/1234',thumbnail:`https://api.openverse.org/v1/images/${id}/thumb/`};
const result=(x:unknown)=>({results:[x]});
function mocked(data:unknown,status=200,headers:Record<string,string>={}):typeof fetch{return async()=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json',...headers}})}
test('input exact fields, trims and allows only SFX/images, no URL/identity fields',()=>{
 assert.deepEqual(validateAssetSearch({...audioQuery,query:' car rev '}),audioQuery);
 for(const x of [{...audioQuery,kind:'music'},{...audioQuery,query:'\n\n'},{...audioQuery,query:'a'.repeat(121)},{...audioQuery,accountId:'attacker'},{...audioQuery,license:'by-nc'},{...audioQuery,query:'x'}])assert.throws(()=>validateAssetSearch(x),AssetError);
});
test('fixed anonymous Openverse search with category-null Freesound and encoded query',()=>{
 const a=openverseSearchURL(audioQuery),i=openverseSearchURL(imageQuery);
 assert.equal(a.origin,'https://api.openverse.org');assert.equal(a.pathname,'/v1/audio/');assert.equal(a.searchParams.get('source'),'freesound');assert.equal(a.searchParams.get('license'),'cc0');assert.equal(a.searchParams.get('category'),null);assert.equal(a.searchParams.get('page_size'),'8');assert.equal(a.searchParams.get('mature'),'false');
 assert.equal(i.pathname,'/v1/images/');assert.equal(i.searchParams.get('q'),'mountain & sky');assert.equal(i.searchParams.get('license'),'cc0,pdm,by');
});
test('real Freesound metadata (null category) accepted and links/credit normalized; no asset bytes or raw download URL',()=>{
 const [r]=parseOpenverseResults(result(audio),audioQuery);assert.equal(r.sourceUrl,audio.foreign_landing_url);assert.equal(r.durationMs,5000);assert.equal(r.credit.includes('recordist'),true);assert.equal(r.openverseUrl,`https://openverse.org/audio/${id}`);assert.equal('url' in r,false);assert.equal(r.credit.includes('injected'),false);
});
test('reject explicit music, wrong sources, unverified licenses, malicious links, duplicates, mature or missing metadata',()=>{
 for(const patch of [{category:'music'},{title:'Original song'},{tags:[{name:'music'}]},{source:'jamendo'},{license:'by-nc'},{license_url:'https://evil.example/license'},{foreign_landing_url:'https://evil.example/a'},{foreign_landing_url:'javascript:alert(1)'},{duration:0},{duration:121000},{mature:true},{mature:null},{id:'bad'},{title:''}])assert.equal(parseOpenverseResults(result({...audio,...patch}),audioQuery).length,0,JSON.stringify(patch));
 assert.equal(parseOpenverseResults({results:[audio,audio]},audioQuery).length,1);
});
test('images CC BY credit required, no arbitrary thumbnails; CC0-only excludes BY',()=>{
 const [r]=parseOpenverseResults(result(image),imageQuery);assert.equal(r.license,'by');assert.equal(r.thumbnail,image.thumbnail);assert.equal(r.licenseUrl,'https://creativecommons.org/licenses/by/4.0/');
 assert.equal(parseOpenverseResults(result({...image,creator:''}),imageQuery).length,0);
 assert.equal(parseOpenverseResults(result({...image,foreign_landing_url:'https://127.0.0.1/'}),imageQuery).length,0);
 assert.equal(parseOpenverseResults(result({...image,thumbnail:'https://evil.example/track'}),imageQuery)[0].thumbnail,undefined);
 assert.equal(parseOpenverseResults(result(image),{...imageQuery,license:'cc0'}).length,0);
});
test('provider request no bearer, no redirect or paid fallback; upstream 429 truthful',async()=>{
 const signal=new AbortController().signal;let called=0;
 const r=await searchOpenverse(audioQuery,signal,async (url,init)=>{called++;assert.equal(new URL(String(url)).host,'api.openverse.org');assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');assert.equal(new Headers(init?.headers).has('authorization'),false);return new Response(JSON.stringify(result(audio)),{headers:{'x-ratelimit-available-anon_search':'8'}})});assert.equal(called,1);assert.equal(r.remaining,'8');assert.equal(r.results.length,1);
 await assert.rejects(()=>searchOpenverse(audioQuery,signal,mocked({},429)),(e:any)=>e.status===429);
 await assert.rejects(()=>searchOpenverse(audioQuery,signal,mocked({},402)),(e:any)=>e.status===503);
 await assert.rejects(()=>searchOpenverse(audioQuery,signal,mocked({unexpected:[]},200)),(e:any)=>e.status===502);
 await assert.rejects(()=>boundedText(new Response('x'.repeat(100)).body,5),AssetError);
});
test('login, origin, size and exact input validated before free search; no identity sent',async()=>{
 let authorized=true,origin=true,allowed=true,attempts=0;const handler=createAssetHandler({account:async()=>authorized?{id:'owner',email:'o@example.org'}:null,checkOrigin:()=>origin,allow:id=>{assert.equal(id,'owner');return allowed},search:async(input)=>{attempts++;assert.deepEqual(input,audioQuery);return {results:parseOpenverseResults(result(audio),input),remaining:'8'}}});
 function req(body:unknown){return new Request('https://megan.test/api/assets/openverse',{method:'POST',headers:{'content-type':'application/json',origin:'https://megan.test'},body:JSON.stringify(body)});}
 authorized=false;assert.equal((await handler(req(audioQuery))).status,401);authorized=true;origin=false;assert.equal((await handler(req(audioQuery))).status,403);origin=true;
 assert.equal((await handler(req({...audioQuery,query:'x'.repeat(3000)}))).status,400);assert.equal((await handler(req({...audioQuery,accountId:'wrong'}))).status,400);
 allowed=false;assert.equal((await handler(req(audioQuery))).status,429);allowed=true;const r=await handler(req(audioQuery));assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(attempts,1);
});
test('warm budget fails closed, cooldown and day reset',()=>{let time=Date.parse('2027-01-01T12:00:00Z');const allow=createAssetLimiter(()=>time);assert.equal(allow('a'),true);assert.equal(allow('b'),false);for(let i=0;i<3;i++){time+=2000;assert.equal(allow('a'),true);}time+=2000;assert.equal(allow('a'),false);for(let i=0;i<4;i++){time+=2000;assert.equal(allow('b'),true);}time+=2000;assert.equal(allow('c'),false);time+=86400000;assert.equal(allow('a'),true)});

const safeMp3='https://cdn.freesound.org/previews/1/1234_98765-hq.mp3';
const safeOgg='https://cdn.freesound.org/previews/1/1234_98765-lq.ogg';
test('positive SFX metadata plus matching CDN and filetype exports same bounded playable/downloadable preview',()=>{
 for(const [url,filetype] of [[safeMp3,'mp3'],[safeOgg,'ogg']]){
  const [r]=parseOpenverseResults(result({...audio,url,filetype}),audioQuery);
  assert.equal(r.previewUrl,url);assert.equal(r.downloadUrl,url);assert.equal(r.downloadKind,'audio-preview');
  assert.equal(r.sourceUrl,audio.foreign_landing_url);assert.equal(r.credit.includes('recordist'),true);
  assert.equal('url' in r,false);
 }
 const explicit={...audio,title:'Recording',tags:[],category:'sound_effect',url:safeMp3,filetype:'mp3'};
 assert.equal(parseOpenverseResults(result(explicit),audioQuery)[0].previewUrl,safeMp3);
});
test('no playable URL for ambiguous or explicit music metadata, malformed tags or query',()=>{
 const valid={...audio,url:safeMp3,filetype:'mp3'};
 for(const patch of [
  {title:'Sample 01',tags:[]},
  {title:'Recording',tags:[{name:'unknown'}]},
  {tags:[{name:'engine'},{}]},
  {tags:[] ,title:'a'.repeat(1100)+' engine'}
 ]){
  const [r]=parseOpenverseResults(result({...valid,...patch}),audioQuery);assert.equal(r.previewUrl,undefined);assert.equal(r.downloadUrl,undefined);
 }
 for(const patch of [
  {title:'Piano chord'},{title:'Original song'},{description:'recording from music'},
  {tags:[...Array(45).fill({name:'engine'}),{name:'soundtrack'}]},
  {tags:[{name:'drum-loop'}]},{category:'music'}
 ])assert.equal(parseOpenverseResults(result({...valid,...patch}),audioQuery).length,0);
 assert.equal(parseOpenverseResults(result(valid),{...audioQuery,query:'music loop'})[0].previewUrl,undefined);
});
test('audio direct paths must be canonical HTTPS preview CDN matched to sound identity and exact declared format',()=>{
 for(const url of [
  'https://cdn.freesound.org/previews/1/9999_98765-hq.mp3',
  'https://cdn.freesound.org/previews/2/1234_98765-hq.mp3',
  'https://cdn.freesound.org/previews/01/1234_98765-hq.mp3',
  'https://cdn.freesound.org/previews/1/1234_98765-hq.wav',
  'https://cdn.freesound.org/previews/1/1234_98765-hq.mp3?token=x',
  'https://cdn.freesound.org/previews/1/1234_98765-hq.mp3#x',
  'https://cdn.freesound.org/previews/1/1234_98765-hq.mp3?',
  'https://cdn.freesound.org:443/previews/1/1234_98765-hq.mp3',
  'http://cdn.freesound.org/previews/1/1234_98765-hq.mp3',
  'https://user:pw@cdn.freesound.org/previews/1/1234_98765-hq.mp3',
  'https://cdn.freesound.org.evil.test/previews/1/1234_98765-hq.mp3',
  'https://cdn.freesound.org@evil.test/previews/1/1234_98765-hq.mp3',
  'https://127.0.0.1/previews/1/1234_98765-hq.mp3',
  'https://cdn.freesound.org/previews/1/../1/1234_98765-hq.mp3',
  'https://cdn.freesound.org/previews/1/%31234_98765-hq.mp3',
  'https://freesound.org/data/previews/1/1234_98765-hq.mp3',
  'https://cdn.freesound.org/originals/1/1234_98765.mp3',
  'https://cdn.freesound.org/previews/1/1234_98765.mp3'
 ]){
  const [r]=parseOpenverseResults(result({...audio,url,filetype:'mp3'}),audioQuery);
  assert.ok(r.sourceUrl);assert.equal(r.previewUrl,undefined,url);assert.equal(r.downloadUrl,undefined);assert.equal(r.downloadKind,undefined);
 }
 for(const filetype of ['ogg','wav','MP3',undefined]){
  const [r]=parseOpenverseResults(result({...audio,url:safeMp3,filetype}),audioQuery);assert.equal(r.previewUrl,undefined);
 }
});
const flickrImage='https://live.staticflickr.com/123/1234_abcdef0123_o.jpg';
test('Flickr direct media only on verified source and matching photo identifier, safe indexed image download',()=>{
 for(const url of [flickrImage,'https://farm5.staticflickr.com/123/1234_abcdef0123_b.jpg','https://live.staticflickr.com/123/1234_abcdef0123.png']){
  const [r]=parseOpenverseResults(result({...image,url}),imageQuery);
  assert.equal(r.downloadUrl,url);assert.equal(r.downloadKind,'image-original');assert.equal(r.previewUrl,undefined);assert.equal(r.thumbnail,image.thumbnail);
 }
 for(const url of [
  'https://live.staticflickr.com/123/4321_abcdef0123_o.jpg',
  'https://live.staticflickr.com/123/1234_abcdef0123_o.svg',
  'https://live.staticflickr.com/123/1234_abcdef0123_o.jpg?token=sensitive',
  'https://live.staticflickr.com/123/1234_abcdef0123_o.jpg#',
  'https://user@live.staticflickr.com/123/1234_abcdef0123_o.jpg',
  'https://live.staticflickr.com:443/123/1234_abcdef0123_o.jpg',
  'https://live.staticflickr.com.evil.test/123/1234_abcdef0123_o.jpg',
  'https://farm0.staticflickr.com/123/1234_abcdef0123_o.jpg',
  'https://live.staticflickr.com/123/%31234_abcdef0123_o.jpg',
  'https://evil.example/123/1234_abcdef0123_o.jpg'
 ]){
  const [r]=parseOpenverseResults(result({...image,url}),imageQuery);assert.equal(r.downloadUrl,undefined,url);assert.equal(r.thumbnail,image.thumbnail);
 }
 for(const patch of [{source:'other'},{foreign_landing_url:'https://www.flickr.com/photos/example/4321'},{foreign_landing_url:'https://other.org/photos/example/1234'}]){
  const [r]=parseOpenverseResults(result({...image,url:flickrImage,...patch}),imageQuery);assert.equal(r.downloadUrl,undefined);
 }
});
test('Wikimedia source file names match safe non-thumbnail original paths; no SVG, traversal or secrets',()=>{
 const wiki={...image,source:'wikimedia',foreign_landing_url:'https://commons.wikimedia.org/wiki/File:M%C3%B6untain_landscape.JPG'};
 const url='https://upload.wikimedia.org/wikipedia/commons/a/ab/M%C3%B6untain_landscape.JPG';
 const [r]=parseOpenverseResults(result({...wiki,url}),imageQuery);assert.equal(r.downloadUrl,url);assert.equal(r.downloadKind,'image-original');
 for(const bad of [
  'https://upload.wikimedia.org/wikipedia/commons/a/ab/Other.JPG',
  'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/M%C3%B6untain_landscape.JPG/120px-M%C3%B6untain_landscape.JPG',
  'https://upload.wikimedia.org/wikipedia/commons/a/cb/M%C3%B6untain_landscape.JPG',
  'https://upload.wikimedia.org/wikipedia/commons/a/ab/M%C3%B6untain_landscape.JPG?secret=x',
  'https://upload.wikimedia.org.evil.test/wikipedia/commons/a/ab/M%C3%B6untain_landscape.JPG',
  'https://upload.wikimedia.org/wikipedia/commons/a/ab/M%C3%B6untain_landscape.JPG%00',
  'https://upload.wikimedia.org/wikipedia/commons/a/ab/%2e%2e%2fM%C3%B6untain_landscape.JPG'
 ]){
  assert.equal(parseOpenverseResults(result({...wiki,url:bad}),imageQuery)[0].downloadUrl,undefined,bad);
 }
 for(const filename of ['drawing.svg','nested%2fimage.jpg','hidden%252fimage.jpg','bad%0Aname.jpg']){
  const [record]=parseOpenverseResults(result({...wiki,foreign_landing_url:'https://commons.wikimedia.org/wiki/File:'+filename,url:'https://upload.wikimedia.org/wikipedia/commons/a/ab/'+filename}),imageQuery);
  assert.equal(record.downloadUrl,undefined,filename);
 }
});
test('metadata-only HTTP request returns validated direct URLs without fetching any asset bytes',async()=>{
 let requests=0;
 const r=await searchOpenverse(audioQuery,new AbortController().signal,async(url,init)=>{
  requests++;assert.equal(new URL(String(url)).hostname,'api.openverse.org');assert.equal(init?.method,'GET');
  return new Response(JSON.stringify(result({...audio,url:safeMp3,filetype:'mp3'})));
 });
 assert.equal(requests,1);assert.equal(r.results[0].previewUrl,safeMp3);
});
