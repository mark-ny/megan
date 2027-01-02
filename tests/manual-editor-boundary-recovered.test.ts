import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {createTransitionBloodKernel,TRANSITION_BLOOD_PATH,TRANSITION_BLOOD_SHA256,loadTransitionBloodKernel} from '../src/lib/manual-editor/transition-blood';
import {BOUNDARY_TRANSITION_KINDS,BOUNDARY_EASINGS,planBoundaryTransition,compositeBoundaryTransition,buildBoundaryTimeline,parseBoundaryTransitionRecipe,serializeBoundaryTransitionRecipe,locateBoundaryFrame,type BoundaryTransitionKind,type BoundaryFrameSurface,type BoundaryTransitionRecipe} from '../src/lib/manual-editor/creative-transition';
import {createBoundaryEditDocument,createBoundaryState,putBoundaryTransition,selectBoundaryCut,removeBoundaryTransition,undoBoundaryTransition,redoBoundaryTransition,verifyBoundarySourceDigests,serializeBoundaryEditDocument,parseBoundaryEditDocument} from '../src/lib/manual-editor/boundary-edit-document';
import {planBoundaryOfflineFrames,boundaryFrameAt,renderBoundaryOfflineFrame,type BoundarySourceFrameRequest,type BoundaryFrameProvider} from '../src/lib/manual-editor/boundary-offline-adapter';
import {createNativeBoundaryFrameProvider} from '../src/lib/manual-editor/boundary-native-provider';
import {parseProjectJson,type Project,type AssetMetadata,type Clip} from '../src/lib/manual-editor/timeline';
const bytes=new Uint8Array(readFileSync(new URL('../public'+TRANSITION_BLOOD_PATH,import.meta.url)));
const meta=(id:string):AssetMetadata=>({id,name:id+'.webm',mime:'video/webm',durationMs:4000,width:320,height:180,size:4});
const assets=['a','b','c'].map(meta),clip=(id:string,speed:Clip['speed']=1):Clip=>({id,assetId:id,inMs:200,outMs:2200,speed,volume:0});
const base:Project={version:1,name:'Original',aspect:'16:9',clips:[clip('a'),clip('b',.5),{...clip('c',1.5),outMs:2201}],captions:[]};
const local=new Map(assets.map((a,i)=>[a.id,{meta:a,blob:new Blob([new Uint8Array([i,1,2,3])],{type:a.mime}),url:'blob:fixture-'+a.id}]));
const digests=new Map(assets.map((a,i)=>[a.id,createHash('sha256').update(Uint8Array.of(i,1,2,3)).digest('hex')]));
const row1={outgoingId:'a',incomingId:'b',kind:'crossfade',durationMs:500,easing:'linear'} as const;
const row2={outgoingId:'b',incomingId:'c',kind:'push-left',durationMs:600,easing:'ease-in-out'} as const;
const recipe:BoundaryTransitionRecipe={version:1,transitions:[row1,row2]};
function draft(){
 let s=createBoundaryState(createBoundaryEditDocument(base,assets,digests),assets,digests);s=putBoundaryTransition(s,row1,assets,digests);s=selectBoundaryCut(s,'b');return putBoundaryTransition(s,row2,assets,digests);
}
test('fresh actual Blood module, exact fallback parity over 8,736 plans and malformed input fail closed',async()=>{
 const module=await WebAssembly.compile(bytes);assert.deepEqual(WebAssembly.Module.imports(module),[]);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),TRANSITION_BLOOD_SHA256);
 const e=(await WebAssembly.instantiate(module,{})).exports as {transition_value:(p:number,k:number,c:number,f:number)=>number;memory:WebAssembly.Memory};
 assert.equal(e.memory.buffer.byteLength,1114112);
 for(const args of [[1000001,0,0,0],[-1,0,0,0],[500000,7,0,0],[500000,0,4,0],[500000,0,0,8]])assert.equal(e.transition_value(args[0],args[1],args[2],args[3]),2000001);
 const kernel=await createTransitionBloodKernel(bytes);
 for(const kind of BOUNDARY_TRANSITION_KINDS)for(const ease of BOUNDARY_EASINGS)for(let i=0;i<=311;i++){
  const blood=planBoundaryTransition(kind,ease,i/311,kernel),fallback=planBoundaryTransition(kind,ease,i/311);assert.equal(blood.engine,'blood');assert.deepEqual({...blood,engine:'local-math'},fallback);
 }
 assert.equal(planBoundaryTransition('dip-white','linear',.5,kernel).veilAlpha,1000000);
 assert.throws(()=>planBoundaryTransition('crossfade','linear',NaN,kernel));assert.throws(()=>planBoundaryTransition('crossfade','linear',.5,{value:()=>NaN}));
 const changed=bytes.slice();changed[0]^=1;await assert.rejects(createTransitionBloodKernel(changed),/invalid/);
 const original=globalThis.fetch;try{globalThis.fetch=(async(url,options)=>{assert.equal(url,TRANSITION_BLOOD_PATH);assert.equal(options?.credentials,'omit');return new Response(bytes)}) as typeof fetch;assert.equal((await loadTransitionBloodKernel()).value(500000,0,0,2),500000);globalThis.fetch=(async()=>new Response(new Uint8Array(bytes.length+1))) as typeof fetch;await assert.rejects(loadTransitionBloodKernel(),/invalid/)}finally{globalThis.fetch=original}
});
test('strict source-bound draft JSON, immutable selected-cut editing and undo/redo',async()=>{
 assert.deepEqual(await verifyBoundarySourceDigests(base,local),digests);
 const initial=JSON.stringify(base),s=draft(),text=serializeBoundaryEditDocument(s.document,assets,digests);
 assert.deepEqual(parseBoundaryEditDocument(text,assets,digests),s.document);assert.equal(JSON.stringify(base),initial);
 assert.throws(()=>parseProjectJson(text,assets));assert.throws(()=>parseProjectJson(JSON.stringify({...base,recipe}),assets));
 assert.throws(()=>parseBoundaryEditDocument(text,assets,new Map(digests).set('a','0'.repeat(64))),/changed/);
 assert.deepEqual(parseBoundaryTransitionRecipe(serializeBoundaryTransitionRecipe(recipe,base),base),recipe);
 for(const transitions of [[{...row1,durationMs:99}],[{...row1,incomingId:'c'}],[row1,row1],[row2,row1],[{...row1,unknown:'x'}]])assert.throws(()=>parseBoundaryTransitionRecipe(JSON.stringify({version:1,transitions}),base));
 const removed=removeBoundaryTransition(s,assets,digests);assert.deepEqual(removed.document.recipe.transitions,[row1]);
 const undone=undoBoundaryTransition(removed,assets,digests);assert.deepEqual(undone.document.recipe.transitions,[row1,row2]);assert.deepEqual(redoBoundaryTransition(undone,assets,digests).document.recipe.transitions,[row1]);
 assert.throws(()=>buildBoundaryTimeline({...base,clips:[{...base.clips[0],volume:.1},...base.clips.slice(1)]},recipe),/muted/);
 assert.throws(()=>buildBoundaryTimeline({...base,captions:[{id:'x',text:'x',startMs:0,endMs:100}]},recipe),/layer-free/);
 assert.throws(()=>buildBoundaryTimeline({...base,videoOverlays:[{id:'v',assetId:'a',startMs:0,inMs:0,outMs:100}]},recipe),/layer-free/);
});
test('authored 24fps overlap clock preserves source trims, speed and shortened final duration',()=>{
 const plan=planBoundaryOfflineFrames(draft().document,assets,digests),total=Math.round((2000+4000+2001/1.5-1100)*1000);
 assert.equal(plan.durationUs,total);assert.equal(plan.frames.at(-1)!.timestampUs+plan.frames.at(-1)!.durationUs,total);
 for(const [i,f] of plan.frames.entries()){
  assert.equal(f.timestampUs,Math.round(i*1e6/24));if(i)assert.equal(plan.frames[i-1].timestampUs+plan.frames[i-1].durationUs,f.timestampUs);
  assert.equal(f.sourceMs,f.primary.clip.inMs+f.primary.localMs*f.primary.clip.speed);
  if(f.secondary)assert.equal(f.secondary.sourceMs,f.secondary.clip.inMs+f.secondary.localMs*f.secondary.clip.speed);
  assert.equal(boundaryFrameAt(plan,f.timestampUs),f);
 }
 const mix=boundaryFrameAt(plan,1750000);assert.equal(mix.primary.sourceMs,1950);assert.equal(mix.secondary?.sourceMs,325);assert.equal(mix.progress,.5);
 const after=boundaryFrameAt(plan,2000000);assert.equal(after.primary.sourceMs,450);assert.equal(after.secondary,undefined);
 assert.equal(locateBoundaryFrame(buildBoundaryTimeline(base,recipe),1750).secondary?.clip.id,'b');
});
test('adapter rejects stale/aliased/cancelled second surface before touching target',async()=>{
 const plan=planBoundaryOfflineFrames(draft().document,assets,digests),frame=boundaryFrameAt(plan,1750000),a={width:320,height:180},b={width:320,height:180},target={width:320,height:180},events:string[]=[];
 const ctx={canvas:target,save(){events.push('save')},restore(){},setTransform(){},fillRect(){events.push('fill')},drawImage(){events.push('draw')},beginPath(){},rect(){},clip(){}} as unknown as CanvasRenderingContext2D;
 const done=(r:BoundarySourceFrameRequest,slot:'primary'|'secondary')=>({surface:(slot==='primary'?a:b) as BoundaryFrameSurface,assetId:r.assetId,clipId:r.clip.id,sha256:r.source.sha256,seekTimeMs:r.sourceMs,complete:true as const});
 const native=await createTransitionBloodKernel(bytes);
 assert.equal(await renderBoundaryOfflineFrame(ctx,frame,{async decode(r,slot){return done(r,slot)}},new AbortController().signal,native),'blood');assert.ok(events.length);events.length=0;
 const bad:BoundaryFrameProvider={async decode(r,slot){const d=done(r,slot);return slot==='secondary'?{...d,sha256:'0'.repeat(64)}:d}};
 await assert.rejects(renderBoundaryOfflineFrame(ctx,frame,bad,new AbortController().signal,native),/incomplete/);assert.deepEqual(events,[]);
 const ac=new AbortController();await assert.rejects(renderBoundaryOfflineFrame(ctx,frame,{async decode(r,slot){if(slot==='secondary')ac.abort();return done(r,slot)}},ac.signal,native),{name:'AbortError'});assert.deepEqual(events,[]);
 await assert.rejects(renderBoundaryOfflineFrame(ctx,frame,{async decode(r,slot){return {...done(r,slot),surface:a as BoundaryFrameSurface}}},new AbortController().signal,native),/distinct/);
 await assert.rejects(createNativeBoundaryFrameProvider(draft().document,local),/cannot verify two native/);
});
test('actual optional native Canvas RGB, endpoints and odd-width push seam',async(t)=>{
 let createCanvas:any;try{createCanvas=createRequire(import.meta.url)('@napi-rs/canvas').createCanvas}catch{t.skip('Optional native Canvas unavailable');return}
 const w=641,h=359,a=createCanvas(w,h),b=createCanvas(w,h),out=createCanvas(w,h),cx=out.getContext('2d'),ac=a.getContext('2d'),bc=b.getContext('2d'),kernel=await createTransitionBloodKernel(bytes);
 ac.fillStyle='#f00';ac.fillRect(0,0,w,h);bc.fillStyle='#00f';bc.fillRect(0,0,w,h);
 const draw=(k:BoundaryTransitionKind,p:number)=>compositeBoundaryTransition(cx,a,b,planBoundaryTransition(k,'linear',p,kernel)),px=(x:number)=>Array.from(cx.getImageData(x,180,1,1).data) as number[];
 for(const kind of BOUNDARY_TRANSITION_KINDS){draw(kind,0);assert.deepEqual(px(320),[255,0,0,255]);draw(kind,1);assert.deepEqual(px(320),[0,0,255,255])}
 draw('crossfade',.5);assert.ok(Math.abs(px(320)[0]-127)<=1&&Math.abs(px(320)[2]-128)<=1);
 draw('dip-white',.5);assert.deepEqual(px(320),[255,255,255,255]);
 draw('wipe-right',.5);assert.deepEqual(px(319),[255,0,0,255]);assert.deepEqual(px(320),[0,0,255,255]);
 for(const k of ['push-left','push-right'] as const){draw(k,.5);const row=cx.getImageData(0,180,w,1).data as Uint8ClampedArray;for(let i=0;i<w;i++){const p=row.slice(i*4,i*4+4);assert.equal(p[1],0);assert.equal(p[0]+p[2],255);assert.equal(p[3],255)}}
});
test('unmounted draft controls disable preview/export when renderer is absent',async()=>{
 const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server'),{default:Controls}=await import('../src/app/video/BoundaryTransitionDraftControls');
 const html=renderToStaticMarkup(createElement(Controls,{state:draft(),assets,hashes:digests,disabled:false,onState(){},onError(){},onSave(){}}));
 assert.match(html,/Draft only/);assert.match(html,/<button type="button" disabled=""[^>]*>Preview transitions/);assert.match(html,/<button type="button" disabled=""[^>]*>Export transition draft/);
});
