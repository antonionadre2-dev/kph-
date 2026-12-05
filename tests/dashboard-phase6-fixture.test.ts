import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhase6ReviewServer} from '../scripts/dashboard-phase6-test-server.ts';
import {phase5ReviewToken,PHASE5_REVIEW_IDENTITIES} from './helpers/dashboard-phase5-review-runtime.ts';

test('phase6 local fixture preserves real account preference routes and explicit feature/failure cases',async()=>{
 const preview=await createPhase6ReviewServer(4405),server=await preview.listen();
 const request=async(path:string,{role='customer',method='GET',body}:{role?:'customer'|'daniel';method?:string;body?:unknown}={})=>{
  const r=await fetch(preview.origin+path,{method,headers:{Authorization:'Bearer '+phase5ReviewToken(role),...(method==='GET'?{}:{Origin:preview.origin,'Content-Type':'application/json',Cookie:'phase5_test_capture=local-only','Idempotency-Key':crypto.randomUUID()})},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:r.status,value:await r.json()};
 };
 try{
  const page=await fetch(preview.origin+'/?role=customer&lang=de');assert.equal(page.status,200);assert.match(await page.text(),/dashboard-phase6-review\.tsx/);
  const loaded=await request('/api/kraken-dashboard/dashboard');assert.equal(loaded.status,200);assert.deepEqual(loaded.value.data.onboarding,{version:1,eligible:true,status:null});assert.equal(loaded.value.data.capabilities.invoices,true);
  assert.deepEqual((await request('/api/kraken-dashboard/invoices')).value.data,[]);
  const state=()=>request('/__phase5/state');const own=async()=> (await state()).value.profilePreferences.find((r:any)=>r.id===PHASE5_REVIEW_IDENTITIES.customer.uid).onboarding;
  assert.equal(await own(),null,'loading a first visit does not manufacture a saved preference');
  assert.equal((await request('/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{onboarding:{version:1,status:'dismissed'}}}})).status,200);
  assert.equal((await own()).status,'dismissed');
  assert.equal((await request('/api/kraken-dashboard/profile',{role:'daniel',method:'PATCH',body:{input:{onboarding:{version:1,status:'completed'}}}})).status,200);
  assert.equal((await own()).status,'dismissed','another identity can only save its own preference');
  await request('/__phase5/control',{method:'POST',body:{role:'customer',scenario:'no-invoices'}});assert.equal((await request('/api/kraken-dashboard/dashboard')).value.data.capabilities.invoices,false);
  await request('/__phase5/control',{method:'POST',body:{reset:true,role:'customer',scenario:'preference-fail'}});
  assert.equal((await request('/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{onboarding:{version:1,status:'completed'}}}})).status,503);assert.equal(await own(),null);
  const final=(await state()).value;assert.equal(final.externalProviders,0);assert.equal(final.counts.localMail,0);assert.equal(final.counts.paymentAttemptsBlocked,0);
 }finally{server.closeAllConnections?.();server.close();await preview.close();}
});
