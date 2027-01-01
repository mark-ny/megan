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
