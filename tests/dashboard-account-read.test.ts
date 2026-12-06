import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import express from 'express';
import {createDashboardHandler} from '../server/dashboard.ts';
import {ACCOUNT_DELETIONS} from '../server/dashboard-account.ts';
import {DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createCustomerDashboardTestRuntime} from './helpers/dashboard-customer-runtime.ts';

async function fixture(admin=false){
 const f=await createCustomerDashboardTestRuntime();
 // Keep this read-only scenario separate from the independently tested guest adoption.
 f.values.delete(C.bookings+'/test-guest-one');
 let revoked=false,verifications=0;
 const auth={...f.auth,verifyIdToken:async(token:string,checkRevoked:boolean)=>{
  verifications++;assert.equal(checkRevoked,true);
  if(revoked)throw Object.assign(Error('TEST revoked'),{code:'auth/id-token-revoked'});
  return{...await f.auth.verifyIdToken(token,checkRevoked),admin};
 }};
 const runtime={...f.runtime,accountDeletion:{},accountDeletionState:{get:(uid:string)=>f.store.get(ACCOUNT_DELETIONS,uid)}};
 const app=express();app.use(createDashboardHandler({getRuntime:async()=>runtime,getAuth:async()=>auth,validCapture:()=>false,clock:f.clock}));
 const server=createServer(app);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=server.address();assert.ok(address&&typeof address==='object');
 return{...f,request:()=>fetch('http://127.0.0.1:'+address.port+'/api/kraken-dashboard/dashboard',{headers:{Authorization:'Bearer '+f.token}}),
  verifications:()=>verifications,revoke:()=>{revoked=true;},close:()=>new Promise<void>(resolve=>{server.closeAllConnections();server.close(()=>resolve());})};
}
const accountReads=(f:Awaited<ReturnType<typeof fixture>>)=>f.metrics.reads.filter(row=>row.kind==='document'&&row.key===ACCOUNT_DELETIONS+'/'+f.actor.uid);

test('customer and staff GETs each check current account state once and never cache a previous authorization',async()=>{
 for(const admin of [false,true]){
  const f=await fixture(admin);
  try{
   const first=await f.request();assert.equal(first.status,200);
   assert.equal((await first.json()).data.session.role,admin?'admin':'customer');
   assert.equal(accountReads(f).length,1);
   const timing=first.headers.get('server-timing')!;
   assert.match(timing,/account;dur=\d+\.\d/);assert.match(timing,/records;dur=\d+\.\d/);
   assert.doesNotMatch(timing,new RegExp(f.actor.uid+'|'+f.actor.email.replaceAll('.','\\.')));
   f.values.set(ACCOUNT_DELETIONS+'/'+f.actor.uid,{status:'deleted'});f.resetMetrics();
   const removed=await f.request();assert.equal(removed.status,401);assert.equal((await removed.json()).error.code,'ACCOUNT_UNAVAILABLE');
   assert.equal(accountReads(f).length,1);assert.equal(f.metrics.reads.length,1,'terminal account state must block data queries');
   f.values.delete(ACCOUNT_DELETIONS+'/'+f.actor.uid);f.resetMetrics();f.revoke();
   const revoked=await f.request();assert.equal(revoked.status,401);assert.equal((await revoked.json()).error.code,'SESSION_REQUIRED');
   assert.equal(f.metrics.reads.length,0);assert.equal(f.verifications(),3);assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
  }finally{await f.close();}
 }
});

test('all terminal deletion states reject both roles before private data is loaded',async()=>{
 for(const admin of [false,true]){
  const f=await fixture(admin);
  try{for(const status of ['auth_deleted','cleanup_pending','deleted']){
   f.values.set(ACCOUNT_DELETIONS+'/'+f.actor.uid,{status});f.resetMetrics();
   const response=await f.request();assert.equal(response.status,401,status);
   assert.equal((await response.json()).error.code,'ACCOUNT_UNAVAILABLE');
   assert.equal(response.headers.get('cache-control'),'private, no-store');
   assert.equal(f.metrics.reads.length,1);assert.equal(accountReads(f).length,1);
  }assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});}finally{await f.close();}
 }
});

test('account-state lookup failures stay unavailable and do not fall through to dashboard queries',async()=>{
 const f=await fixture();const get=f.store.get;let calls=0;
 f.store.get=async(collection:string,id:string)=>{if(collection===ACCOUNT_DELETIONS){calls++;throw Object.assign(Error('TEST unavailable'),{code:'firestore/unavailable'});}return get(collection,id);};
 const original=console.error,logs:any[]=[];console.error=(...args:any[])=>{logs.push(args);};
 try{
  const response=await f.request();assert.equal(response.status,503);assert.equal((await response.json()).error.code,'DASHBOARD_UNAVAILABLE');
  assert.equal(calls,1);assert.equal(f.metrics.reads.length,0);assert.equal(f.verifications(),1);
  assert.deepEqual(logs,[['[dashboard:unavailable]',{phase:'load',errorCode:'firestore/unavailable'}]]);
  assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
 }finally{console.error=original;await f.close();}
});
