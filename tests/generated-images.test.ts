import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {inspectRaster} from '../src/lib/image-studio/image-file';
import {createImageLibraryHandlers,sealImage,openImageBytes,openImageMetadata,type SavedImageStore} from '../src/lib/image-studio/saved-images';
import {SAVED_IMAGE_MAX_COUNT,SAVED_IMAGE_MAX_TOTAL_BYTES,type SavedImage} from '../src/lib/image-studio/saved-image-types';
import {ChatError} from '../src/lib/intelligence/protocol';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAUAAAADCAIAAADUVFKvAAAAFElEQVR4nGPk33eHAQkwMaACdD4ATFEBr8JHtdwAAAAASUVORK5CYII=','base64');
const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAUDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwC7RRRX1B+Xn//Z','base64');
const webp=Buffer.from('UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoFAAMAAUAmJaACdLoB+AADsAD+21H/8zRhKSPID/774e98Pe+H+xYA','base64');
const secret=randomBytes(32).toString('base64');
const digest=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const origin='https://megan.example';
const id='img-proof-one';
const req=(method:string,account='alice',imageId:string|null=id,bytes:Buffer=png,mime='image/png',requestOrigin=origin,extra:Record<string,string>={})=>new Request(origin+'/api/account/images?accountId='+encodeURIComponent(account)+(imageId?'&id='+imageId:''),{method,headers:{Origin:requestOrigin,...(method==='POST'?{'content-type':mime,'X-Megan-Image-Model':encodeURIComponent('Fixture / model'),'X-Megan-Image-Description':encodeURIComponent('Provider output · no prompt')}:{}),...extra},...(method==='POST'?{body:new Uint8Array(bytes)}:{})});

