import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleDashboardRetries} from '../src/dashboard/retry-schedule.ts';

function clock(){
 const timers=new Map<number,()=>void>();
 return{timers,setTimer:(callback:()=>void,delay:number)=>{timers.set(delay,callback);return delay as any;},clearTimer:(timer:any)=>{timers.delete(Number(timer));}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('three due attempts survive a slow first read and never overlap',async()=>{
 const timer=clock(),started:number[]=[],finished:number[]=[],releases:(()=>void)[]=[];
 const stop=scheduleDashboardRetries({...timer,delays:[5000,15000,30000],run:async()=>{
  const index=started.length+1;started.push(index);
  await new Promise<void>(resolve=>releases.push(resolve));finished.push(index);
 }});
 timer.timers.get(5000)!();await flush();
 timer.timers.get(15000)!();timer.timers.get(30000)!();await flush();
 assert.deepEqual(started,[1]);
 releases.shift()!();await flush();assert.deepEqual(started,[1,2]);
 releases.shift()!();await flush();assert.deepEqual(started,[1,2,3]);
 releases.shift()!();await flush();assert.deepEqual(finished,[1,2,3]);stop();
});
test('unmount clears timers and cancels a queued retry after an active read',async()=>{
 const timer=clock();let calls=0,release!:()=>void;
 const stop=scheduleDashboardRetries({...timer,delays:[5000,15000,30000],run:async()=>{calls++;await new Promise<void>(resolve=>{release=resolve;});}});
 timer.timers.get(5000)!();await flush();timer.timers.get(15000)!();
 stop();release();await flush();assert.equal(calls,1);assert.equal(timer.timers.size,0);
});
test('a rejected retry does not prevent the following scheduled attempt',async()=>{
 const timer=clock();let calls=0;
 const stop=scheduleDashboardRetries({...timer,delays:[5000,15000,30000],run:async()=>{calls++;throw Error('LOCAL failure');}});
 for(const at of [5000,15000,30000])timer.timers.get(at)!();
 await flush();assert.equal(calls,3);stop();
});
