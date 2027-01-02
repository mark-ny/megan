import test from 'node:test';
import assert from 'node:assert/strict';
import {appendClip,createProject,validateProject,validateTemplateStyle,updateClipTemplateStyle,clearClipTemplateStyle,trimClip,splitClip,updateClip,DEFAULT_TEMPLATE_STYLE,type AssetMetadata,type TemplateStyle} from '../src/lib/manual-editor/timeline';
import {planTemplateFrame} from '../src/lib/manual-editor/template-style-render';

const assets:AssetMetadata[]=[{id:'video',name:'test.mp4',mime:'video/mp4',durationMs:4000,width:320,height:320,size:100}];
const style:TemplateStyle={motion:'zoom-in',transitionIn:'fade-white',transitionOut:'fade-black',transitionMs:1000,intensity:1};
const identity={scale:1,x:0,y:0,rotation:0};
test('v1 shape stays exact with optional additive style',()=>{
 const p=appendClip(createProject(),assets[0].id,assets);
 assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p)),assets),p);
 assert.equal(Object.hasOwn(p.clips[0],'templateStyle'),false);
 const q=updateClipTemplateStyle(p,p.clips[0].id,style,assets);
 assert.deepEqual(q.clips[0].templateStyle,style);assert.equal(Object.hasOwn(p.clips[0],'templateStyle'),false);
 assert.deepEqual(clearClipTemplateStyle(q,q.clips[0].id,assets),p);
});
test('reject arbitrary style fields, malformed values and missing schema keys',()=>{
 for(const bad of [{...style,intensity:Infinity},{...style,intensity:-1},{...style,transitionMs:1001},{...style,transitionMs:.5},{...style,motion:'script'},{...style,transitionOut:'wipe-left'},{...style,command:'anything'},{motion:'none'}]){
  assert.throws(()=>validateTemplateStyle(bad));
 }
 const p=appendClip(createProject(),assets[0].id,assets);
 assert.throws(()=>updateClipTemplateStyle(p,p.clips[0].id,{...style,script:'no'} as TemplateStyle,assets));
});
test('style survives trim and speed; split does not invent internal fades',()=>{
 const p=appendClip(createProject(),assets[0].id,assets),id=p.clips[0].id;
 const q=updateClipTemplateStyle(p,id,style,assets);
 const trim=trimClip(q,id,0,2000,assets);
 const fast=updateClip(trim,id,{speed:2},assets);
 assert.deepEqual(fast.clips[0].templateStyle,style);
 const cut=splitClip(fast,id,500,assets);
 assert.deepEqual(cut.clips[0].templateStyle,{...style,transitionOut:'cut'});
 assert.deepEqual(cut.clips[1].templateStyle,{...style,transitionIn:'cut'});
 assert.equal(fast.clips.length,1);
});
test('motion uses bounded, deterministic output time and zero strength is identity',()=>{
 assert.deepEqual(planTemplateFrame(undefined,300,1000),identity);
 assert.deepEqual(planTemplateFrame(DEFAULT_TEMPLATE_STYLE,300,1000),identity);
 assert.deepEqual(planTemplateFrame({...style,intensity:0},300,1000),identity);
 assert.equal(planTemplateFrame(style,0,1000).scale,1);
 assert.equal(planTemplateFrame(style,500,1000).scale,1.175);
 assert.equal(planTemplateFrame(style,1000,1000).scale,1.35);
 const none={...style,transitionIn:'cut',transitionOut:'cut'} as const;
 assert.equal(planTemplateFrame({...none,motion:'zoom-out'},0,1000).scale,1.35);
 assert.equal(planTemplateFrame({...none,motion:'zoom-out'},1000,1000).scale,1);
 assert.equal(planTemplateFrame({...none,motion:'pan-left'},0,1000).x,.1);
 assert.equal(planTemplateFrame({...none,motion:'pan-right'},0,1000).x,-.1);
 const shake={...none,motion:'shake'} as const;
 assert.deepEqual(planTemplateFrame(shake,190,1000),planTemplateFrame(shake,190,1000));
 assert.notDeepEqual(planTemplateFrame(shake,190,1000),planTemplateFrame(shake,240,1000));
});
test('transition durations clamp to half shot; fades and wipes are half open',()=>{
 const fade={...style,motion:'none'} as const;
 assert.deepEqual(planTemplateFrame(fade,0,1000).veil,{color:'#ffffff',alpha:1});
 assert.deepEqual(planTemplateFrame(fade,250,1000).veil,{color:'#ffffff',alpha:.5});
 assert.equal(planTemplateFrame(fade,500,1000).veil,undefined);
 assert.deepEqual(planTemplateFrame(fade,750,1000).veil,{color:'#000000',alpha:.5});
 assert.deepEqual(planTemplateFrame(fade,1000,1000).veil,{color:'#000000',alpha:1});
 const wipe={...fade,transitionIn:'wipe-left',transitionMs:400} as const;
 assert.deepEqual(planTemplateFrame(wipe,200,1000).wipe,{side:'left',progress:.5});
 assert.equal(planTemplateFrame(wipe,400,1000).wipe,undefined);
 const flash={...fade,transitionIn:'flash-white',transitionMs:400} as const;
 assert.deepEqual(planTemplateFrame(flash,200,1000).veil,{color:'#ffffff',alpha:.125});
});
