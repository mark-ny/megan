import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startVisiblePolling} from '../src/components/useVisiblePolling';

class Visibility extends EventTarget {
 hidden=false;
 change(hidden:boolean){this.hidden=hidden;this.dispatchEvent(new Event('visibilitychange'))}
}
function clock(){
 type Timer=ReturnType<typeof setTimeout>;
 const tasks=new Map<Timer,()=>void>();let sequence=0;
 return {tasks,set(fn:()=>void){const id=(++sequence) as unknown as Timer;tasks.set(id,fn);return id},clear(id:Timer){tasks.delete(id)},tick(){const due=[...tasks.values()];tasks.clear();due.forEach(fn=>fn())}}
}
const settle=()=>new Promise<void>(resolve=>setImmediate(resolve));

test('visible pane reads immediately then periodically; deactivation preserves explicit actions',async()=>{
 const visibility=new Visibility(),timer=clock(),calls:boolean[]=[];
 const reload=async(show=true)=>{calls.push(show)};
 const pending={current:null};
 const stop=startVisiblePolling(visibility,5000,reload,pending,timer);
 await settle();assert.deepEqual(calls,[true]);assert.equal(timer.tasks.size,1);
 timer.tick();await settle();assert.deepEqual(calls,[true,false]);
 stop();assert.equal(timer.tasks.size,0);
 visibility.change(true);visibility.change(false);timer.tick();await settle();
 assert.deepEqual(calls,[true,false]);
 await reload();assert.deepEqual(calls,[true,false,true]); // explicit refresh unaffected
 const resume=startVisiblePolling(visibility,5000,reload,pending,timer);
 await settle();assert.deepEqual(calls,[true,false,true,true]);resume();
});

test('document hidden suppresses reads and resume requests fresh metadata',async()=>{
 const visibility=new Visibility(),timer=clock(),calls:boolean[]=[];
 visibility.hidden=true;
 const stop=startVisiblePolling(visibility,7000,async(show=true)=>{calls.push(show)},{current:null},timer);
 await settle();assert.deepEqual(calls,[]);assert.equal(timer.tasks.size,0);
 visibility.change(false);await settle();assert.deepEqual(calls,[true]);
 visibility.change(true);assert.equal(timer.tasks.size,0);timer.tick();await settle();
 assert.deepEqual(calls,[true]);
 visibility.change(false);await settle();assert.deepEqual(calls,[true,true]);stop();
});

test('slow poll cannot overlap on reentry or repeatedly changing document visibility',async()=>{
 const visibility=new Visibility(),timer=clock(),calls:boolean[]=[];
 const pending={current:null};
 let finish!:()=>void;
 const reload=async(show=true)=>{calls.push(show);if(calls.length===1)await new Promise<void>(r=>finish=r)};
 const stop=startVisiblePolling(visibility,5000,reload,pending,timer);
 await settle();assert.deepEqual(calls,[true]);assert.equal(timer.tasks.size,0);
 stop();
 const resume=startVisiblePolling(visibility,5000,reload,pending,timer);
 visibility.change(true);visibility.change(false);visibility.change(true);visibility.change(false);
 await settle();assert.deepEqual(calls,[true]);
 finish();await settle();assert.equal(timer.tasks.size,1);
 timer.tick();await settle();assert.deepEqual(calls,[true,false]);resume();
});

test('deactivate before queued read starts and separate account controllers do not share data',async()=>{
 const visibility=new Visibility(),timer=clock(),calls:string[]=[];
 const old=startVisiblePolling(visibility,5000,async()=>{calls.push('old account')},{current:null},timer);
 old();
 const next=startVisiblePolling(visibility,5000,async()=>{calls.push('new account')},{current:null},timer);
 await settle();assert.deepEqual(calls,['new account']);next();
});
