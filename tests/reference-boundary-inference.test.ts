import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTransitionBloodKernel} from '../src/lib/manual-editor/transition-blood';
import {planBoundaryTransition,BOUNDARY_TRANSITION_KINDS,type BoundaryTransitionKind} from '../src/lib/manual-editor/creative-transition';
import {inferReferenceBoundaries,REFERENCE_SAMPLE_WIDTH as W,REFERENCE_SAMPLE_HEIGHT as H} from '../src/lib/reference-template/boundary-inference';
const bytes=readFileSync('public/transition-blood-v0.0.30.wasm');
function fixture(kind:BoundaryTransitionKind|'hard'|'pan'|'flash'|'static',n=4){
 // Deliberately use textured non-collinear, strongly distinct original colors.
 const a=new Uint8ClampedArray(W*H*4),b=new Uint8ClampedArray(W*H*4);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;
  a.set([50+(x*19+y*17)%160,20+(x*7+y*11)%60,20+(x*3+y*13)%55,255],i);
  b.set([10+(x*7+y*3)%55,95+(x*13+y*7)%150,120+(x*17+y*11)%135,255],i)}
 const pixels=(p:number)=>{
  const f=new Uint8ClampedArray(a.length),s=Math.round(p*W);
  if(kind==='hard')return p<.5?a:b;if(kind==='static')return a;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;for(let c=0;c<3;c++){
   let v=0;
   switch(kind){
    case 'crossfade':v=a[i+c]*(1-p)+b[i+c]*p;break;
    case 'dip-black':case 'dip-white':v=(p<.5?a[i+c]:b[i+c])*Math.abs(1-2*p)+(kind==='dip-white'?255:0)*(1-Math.abs(1-2*p));break;
    case 'wipe-left':v=x<s?b[i+c]:a[i+c];break;
    case 'wipe-right':v=x>=W-s?b[i+c]:a[i+c];break;
    case 'push-left':v=x<W-s?a[(y*W+x+s)*4+c]:b[(y*W+x-W+s)*4+c];break;
    case 'push-right':v=x>=s?a[(y*W+x-s)*4+c]:b[(y*W+x+W-s)*4+c];break;
    case 'pan':v=a[(y*W+(x+s)%W)*4+c];break;
    case 'flash':v=p===.5?255:a[i+c];break;
   }f[i+c]=v;}f[i+3]=255}
  return f;
 };
 return [0,0,...Array.from({length:n-1},(_,i)=>(i+1)/n),1,1].map((p,i)=>({timeMs:i*125,pixels:p===0?a:p===1&&kind!=='static'&&kind!=='flash'&&kind!=='pan'?b:pixels(p)}))
}
for(const kind of BOUNDARY_TRANSITION_KINDS)test('recognizes original '+kind+' with pinned Blood fit',async()=>{
 const k=await createTransitionBloodKernel(bytes),r=inferReferenceBoundaries(fixture(kind),k);
 assert.deepEqual(r.map(x=>[x.kind,x.startMs,x.endMs]),[[kind,125,625]]);assert.equal(r[0].fit,'strong');assert.ok(r[0].errorPermille<=4);
});
for(const kind of ['hard','flash','pan','static'] as const)test('abstains for '+kind,async()=>{
 const k=await createTransitionBloodKernel(bytes);assert.deepEqual(inferReferenceBoundaries(fixture(kind),k),[]);
});
test('rejects malformed input and ambiguous very short transitions',async()=>{
 const k=await createTransitionBloodKernel(bytes),f=fixture('crossfade',2);assert.deepEqual(inferReferenceBoundaries(f,k),[]);
 assert.throws(()=>inferReferenceBoundaries([{timeMs:0,pixels:new Uint8ClampedArray(1)}],k));
});
import {buildReferenceTemplate,prepareTemplateBoundaries,parseReferenceTemplate,applyReferenceTemplate,validateReferenceTemplate} from '../src/lib/reference-template/model';
import {buildBoundaryTimeline} from '../src/lib/manual-editor/creative-transition';
import {type AssetMetadata} from '../src/lib/manual-editor/timeline';
test('suggestion roundtrip, opt-in, actual adjacent bound recipe, no stale edge or muted audio loss',async()=>{
 const kernel=await createTransitionBloodKernel(bytes);
 const f=fixture('crossfade'),match=inferReferenceBoundaries(f,kernel)[0],frames=Array.from({length:32},(_,i)=>({timeMs:i*125,change:i===16?600:0,returnChange:1000}));
 const t=buildReferenceTemplate(frames,frames.map(f=>f.change),{durationMs:4000,width:320,height:180,sampleCount:32,samplePeriodMs:125},undefined,[
 {motion:'zoom-in',transitionIn:'cut',transitionOut:'fade-black',transitionMs:300,intensity:.6},
 {motion:'pan-left',transitionIn:'fade-white',transitionOut:'cut',transitionMs:300,intensity:.6}],new Map([[16,{...match,startMs:1750,endMs:2250}]]));
 assert.deepEqual(parseReferenceTemplate(JSON.stringify(t)),t);
 const asset:AssetMetadata={id:'local',name:'Local.webm',durationMs:6000,width:320,height:180,mime:'video/webm',size:100};
 const bindings=t.shots.map(s=>({slotId:s.id,assetId:asset.id,inMs:0,speed:1 as const}));
 const base=applyReferenceTemplate(t,[asset],bindings);
 assert.equal(prepareTemplateBoundaries(t,base).recipe.transitions.length,0);
 const edit=validateReferenceTemplate({...t,shots:t.shots.map(s=>s.boundarySuggestion?{...s,boundarySuggestion:{...s.boundarySuggestion,selected:true,effect:'dip-white',durationMs:400}}:s)});
 const b=prepareTemplateBoundaries(edit,base);
 assert.deepEqual(b.recipe.transitions.map(t=>[t.kind,t.durationMs]),[['dip-white',400]]);
 assert.equal(buildBoundaryTimeline(b.project,b.recipe).durationMs,3600);
 assert.equal(b.project.clips[0].templateStyle?.transitionOut,'cut');assert.equal(b.project.clips[1].templateStyle?.transitionIn,'cut');
 assert.equal(b.project.clips[0].templateStyle?.motion,'zoom-in');assert.equal(base.clips[0].templateStyle?.transitionOut,'fade-black');
 assert.ok(b.project.clips.every(c=>c.volume===0));
 assert.throws(()=>validateReferenceTemplate({...edit,shots:edit.shots.map(s=>s.boundarySuggestion?{...s,boundarySuggestion:{...s.boundarySuggestion,url:'https://invalid.test'}}:s)}));
 assert.throws(()=>prepareTemplateBoundaries(edit,{...base,clips:base.clips.map((c,i)=>i?{...c,outMs:200}:c)}));
});
