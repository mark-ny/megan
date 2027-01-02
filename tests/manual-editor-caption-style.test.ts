import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {DEFAULT_CAPTION_STYLE,createProject,upsertCaption,validateProject,updateCaptionStyle,parseProjectJson,type AssetMetadata,type Project,type CaptionStyle} from '../src/lib/manual-editor/timeline';
import {CAPTION_PRESETS,captionPose,DEFAULT_CAPTION_EXTRAS,CAPTION_ANIMATIONS,CAPTION_EASINGS} from '../src/lib/manual-editor/caption-style';
import {installMotionBloodEase} from '../src/lib/manual-editor/motion-keyframes';
import {createCreativeBloodKernel,CREATIVE_BLOOD_WASM_PATH} from '../src/lib/manual-editor/creative-blood';
import {drawCaptions} from '../src/lib/manual-editor/caption-render';
const assets:AssetMetadata[]=[{id:'v',name:'synthetic local',durationMs:4000,width:320,height:180,mime:'video/webm',size:9000}];
const initial:Project={...createProject('Title test','16:9'),clips:[{id:'clip',assetId:'v',inMs:0,outMs:4000,speed:1,volume:0}],captions:[{id:'title',text:'Original text',startMs:500,endMs:3500}]};
test('legacy caption style shape remains unchanged and all new fields are optional',()=>{
 assert.deepEqual(validateProject(initial,assets),initial);
 const old=updateCaptionStyle(initial,'title',{fontScale:1.3,color:'#123ABC'},assets);
 assert.deepEqual(old.captions[0].style,{...DEFAULT_CAPTION_STYLE,fontScale:1.3,color:'#123abc'});
 const v=updateCaptionStyle(old,'title',{fontFamily:'mono',offsetX:1},assets);
 assert.deepEqual(v.captions[0].style,{...old.captions[0].style,fontFamily:'mono',offsetX:1});
 assert.deepEqual(parseProjectJson(JSON.stringify(v),assets),v);
});
test('presets are original validated editable caption styles, never collapse or mutate prior work',()=>{
 const before=JSON.stringify(initial);
 for(const preset of Object.values(CAPTION_PRESETS)){
  const p=updateCaptionStyle(initial,'title',preset.style,assets);
  const q=updateCaptionStyle(p,'title',{outlineColor:'#ABCDEF',align:'right',offsetX:-.5},assets);
  assert.equal(q.captions[0].style?.outlineColor,'#abcdef');
  assert.equal(q.captions[0].style?.align,'right');
  assert.deepEqual(q.clips,p.clips);
  assert.equal(p.captions[0].style?.align,preset.style.align);
  const revised=upsertCaption(q,{...initial.captions[0],startMs:800,endMs:1100,text:'Retimed'},assets);
  assert.deepEqual(revised.captions[0].style,q.captions[0].style);
  assert.deepEqual(parseProjectJson(JSON.stringify(revised),assets),revised);
 }
 assert.equal(JSON.stringify(initial),before);
});
test('strict bounded typography, animation and inert input validation rejects injection',()=>{
 for(const patch of [{fontFamily:'url(javascript:bad)'},{fontWeight:500},{align:'justify'},{offsetX:1.01},{offsetY:NaN},{lineSpacing:.9},{lineSpacing:2},{textOpacity:-.1},{outlineWidth:.121},{outlineColor:'red'},{enter:'arbitrary'},{exit:'url(bad)'},{animationMs:1501},{animationMs:.5},{easing:'unknown'},{extra:'bad'},{enter:undefined}]){
  assert.throws(()=>updateCaptionStyle(initial,'title',patch as Partial<CaptionStyle>,assets));
 }
 assert.throws(()=>updateCaptionStyle(initial,'title',JSON.parse('{"__proto__":{"enter":"fade"}}'),assets));
 assert.throws(()=>upsertCaption(initial,{id:'b',text:'overlap',startMs:2000,endMs:3000},assets));
});
test('fade, directional slide, pop have clear endpoints, and clamp on shortened cues',()=>{
 const linear={enter:'fade',exit:'fade',animationMs:1000,easing:'linear'} as const;
 assert.equal(captionPose(linear,0,300).alpha,0);
 assert.equal(captionPose(linear,75,300).alpha,.5);
 assert.equal(captionPose(linear,150,300).alpha,1);
 assert.equal(captionPose(linear,225,300).alpha,.5);
 assert.equal(captionPose(linear,300,300).alpha,0);
 const left={...linear,enter:'slide-left',exit:'slide-left'} as const;
 assert.equal(captionPose(left,0,1000).x,.08);
 assert.equal(captionPose(left,750,1000).x,-.04);
 const up={...linear,enter:'slide-up',exit:'slide-up'} as const;
 assert.equal(captionPose(up,250,1000).y,.04);assert.equal(captionPose(up,750,1000).y,-.04);
 const pop={...linear,enter:'pop',exit:'pop'} as const;
 assert.equal(captionPose(pop,0,1000).scale,.76);assert.equal(captionPose(pop,250,1000).scale,.88);
 assert.deepEqual(captionPose(undefined,50,100),{alpha:1,scale:1,x:0,y:0});
 assert.deepEqual(captionPose({...DEFAULT_CAPTION_EXTRAS,enter:'fade',animationMs:0},0,100),{alpha:1,scale:1,x:0,y:0});
});
test('real Blood WASM exact caption animation parity with deterministic TS fallback',async()=>{
 const inputs=CAPTION_EASINGS.flatMap(easing=>CAPTION_ANIMATIONS.flatMap(enter=>[0,1,23,123.45,250,400,500,700,999].map(elapsed=>({style:{enter,exit:enter,easing,animationMs:700},elapsed}))));
 const fallback=inputs.map(v=>captionPose(v.style,v.elapsed,1000));
 const kernel=await createCreativeBloodKernel(new Uint8Array(readFileSync(new URL('../public'+CREATIVE_BLOOD_WASM_PATH,import.meta.url))));
 let calls=0;installMotionBloodEase((t,e)=>{calls++;return kernel.ease(t,e)});calls=0;
 assert.deepEqual(inputs.map(v=>captionPose(v.style,v.elapsed,1000)),fallback);
 assert.ok(calls>100);
});
function canvasFixture(){
 const calls:{kind:string;args:unknown[];alpha?:number}[]=[];
 const ctx={canvas:{width:640,height:360},globalAlpha:1,save(){},restore(){},measureText(s:string){return {width:s.length*11}},fillRect(...args:unknown[]){calls.push({kind:'fillRect',args,alpha:this.globalAlpha})},fillText(...args:unknown[]){calls.push({kind:'fillText',args,alpha:this.globalAlpha})},strokeText(...args:unknown[]){calls.push({kind:'strokeText',args,alpha:this.globalAlpha})},translate(...args:unknown[]){calls.push({kind:'translate',args})},scale(...args:unknown[]){calls.push({kind:'scale',args})}};
 return {ctx:ctx as unknown as CanvasRenderingContext2D,calls};
}
test('shared actual Canvas caption graph draws bounded layout, text outline and animated transforms',()=>{
 const {ctx,calls}=canvasFixture();
 drawCaptions(ctx,initial,1500);const legacy=calls.slice();
 assert.equal(legacy.find(c=>c.kind==='fillText')?.args[1],320);
 calls.length=0;const p=updateCaptionStyle(initial,'title',{fontFamily:'mono',fontWeight:900,align:'left',offsetX:-1,offsetY:-1,textOpacity:.7,outlineWidth:.06,enter:'pop',exit:'fade',animationMs:500,easing:'linear'},assets);
 drawCaptions(ctx,p,500);assert.equal(calls.length,0);
 drawCaptions(ctx,p,750);assert.ok(calls.some(c=>c.kind==='scale'));
 const outline=calls.find(c=>c.kind==='strokeText'),text=calls.find(c=>c.kind==='fillText'),background=calls.find(c=>c.kind==='fillRect');
 assert.ok(outline&&text&&background);assert.equal(text.alpha,.35);assert.deepEqual(outline.args,text.args);
 assert.equal(background.args[0],27);assert.equal(background.args[1],27);
 assert.ok(Number(text.args[1])<320);
 calls.length=0;drawCaptions(ctx,p,1500);assert.equal(calls.find(c=>c.kind==='fillText')?.alpha,.7);assert.ok(!calls.some(c=>c.kind==='scale'));
});
