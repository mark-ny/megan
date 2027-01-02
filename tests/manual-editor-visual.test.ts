import test from 'node:test';
import assert from 'node:assert/strict';
import {
 createProject,appendClip,validateProject,parseProjectJson,splitClip,trimClip,moveClip,updateClip,updateClipVisual,upsertCaption,updateCaptionStyle,
 DEFAULT_CLIP_VISUAL,DEFAULT_CAPTION_STYLE,type AssetMetadata,type ClipVisual
} from '../src/lib/manual-editor/timeline';
const asset:AssetMetadata={id:'a',name:'a.mp4',durationMs:5000,width:320,height:180,mime:'video/mp4',size:20};
const assets=[asset];
const initial=()=>appendClip(createProject(),asset.id,assets);
test('legacy project v1 shape is unchanged; visual fields are opt-in and round-trip',()=>{
 const p=initial(), c=p.clips[0].id;
 assert.equal(p.clips[0].visual,undefined);
 assert.deepEqual(validateProject(p,assets),p);
 const adjusted=updateClipVisual(p,c,{fit:'cover',scale:1.5,x:-.2,y:.25,rotation:47,opacity:.75,contrast:1.1},assets);
 assert.deepEqual(adjusted.clips[0].visual,{...DEFAULT_CLIP_VISUAL,fit:'cover',scale:1.5,x:-.2,y:.25,rotation:47,opacity:.75,contrast:1.1});
 assert.equal(p.clips[0].visual,undefined);
 assert.equal(adjusted.clips[0].volume,1);
 assert.deepEqual(parseProjectJson(JSON.stringify(adjusted),assets),adjusted);
});
test('visual adjustments survive source trims, split, speed change and move immutably',()=>{
 let p=initial();const id=p.clips[0].id;
 p=updateClipVisual(p,id,{fit:'cover',rotation:90,saturation:0},assets);
 const expected=p.clips[0].visual;
 const split=splitClip(p,id,2000,assets);
 assert.deepEqual(split.clips[0].visual,expected);assert.deepEqual(split.clips[1].visual,expected);
 const moved=moveClip(trimClip(split,id,100,1500,assets),id,1,assets);
 const changed=updateClip(moved,id,{volume:.4,speed:2},assets);
 assert.deepEqual(changed.clips[1].visual,expected);
 const reset=updateClipVisual(changed,id,DEFAULT_CLIP_VISUAL,assets);
 assert.deepEqual(reset.clips[1].visual,DEFAULT_CLIP_VISUAL);
 assert.deepEqual(reset.clips[0].visual,expected);
});
test('strict visual field schema rejects missing keys, nonfinite, range, URLs and unknown keys',()=>{
 const p=initial(),id=p.clips[0].id;
 for(const patch of [{fit:'url(https://bad)'},{scale:0},{scale:3.01},{x:Infinity},{y:-1.1},{rotation:181},{opacity:1.1},{brightness:-1},{contrast:NaN},{saturation:2.1},{filter:'url(http://bad)'},{fit:undefined}]){
  assert.throws(()=>updateClipVisual(p,id,patch as Partial<ClipVisual>,assets));
 }
 assert.throws(()=>validateProject({...p,clips:[{...p.clips[0],visual:{fit:'cover'}}]},assets));
 assert.throws(()=>validateProject({...p,clips:[{...p.clips[0],visual:null}]},assets));
 assert.throws(()=>updateClipVisual(p,id,JSON.parse('{"__proto__":{"fit":"cover"}}'),assets));
});
test('caption style has strict bounds and normalized hex, persists during legacy text/timing edits',()=>{
 let p=upsertCaption(initial(),{id:'c',text:'Welcome',startMs:1000,endMs:3000},assets);
 assert.equal(p.captions[0].style,undefined);
 const styled=updateCaptionStyle(p,'c',{fontScale:1.5,position:'center',color:'#ABCDEF',background:'#010203',backgroundOpacity:.3},assets);
 assert.deepEqual(styled.captions[0].style,{...DEFAULT_CAPTION_STYLE,fontScale:1.5,position:'center',color:'#abcdef',background:'#010203',backgroundOpacity:.3});
 p=upsertCaption(styled,{id:'c',text:'Edited',startMs:1200,endMs:3200},assets);
 assert.deepEqual(p.captions[0].style,styled.captions[0].style);
 assert.deepEqual(parseProjectJson(JSON.stringify(p),assets),p);
 for(const patch of [{fontScale:0},{fontScale:2.1},{position:'custom'},{color:'red'},{background:'url(https://bad)'},{backgroundOpacity:NaN},{backgroundOpacity:-.1},{fontFamily:'url(https://bad)'}]){
  assert.throws(()=>updateCaptionStyle(p,'c',patch as any,assets));
 }
 assert.throws(()=>updateCaptionStyle(p,'missing',{},assets));
 assert.throws(()=>validateProject({...p,captions:[{...p.captions[0],style:{color:'#ffffff'}}]},assets));
});
