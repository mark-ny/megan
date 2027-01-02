import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEditDecision,validateEditDecisionInput,validateEditPlan,FREE_TEXT_MODEL,FREE_VISION_MODEL,type AssetObservation,type EditPlan} from '../src/lib/video-edit/plan';
const source:AssetObservation={id:'a'.repeat(32),role:'source',durationMs:12000,width:1080,height:1920,fps:30,hasAudio:true,shotsMs:[0,1000,3500,6400],beatsMs:[500,900,1800]};
const ref:AssetObservation={...source,id:'b'.repeat(32),role:'reference',shotsMs:[0,500,1000,2000]};
const preview:AssetObservation={...source,id:'c'.repeat(32),role:'preview',durationMs:2000,fps:24,width:360,height:640,shotsMs:[0,1000],beatsMs:[500]};
const plan:EditPlan={version:1,sourceId:source.id,aspect:'9:16',segments:[{startMs:1000,endMs:3000,speed:1,grade:'neutral',transition:'cut'}],rationale:'Opening at source 1000 ms; reference cut interval 500–1000 ms. Metadata only.'};
const input={accountId:'private-account',mode:'plan',brief:'Create a careful, fast edit',aspect:'9:16',assets:[source,ref],providerConsent:true};
const reviewInput={...input,mode:'review',previousPlan:plan,preview};
const catalogEntry=(model:string,extra={})=>({id:model,pricing:{prompt:'0',completion:'0'},architecture:{input_modalities:model===FREE_VISION_MODEL?['text','image']:['text'],output_modalities:['text']},supported_parameters:['structured_outputs','response_format','tools'],...extra});
const fakeJpeg='data:image/jpeg;base64,/9j/2Q==';
function mock(model:string,answer:unknown,options:{catalog?:unknown;status?:number;finish?:string;responseModel?:string}={}){
  const calls:{url:string;init?:RequestInit}[]=[];
  const fetcher:typeof fetch=async(url,init)=>{
    calls.push({url:String(url),init});
    if(calls.length===1) return Response.json({data:[options.catalog??catalogEntry(model)]});
    return Response.json({model:options.responseModel??model,choices:[{finish_reason:options.finish??'stop',message:{content:JSON.stringify(answer)}}]},{status:options.status??200});
  };
  return {calls,fetcher};
}
test('validated metadata-only plan excludes account id and media; exact free model and max-price zero',async()=>{
  const m=mock(FREE_TEXT_MODEL,{plan});
  assert.deepEqual(await createEditDecision(input,'fake-key',m),{plan,model:FREE_TEXT_MODEL});
  assert.equal(m.calls.length,2);
  assert.equal(m.calls[0].url,'https://openrouter.ai/api/v1/models');
  assert.equal(m.calls[0].init?.headers,undefined);
  const body=JSON.parse(String(m.calls[1].init?.body));
  assert.equal(body.model,FREE_TEXT_MODEL); assert.equal(body.provider.allow_fallbacks,false);
  assert.equal(body.provider.max_price.prompt,0);
  assert.doesNotMatch(JSON.stringify(body),/private-account|fake-key/);
  assert.equal(body.messages[1].content.includes('Metadata only.'),true);
});
test('consent, role, timestamps, source id, output duration and schema enforced before external requests',async()=>{
  const m=mock(FREE_TEXT_MODEL,{plan});
  for(const invalid of [
    {...input,providerConsent:false},{...input,assets:[source]},{...input,assets:[source,source]},
    {...input,assets:[{...source,shotsMs:[2,1]},ref]},
    {...input,assets:[{...source,fps:0},ref]}, {...input,frames:[{id:ref.id,dataUrl:fakeJpeg}]},
    {...input,visualConsent:true,frames:[{id:'d'.repeat(32),dataUrl:fakeJpeg}]},
    {...input,visualConsent:true,frames:[{id:ref.id,dataUrl:'data:image/jpeg;base64,AAAA'}]}
  ]) await assert.rejects(createEditDecision(invalid,'key',m),{status:400});
  assert.equal(m.calls.length,0);
  for(const bad of [
    {...plan,sourceId:ref.id},{...plan,segments:[{...plan.segments[0],endMs:13000}]},
    {...plan,segments:[{...plan.segments[0],endMs:1100}]},
    {...plan,segments:[{...plan.segments[0],speed:3}]},
    {...plan,segments:Array(4).fill({...plan.segments[0],startMs:0,endMs:12000,speed:0.5})},
    {...plan,segments:[{...plan.segments[0],filter:'shell'}]}
  ]) assert.throws(()=>validateEditPlan(bad,source,'9:16'),{status:400});
});
test('fails closed on price change, absent structured output, wrong capability, HTTP quota and wrong model',async()=>{
  for(const catalog of [catalogEntry(FREE_TEXT_MODEL,{pricing:{prompt:'0',completion:'1'}}),
    catalogEntry(FREE_TEXT_MODEL,{pricing:{prompt:'0',completion:'0',image:'0.001'}}),
    catalogEntry(FREE_TEXT_MODEL,{supported_parameters:['tools']})]){
    const m=mock(FREE_TEXT_MODEL,{plan},{catalog});
    await assert.rejects(createEditDecision(input,'key',m),{status:503});
    assert.equal(m.calls.length,1);
  }
  for(const [opts,status] of [[{status:429},429],[{responseModel:'paid/model'},502],[{finish:'length'},502]] as const){
    const m=mock(FREE_TEXT_MODEL,{plan},opts);
    await assert.rejects(createEditDecision(input,'key',m),{status});
    assert.equal(m.calls.length,2);
  }
});
test('vision uses only consented labeled sample, not other assets or full video',async()=>{
  const m=mock(FREE_VISION_MODEL,{plan});
  const result=await createEditDecision({...input,visualConsent:true,frames:[{id:ref.id,dataUrl:fakeJpeg}]},'key',m);
  assert.equal(result.model,FREE_VISION_MODEL);
  const body=JSON.parse(String(m.calls[1].init?.body));
  assert.equal(body.messages[1].content.length,3);
  assert.equal(body.messages[1].content[2].image_url.url,fakeJpeg);
  assert.equal(body.messages[1].content[1].text.includes(ref.id),true);
});
test('review requires actual preview observation and preserves or changes timeline strictly',async()=>{
  const pass=mock(FREE_TEXT_MODEL,{plan,review:{verdict:'pass',issues:[]}});
  assert.equal((await createEditDecision(reviewInput,'key',pass)).review?.verdict,'pass');
  await assert.rejects(createEditDecision({...reviewInput,preview:undefined},'key',pass),{status:400});
  assert.throws(()=>validateEditDecisionInput({...reviewInput,visualConsent:true,frames:[{id:ref.id,dataUrl:fakeJpeg}]}),{status:400});
  const revised={...plan,segments:[{...plan.segments[0],speed:1.25}]};
  const m=mock(FREE_VISION_MODEL,{plan:revised,review:{verdict:'revise',issues:['Shorten opening.']}});
  const result=await createEditDecision({...reviewInput,visualConsent:true,frames:[{id:preview.id,dataUrl:fakeJpeg}]},'key',m);
  assert.equal(result.review?.verdict,'revise');
  const bad=mock(FREE_TEXT_MODEL,{plan:revised,review:{verdict:'pass',issues:[]}});
  await assert.rejects(createEditDecision(reviewInput,'key',bad),{status:502});
  await assert.rejects(createEditDecision(reviewInput,'key',mock(FREE_TEXT_MODEL,{plan,review:{verdict:'revise',issues:['Shorten opening.']}})),{status:502});
});