function fixture(){
 let account:string|null='alice',writes=0;
 const encrypted=new Map<string,{meta:string;data:string;bytes:number}>();
 const byAccount=(owner:string)=>[...encrypted.entries()].filter(([k])=>k.startsWith(owner+':'));
 const readMeta=(owner:string,k:string,v:{meta:string})=>openImageMetadata(owner,k.slice(owner.length+1),v.meta,secret);
 const store:SavedImageStore={
  async list(owner){return byAccount(owner).map(([k,v])=>readMeta(owner,k,v))},
  async save(owner,record,bytes){
   writes++;
   const k=owner+':'+record.id,old=encrypted.get(k);
   if(old){const prior=readMeta(owner,k,old);if(prior.digest!==record.digest||prior.model!==record.model||prior.description!==record.description||prior.mime!==record.mime)throw new ChatError(409,'Different immutable image');return prior;}
   const rows=byAccount(owner);
   if(rows.length>=SAVED_IMAGE_MAX_COUNT||rows.reduce((sum,[,v])=>sum+v.bytes,0)+bytes.length>SAVED_IMAGE_MAX_TOTAL_BYTES)throw new ChatError(507,'Image library full');
   encrypted.set(k,{...sealImage(owner,record,bytes,secret),bytes:bytes.length});return record;
  },
  async read(owner,imageId){const k=owner+':'+imageId,v=encrypted.get(k);if(!v)return null;const record=readMeta(owner,k,v);return {record,bytes:openImageBytes(owner,record,v.data,secret)};},
  async remove(owner,imageId){return encrypted.delete(owner+':'+imageId)}
 };
 return {handlers:createImageLibraryHandlers({store,currentAccount:async()=>account?{id:account}:null}),encrypted,store,writes:()=>writes,setAccount:(v:string|null)=>{account=v}};
}
test('actual PNG/JPEG/WebP dimension inspection, mismatch, malformed and excessive size rejected',()=>{
 for(const [bytes,mime] of [[png,'image/png'],[jpeg,'image/jpeg'],[webp,'image/webp']] as const)assert.deepEqual(inspectRaster(bytes,mime),{mime,width:5,height:3});
 for(const bad of [Buffer.from('not raster'),png.subarray(0,png.length-12),jpeg.subarray(0,jpeg.length-2),webp.subarray(0,webp.length-2)])assert.throws(()=>inspectRaster(bad,'image/png'));
 assert.throws(()=>inspectRaster(png,'image/jpeg'));
 const big=Buffer.from(png);big.writeUInt32BE(4097,16);assert.throws(()=>inspectRaster(big,'image/png'),/4096/);
 const huge=Buffer.alloc(4_000_001);assert.throws(()=>inspectRaster(huge,'image/png'),/4 MB/);
});
test('encrypted metadata and bytes bind both owner and image ID, reject tampering',()=>{
 const record:SavedImage={id,model:'fixture',description:'safe note',mime:'image/png',width:5,height:3,bytes:png.length,digest:digest(png),createdAt:'2026-12-31T00:00:00Z'};
 const sealed=sealImage('alice',record,png,secret);
 assert.ok(!sealed.meta.includes(record.model));assert.ok(!sealed.data.includes(png.toString('base64')));
 assert.deepEqual(openImageMetadata('alice',id,sealed.meta,secret),record);
 assert.deepEqual(Buffer.from(openImageBytes('alice',record,sealed.data,secret)),png);
 assert.throws(()=>openImageMetadata('bob',id,sealed.meta,secret));
 assert.throws(()=>openImageMetadata('alice','img-other',sealed.meta,secret));
 assert.throws(()=>openImageBytes('bob',record,sealed.data,secret));
 assert.throws(()=>openImageBytes('alice',{...record,id:'img-other'},sealed.data,secret));
 assert.throws(()=>openImageBytes('alice',{...record,digest:'0'.repeat(64)},sealed.data,secret));
 assert.throws(()=>openImageBytes('alice',record,sealed.data.slice(0,-4)+'abcd',secret));
});
test('owner-bound save/list/restore/delete, immutable retry, private cache and no huge base64 in list',async()=>{
 const f=fixture(),h=f.handlers;
 const save=await h.save(req('POST'));assert.equal(save.status,201);
 const first=(await save.json()).image;assert.equal(first.digest,digest(png));assert.equal(first.width,5);
 assert.equal(f.encrypted.size,1);
 const again=await h.save(req('POST'));assert.equal(again.status,201);assert.equal((await again.json()).image.createdAt,first.createdAt);
 const conflict=await h.save(req('POST','alice',id,webp,'image/webp'));assert.equal(conflict.status,409);
 const list=await h.get(req('GET','alice',null));assert.equal(list.status,200);const listing=await list.json();assert.equal(listing.images.length,1);
 assert.ok(!JSON.stringify(listing).includes(png.toString('base64')));assert.equal(listing.limits.totalBytes,SAVED_IMAGE_MAX_TOTAL_BYTES);
 assert.match(list.headers.get('cache-control')!,/private, no-store/);
 const opened=await h.get(req('GET'));assert.equal(opened.status,200);assert.equal(opened.headers.get('content-type'),'image/png');
 assert.equal(opened.headers.get('x-content-type-options'),'nosniff');assert.match(opened.headers.get('cache-control')!,/private, no-store/);
 assert.deepEqual(Buffer.from(await opened.arrayBuffer()),png);
 f.setAccount('bob');
 assert.equal((await h.get(req('GET'))).status,409);assert.equal((await h.get(req('GET','bob'))).status,404);
 assert.equal((await h.remove(req('DELETE','bob'))).status,404);
 assert.equal((await h.save(req('POST'))).status,409);
 assert.equal((await h.save(req('POST','bob',id,webp,'image/webp'))).status,201);
 assert.deepEqual(Buffer.from(await (await h.get(req('GET','bob'))).arrayBuffer()),webp);
 assert.equal((await h.remove(req('DELETE','bob'))).status,200);
 f.setAccount('alice');assert.deepEqual(Buffer.from(await (await h.get(req('GET'))).arrayBuffer()),png);
 assert.equal((await h.remove(req('DELETE'))).status,200);assert.equal((await h.get(req('GET'))).status,404);
});
test('auth, CSRF, request byte/metadata limits and MIME validation occur before writing',async()=>{
 const f=fixture(),h=f.handlers;
 f.setAccount(null);assert.equal((await h.save(req('POST'))).status,401);f.setAccount('alice');
 assert.equal((await h.save(req('POST','alice',id,png,'image/png','https://evil.test'))).status,403);
 assert.equal((await h.remove(req('DELETE','alice',id,png,'image/png','https://evil.test'))).status,403);
 assert.equal((await h.get(req('GET','alice',id,png,'image/png',origin,{'sec-fetch-site':'cross-site'}))).status,403);
 assert.equal((await h.save(req('POST','alice',id,png,'image/png',origin,{'content-length':'4000001'}))).status,413);
 assert.equal((await h.save(req('POST','alice',id,Buffer.alloc(4_000_001),'image/png'))).status,413);
 assert.equal((await h.save(req('POST','alice',id,png,'image/svg+xml'))).status,415);
 assert.equal((await h.save(req('POST','alice',id,png,'image/jpeg'))).status,415);
 assert.equal((await h.save(req('POST','alice','not-valid',png,'image/png'))).status,400);
 assert.equal((await h.save(req('POST','alice',id,png,'image/png',origin,{'X-Megan-Image-Description':'%0Asecret'}))).status,400);
 assert.equal(f.writes(),0);
});
test('fixture per-account image limit and duplicate retry at quota boundary',async()=>{
 const f=fixture(),h=f.handlers;
 for(let i=0;i<SAVED_IMAGE_MAX_COUNT;i++)assert.equal((await h.save(req('POST','alice','img-fixture-'+i))).status,201);
 assert.equal((await h.save(req('POST','alice','img-over'))).status,507);
 assert.equal((await h.save(req('POST','alice','img-fixture-0'))).status,201);
 f.setAccount('bob');assert.equal((await h.save(req('POST','bob','img-fixture-0'))).status,201);
 f.setAccount('alice');assert.equal((await h.remove(req('DELETE','alice','img-fixture-0'))).status,200);
 assert.equal((await h.save(req('POST','alice','img-over'))).status,201);
});
test('account quota refuses new bytes without cross-account coupling',async()=>{
 const f=fixture(),h=f.handlers;
 // Simulate bytes already allocated to this account; the fixture exercises
 // its real quota check without allocating 24 MB of encrypted buffers.
 f.encrypted.set('alice:img-existing-large',{meta:'not read',data:'not read',bytes:SAVED_IMAGE_MAX_TOTAL_BYTES-png.length+1});
 assert.equal((await h.save(req('POST','alice','img-extra'))).status,507);
 f.setAccount('bob');assert.equal((await h.save(req('POST','bob','img-extra'))).status,201);
});
test('migration grants restricted rows only and queries omit large bytes on list, serialize quota',()=>{
 const ddl=readFileSync(new URL('../migrations/017_account_generated_images.sql',import.meta.url),'utf8');
 assert.match(ddl,/BEGIN;[\s\S]*COMMIT;/);
 assert.match(ddl,/DROP POLICY IF EXISTS generated_images_account_isolation ON megan_private.generated_images/);
 assert.match(ddl,/PRIMARY KEY\(account_id,id\)/);
 assert.match(ddl,/FORCE ROW LEVEL SECURITY/);
 assert.match(ddl,/REVOKE ALL ON TABLE .* FROM PUBLIC,megan_vault_runtime/);
 assert.match(ddl,/WITH CHECK \(account_id::text=current_setting\('megan.account_id',true\)\)/);
 assert.match(ddl,/ON DELETE CASCADE/);
 assert.match(ddl,/GRANT SELECT,INSERT,DELETE/);
 assert.doesNotMatch(ddl,/GRANT.*UPDATE/);
 const source=readFileSync(new URL('../src/lib/image-studio/saved-images.ts',import.meta.url),'utf8');
 assert.match(source,/SELECT id,metadata_ciphertext FROM megan_private.generated_images WHERE account_id=/);
 assert.match(source,/pg_advisory_xact_lock/);
 assert.match(source,/coalesce\(sum\(size_bytes\),0\)/i);
});
