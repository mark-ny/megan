import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProject,parseProjectJson,upsertCaption,updateCaptionStyle,setIndependentLayerFlag,editMotionVisualAt,type AssetMetadata,type Project} from '../src/lib/manual-editor/timeline';
import {CAPTION_PRESETS} from '../src/lib/manual-editor/caption-style';
import {drawManualFrame} from '../src/lib/manual-editor/export';
const base:AssetMetadata={id:'v',name:'base.webm',mime:'video/webm',width:320,height:180,durationMs:4000,size:1000};
const assets:AssetMetadata[]=[base,{...base,id:'v2'}, {...base,id:'i',name:'image.png',mime:'image/png',durationMs:60000},{id:'a',name:'fixture.wav',mime:'audio/wav',width:1,height:1,durationMs:2000,size:1000}];
function fixture():Project{
 return validateProject({version:1,name:'Combined proof',aspect:'16:9',clips:[{id:'clip',assetId:'v',inMs:0,outMs:4000,speed:1,volume:0}],captions:[{id:'title',text:'Original title',startMs:100,endMs:3000}],overlays:[{id:'image1',assetId:'i',startMs:0,endMs:4000,hidden:true,locked:true}],videoOverlays:[{id:'video1',assetId:'v2',startMs:0,inMs:0,outMs:4000,hidden:true,locked:true}],audioTracks:[{id:'audio1',assetId:'a',startMs:0,inMs:0,outMs:2000,volume:1,fadeInMs:0,fadeOutMs:0,muted:true,locked:true}]},assets);
}
test('caption styling and independent track flags commute and preserve exact project shape',()=>{
 const p=fixture(),f=(q:Project)=>updateCaptionStyle(q,'title',CAPTION_PRESETS.kinetic.style,assets),g=(q:Project)=>setIndependentLayerFlag(q,'image','image1','hidden',false,assets);
 const styled=f(p);
 assert.deepEqual(styled.overlays,p.overlays);assert.deepEqual(styled.videoOverlays,p.videoOverlays);assert.deepEqual(styled.audioTracks,p.audioTracks);
 assert.deepEqual(g(styled),f(g(p)));
 const retimed=upsertCaption(styled,{id:'title',text:'Revised',startMs:200,endMs:2500},assets);
 assert.deepEqual(retimed.captions[0].style,styled.captions[0].style);assert.deepEqual(parseProjectJson(JSON.stringify(retimed),assets),retimed);
 assert.throws(()=>editMotionVisualAt(retimed,'image','image1',500,{scale:.8},assets),/Unlock this layer/);
});
test('shared complete draw graph renders animated title even without hidden layer caches',()=>{
 const p=updateCaptionStyle(fixture(),'title',{...CAPTION_PRESETS.title.style,background:'#00ff00',backgroundOpacity:1,enter:'fade',animationMs:500,easing:'linear'},assets);
 const fills:string[]=[],texts:{text:string;alpha:number}[]=[];
 const ctx={canvas:{width:640,height:360},globalAlpha:1,fillStyle:'',save(){},restore(){},setTransform(){},fillRect(){fills.push(this.fillStyle)},measureText(s:string){return {width:s.length*10}},strokeText(){},fillText(text:string){texts.push({text,alpha:this.globalAlpha})}};
 drawManualFrame(ctx as unknown as CanvasRenderingContext2D,null,p,350,new Map(),null);
 assert.deepEqual(fills,['#000','#00ff00']);assert.deepEqual(texts,[{text:'Original title',alpha:.5}]);
});
