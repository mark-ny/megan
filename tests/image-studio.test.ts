import test from 'node:test';
import assert from 'node:assert/strict';
import {parseImageModels,validateImageSpec,chooseImageEndpoint,quoteImage,generateImage,decodeImageResponse} from '../src/lib/image-studio/provider';
import {generateCloudflareImage} from '../src/lib/image-studio/cloudflare';
import {authorizeImage} from '../src/lib/image-studio/http';
const id='example/image';
const modal=[{type:'text'}], out=[{type:'image'}];
const params={aspect_ratio:{type:'enum',values:['1:1','16:9']},n:{type:'range',min:1,max:1},resolution:{type:'enum',values:['1K']}};
const model={id,name:'Example image',input_modalities:modal,output_modalities:out,supported_parameters:params};
const endpoint={...model,provider_tag:'provider',provider_name:'Provider',pricing:[{billable:'output_image',unit:'image',cost_usd:0.04}]};
const spec=validateImageSpec({modelId:id,prompt:'A blue dot',ratio:'1:1',freeOnly:false});
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ8sAAAAASUVORK5CYII=';
const json=(value:unknown,status=200)=>Response.json(value,{status});
function transport(price=0.04,fail=false){
 const calls:{url:string;method:string;body?:any}[]=[];
 const fetcher=async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=String(input),method=init?.method||'GET';
  calls.push({url,method,body:init?.body?JSON.parse(String(init.body)):undefined});
  if(url.endsWith('/endpoints'))return json({id,endpoints:[{...endpoint,pricing:[{billable:'output_image',unit:'image',cost_usd:price}]}]});
  if(url.endsWith('/models'))return json({data:[model]});
  if(url==='https://openrouter.ai/api/v1/images'&&method==='POST')return fail?json({},429):json({data:[{b64_json:png,media_type:'image/png'}],usage:{cost:price}});
  throw new Error('Unexpected request');
 };
 return {calls,fetcher:fetcher as typeof fetch};
}
test('catalog distinguishes image output from vision input and does not treat text model as free image model',()=>{
 assert.deepEqual(parseImageModels({data:[model,{...model,id:'example/vision:free',input_modalities:out,output_modalities:modal},{...model,id:id+':free'}]}).map(m=>m.id),[id+':free',id]);
 assert.throws(()=>validateImageSpec({...spec,freeOnly:true}));
 assert.throws(()=>validateImageSpec({...spec,modelId:'../private'}));
});
test('only explicit fixed image rates are accepted, including free label consistency and unique provider',()=>{
 assert.equal(chooseImageEndpoint({id,endpoints:[endpoint]},spec)?.estimatedUsd,0.04);
 assert.equal(chooseImageEndpoint({id,endpoints:[endpoint,endpoint]},spec),null);
 for(const p of [
  [{billable:'output_image',unit:'megapixel',cost_usd:0.01}],
  [{billable:'output_image',unit:'image',cost_usd:0.01},{billable:'input_text',unit:'token',cost_usd:0.01}],
  [{billable:'output_image',unit:'image',cost_usd:'0'}],
  [{billable:'output_image',unit:'image',cost_usd:0}],
  []])assert.equal(chooseImageEndpoint({id,endpoints:[{...endpoint,pricing:p}]},spec),null);
 const free={...spec,modelId:id+':free',freeOnly:true};
 assert.equal(chooseImageEndpoint({id:free.modelId,endpoints:[endpoint]},free),null);
 assert.equal(chooseImageEndpoint({id:free.modelId,endpoints:[{...endpoint,pricing:[{billable:'output_image',unit:'image',cost_usd:0}]}]},free)?.estimatedUsd,0);
});
test('fresh exact quote requires explicit paid consent and immutable prompt/price',async()=>{
 const {fetcher,calls}=transport();
 const q=await quoteImage(spec,fetcher);
 const approval={quoteId:q.quoteId,estimatedUsd:q.estimatedUsd,confirmed:true,paidConfirmed:false};
 await assert.rejects(generateImage(spec,'synthetic',approval,fetcher),/consent/);
 await assert.rejects(generateImage({...spec,prompt:'different'},'synthetic',{...approval,paidConfirmed:true},fetcher),/consent/);
 assert.equal(calls.filter(c=>c.method==='POST').length,0);
 const changed=transport(0.05);
 await assert.rejects(generateImage(spec,'synthetic',{...approval,paidConfirmed:true},changed.fetcher),/consent/);
 assert.equal(changed.calls.filter(c=>c.method==='POST').length,0);
 const result=await generateImage(spec,'synthetic',{...approval,paidConfirmed:true},fetcher);
 assert.equal(result.mime,'image/png');
 const posts=calls.filter(c=>c.method==='POST');assert.equal(posts.length,1);
 assert.deepEqual(posts[0].body.provider,{only:['provider'],allow_fallbacks:false});assert.equal(posts[0].body.n,1);
 assert.equal(posts[0].body.response_format,'b64_json');
});
test('upstream refusal never retries',async()=>{
 const {fetcher,calls}=transport(0.04,true);
 const q=await quoteImage(spec,fetcher);
 await assert.rejects(generateImage(spec,'synthetic',{quoteId:q.quoteId,estimatedUsd:q.estimatedUsd,confirmed:true,paidConfirmed:true},fetcher),/quota/);
 assert.equal(calls.filter(c=>c.method==='POST').length,1);
});
test('decode only inline raster under size limit; reject URL, SVG and MIME mismatch',()=>{
 assert.equal(decodeImageResponse({data:[{b64_json:png}]}).mime,'image/png');
 for(const bad of [{url:'https://internal.invalid/'},{b64_json:Buffer.from('<svg/>').toString('base64')},{b64_json:png,media_type:'image/svg+xml'},{b64_json:'A'.repeat(5_400_000)}])assert.throws(()=>decodeImageResponse({data:[bad]}));
});
test('Cloudflare requires both explicit plan and quota confirmations before dispatch and never accepts external URL',async()=>{
 let calls=0;
 const fetcher=(async(input:RequestInfo|URL,init?:RequestInit)=>{
  calls++;assert.equal(String(input),'https://api.cloudflare.com/client/v4/accounts/'+'a'.repeat(32)+'/ai/run/@cf/black-forest-labs/flux-1-schnell');assert.equal(init?.redirect,'error');
  assert.deepEqual(JSON.parse(String(init?.body)),{prompt:'A blue dot',steps:4});
  return json({success:true,result:{image:png}});
 }) as typeof fetch;
 const body={accountId:'a'.repeat(32),apiToken:'synthetic_token_'+ 'X'.repeat(20),prompt:'A blue dot',confirmFreePlan:true,confirmRemainingAllowance:true};
 await assert.rejects(generateCloudflareImage({...body,confirmRemainingAllowance:false},fetcher));
 await assert.rejects(generateCloudflareImage({...body,confirmFreePlan:false},fetcher));
 await assert.rejects(generateCloudflareImage({...body,accountId:'https://internal.invalid'},fetcher));
 assert.equal(calls,0);
 assert.equal((await generateCloudflareImage(body,fetcher)).mime,'image/png');assert.equal(calls,1);
 let quotaCalls=0;await assert.rejects(generateCloudflareImage(body,(async()=>{quotaCalls++;return json({},429)}) as typeof fetch),/quota/);assert.equal(quotaCalls,1);
});
test('cross-origin POST rejected before key handling',async()=>{
 await assert.rejects(authorizeImage(new Request('https://example.com/api/image',{method:'POST',headers:{origin:'https://other.example.com'}}),true),/Cross-origin|Private workspace/);
});
