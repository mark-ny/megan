import test from 'node:test';
import assert from 'node:assert/strict';
import {createImageEdit,editImage,moveImage,rotateImage,scaleImage,imageGeometry,selectionHandles,validateImageEdit} from '../src/lib/image-studio/local-edit';
test('bounded original canvas and independent crop geometry',()=>{
 const p=createImageEdit(4000,2000);assert.deepEqual([p.width,p.height],[2048,1024]);
 const q=editImage(p,{width:1000,height:1000,fit:'cover'});
 assert.deepEqual(imageGeometry(q,4000,2000),{cx:500,cy:500,w:2000,h:1000,angle:0});
 assert.equal(p.fit,'contain');
});
test('direct transforms are immutable, bounded and normalized',()=>{
 const p=createImageEdit(800,600);
 const q=moveImage(p,.2,-.3);assert.equal(q.x,.2);assert.equal(q.y,-.3);assert.equal(p.x,0);
 assert.equal(scaleImage(q,100).scale,5);assert.equal(scaleImage(q,.001).scale,.1);
 assert.equal(rotateImage(q,270).rotation,-90);
 const handles=selectionHandles(editImage(p,{scale:5}),800,600);
 assert.ok(handles.resize.x<=.965&&handles.resize.y<=.945);
});
test('saved draft data rejects unknown/executable values and excessive canvas',()=>{
 const p=createImageEdit(800,600);
 for(const bad of [{...p,width:4096},{...p,fit:'script'},{...p,opacity:Infinity},{...p,brightness:-1},{...p,rotation:181},{...p,background:'url(https://example.com)'},{...p,script:'evil'}])assert.throws(()=>validateImageEdit(bad));
 assert.deepEqual(validateImageEdit(JSON.parse(JSON.stringify(p))),p);
});