test('live compatible free routes rotate on quota, outage or invalid result; no provider fallback',async()=>{
  const models=[FREE_TEXT_MODEL,'prime-intellect/intellect-4:free','particle-ai/particle-1:free'];
  const observed:string[]=[];
  const fetcher:typeof fetch=async(url,init)=>{
    if(String(url).endsWith('/models'))return Response.json({data:[
      ...models.map(m=>catalogEntry(m)),catalogEntry('paid/model',{pricing:{prompt:'1',completion:'1'}}),
      catalogEntry('unknown/new-model:free'),catalogEntry(FREE_VISION_MODEL,{pricing:{prompt:'0.01',completion:'0'}})]});
    const body=JSON.parse(String(init?.body));observed.push(body.model);
    assert.deepEqual(body.provider.max_price,{prompt:0,completion:0,image:0,request:0});
    assert.equal(body.provider.require_parameters,true);assert.equal(body.provider.allow_fallbacks,false);
    assert.doesNotMatch(String(init?.body),/private-account|fake-key/);
    if(observed.length===1)return new Response('rate limited',{status:429});
    if(observed.length===2)return new Response('provider unavailable',{status:503});
    return Response.json({model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({plan})}}]});
  };
  assert.deepEqual(await createEditDecision(input,'fake-key',{fetcher}),{plan,model:models[2]});
  assert.deepEqual(observed,models);
});
test('vision rotates only to an image-capable free structured-output model; never silently drops frames',async()=>{
  const fallback='particle-ai/particle-1:free',observed:string[]=[];
  const visual=catalogEntry(fallback,{architecture:{input_modalities:['text','image'],output_modalities:['text']}});
  const fetcher:typeof fetch=async(url,init)=>{
    if(String(url).endsWith('/models'))return Response.json({data:[catalogEntry(FREE_VISION_MODEL),catalogEntry(FREE_TEXT_MODEL),visual]});
    const body=JSON.parse(String(init?.body));observed.push(body.model);
    assert.equal(body.messages[1].content[2].image_url.url,fakeJpeg);
    if(observed.length===1)return new Response('provider unavailable',{status:503});
    return Response.json({model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({plan})}}]});
  };
  assert.equal((await createEditDecision({...input,visualConsent:true,frames:[{id:ref.id,dataUrl:fakeJpeg}]},'key',{fetcher})).model,fallback);
  assert.deepEqual(observed,[FREE_VISION_MODEL,fallback]);
});
test('rejected key/payment gate and explicit cancel never rotate',async()=>{
  for(const status of [401,403,402,499]){
    let requests=0;
    const cancel=new AbortController();
    const fetcher:typeof fetch=async(url)=>{
      if(String(url).endsWith('/models'))return Response.json({data:[catalogEntry(FREE_TEXT_MODEL),catalogEntry('prime-intellect/intellect-4:free')]});
      requests++;
      if(status===499){cancel.abort();throw new Error('cancelled');}
      return new Response('',{status});
    };
    await assert.rejects(createEditDecision(input,'key',{fetcher,signal:cancel.signal}),{status:status===402?403:status===499?504:401});
    assert.equal(requests,1);
  }
});
test('structured model response failure rotates to exact second verified free model',async()=>{
  const fallback='prime-intellect/intellect-4:free';
  let requests=0;
  const fetcher:typeof fetch=async(url,init)=>{
    if(String(url).endsWith('/models'))return Response.json({data:[catalogEntry(FREE_TEXT_MODEL),catalogEntry(fallback)]});
    const body=JSON.parse(String(init?.body));requests++;
    return Response.json({model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({plan:requests===1?{...plan,sourceId:ref.id}:plan})}}]});
  };
  assert.equal((await createEditDecision(input,'key',{fetcher})).model,fallback);
  assert.equal(requests,2);
});
