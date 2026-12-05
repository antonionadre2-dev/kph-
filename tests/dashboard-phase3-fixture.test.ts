import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhase3ReviewServer} from '../scripts/dashboard-phase3-test-server.ts';
import {PHASE3_REVIEW_IDENTITIES,phase3ReviewToken} from './helpers/dashboard-phase3-review-runtime.ts';

test('Phase 3 isolated HTTP fixture exercises real operational queues, CAS, private homes and chat failures',async(t)=>{
 const preview=await createPhase3ReviewServer(4398),server=await preview.listen(),origin=preview.origin;
 async function api(path:string,options:{method?:string;body?:any;role?:'owner'|'customer'|'second'|'daniel';revision?:number;key?:string;cookie?:boolean}={}){
  const response=await fetch(origin+path,{method:options.method||'GET',headers:{Authorization:'Bearer '+phase3ReviewToken(options.role||'owner'),Origin:origin,...(options.cookie===false?{}:{Cookie:'phase3_test_capture=local-only'}),...(options.body!==undefined?{'Content-Type':'application/json','Idempotency-Key':options.key||crypto.randomUUID()}:{}),...(options.revision?{'If-Match':`"${options.revision}"`}:{})},...(options.body!==undefined?{body:JSON.stringify(options.body)}:{})});return{status:response.status,body:await response.json()};
 }
 const load=async()=>{const result=await api('/api/kraken-dashboard/dashboard');assert.equal(result.status,200);return result.body.data;};
 const reset=async(scenario='normal')=>{const response=await fetch(origin+'/__phase3/control',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({role:'owner',reset:true,scenario})});assert.equal(response.status,200);};
 try{
  await t.test('live semantics use synthetic data and exclude TEST, expired and archived bookings from work queues',async()=>{
   const data=await load();assert.deepEqual(data.adminWorkday.counts,{unconfirmed:10,unpaid:2,unanswered:1,servicesTodayTomorrow:2});
   assert.equal(data.bookings.filter((b:any)=>b.isTest).length,3);assert.ok(data.bookings.find((b:any)=>b.id==='phase3-request-expired-1').adminPresentation.dateExpired);assert.ok(data.bookings.find((b:any)=>b.id==='phase3-archived').adminPresentation.archived);
   for(const ids of[data.adminWorkday.queues.unconfirmed,data.adminWorkday.queues.unpaid,data.adminWorkday.agendaBookingIds,data.adminWorkday.mailIncidentBookingIds])assert.ok(ids.every((id:string)=>!id.includes('test-')&&!id.includes('expired')&&!id.includes('archived')));
   const unauth=await fetch(origin+'/api/kraken-dashboard/dashboard');assert.equal(unauth.status,401);
  });
  await t.test('canonical email combines two accounts without granting either account access to the other home photos',async()=>{
   const data=await load(),group=data.adminCustomers.find((g:any)=>g.email==='anna@example.test');assert.equal(group.accountUids.length,2);assert.equal(group.propertyIds.length,2);assert.ok(group.netPaidCents>0);
   const own=await api('/api/kraken-dashboard/chat/media/property/phase3-home-main',{role:'customer'});assert.equal(own.status,200);assert.equal(own.body.data.length,1);
   const other=await api('/api/kraken-dashboard/chat/media/property/phase3-home-second',{role:'customer'});assert.equal(other.status,404);
   const admin=await api('/api/kraken-dashboard/chat/media/property/phase3-home-second');assert.equal(admin.status,200);assert.equal(admin.body.data.length,1);
   const one=data.adminCustomers.find((g:any)=>g.email==='single@example.test');assert.equal(one.bookingIds.length,1);
  });
  await t.test('archive and restore are revision checked, and stale archive changes cannot silently overwrite a newer record',async()=>{
   let data=await load(),booking=data.bookings.find((b:any)=>b.id==='phase3-request-future-1'),path='/api/kraken-dashboard/admin/bookings/'+booking.id+'/actions';
   const archived=await api(path,{method:'POST',revision:booking.revision,body:{expectedRevision:booking.revision,action:{type:'archive'}}});assert.equal(archived.status,200);
   const stale=await api(path,{method:'POST',revision:booking.revision,body:{expectedRevision:booking.revision,action:{type:'unarchive'}}});assert.equal(stale.status,409);
   data=await load();booking=data.bookings.find((b:any)=>b.id===booking.id);assert.equal(booking.adminPresentation.archived,true);assert.equal(data.adminWorkday.counts.unconfirmed,9);
   const restored=await api(path,{method:'POST',revision:booking.revision,body:{expectedRevision:booking.revision,action:{type:'unarchive'}}});assert.equal(restored.status,200);assert.equal((await load()).adminWorkday.counts.unconfirmed,10);
  });
  await t.test('two internal note writes with one revision produce one success and one CAS conflict; customers cannot read notes',async()=>{
   const data=await load(),group=data.adminCustomers.find((g:any)=>g.email==='anna@example.test'),path='/api/kraken-dashboard/admin/customers/'+group.id+'/notes',revision=group.internalNote.revision;
   const results=await Promise.all(['First note','Other writer'].map(text=>api(path,{method:'PATCH',revision,body:{expectedRevision:revision,text}})));assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
   const changed=(await load()).adminCustomers.find((g:any)=>g.id===group.id);assert.equal(changed.internalNote.revision,revision+1);assert.ok(['First note','Other writer'].includes(changed.internalNote.text));
   const forbidden=await api(path,{method:'PATCH',role:'customer',revision:changed.internalNote.revision,body:{expectedRevision:changed.internalNote.revision,text:'forged'}});assert.equal(forbidden.status,403);
   const personal=await api('/api/kraken-dashboard/dashboard',{role:'customer'});assert.equal(personal.status,200);assert.equal(personal.body.data.adminCustomers,undefined);assert.equal(personal.body.data.adminWorkday,undefined);
  });
  await t.test('fixed paid service completion sends exactly one thank-you to the local sink, never a real provider',async()=>{
   const data=await load(),booking=data.bookings.find((b:any)=>b.id==='phase3-paid-today');assert.equal(booking.adminPresentation.canComplete,true);
   const path='/api/kraken-dashboard/admin/bookings/'+booking.id+'/actions',key=crypto.randomUUID(),input={expectedRevision:booking.revision,action:{type:'complete_fixed',servicePerformedConfirmed:true,note:'Synthetic service performed.'}};
   assert.equal((await api(path,{method:'POST',revision:booking.revision,key,body:input})).status,200);assert.equal((await api(path,{method:'POST',revision:booking.revision,key,body:input})).status,200);
   const state=await(await fetch(origin+'/__phase3/state')).json();assert.equal(state.counts.localMail,1);assert.equal(state.externalProviders,0);assert.match(state.localMail[0].status,/LOCAL SINK/);assert.equal((await load()).bookings.find((b:any)=>b.id===booking.id).status,'completed');
  });
  await t.test('chat metadata failure is unknown rather than zero and failed mark-read never updates a read cursor',async()=>{
   await reset('chat-unavailable');const failed=await load();assert.equal(failed.adminWorkday.counts.unanswered,null);assert.equal(failed.adminWorkday.queues.unanswered,null);
   await reset('read-fail');const conversationId=PHASE3_REVIEW_IDENTITIES.customer.uid;
   const before=(await(await fetch(origin+'/__phase3/state')).json()).chat.find((c:any)=>c.id===conversationId);assert.equal(before.unreadAdmin,1);
   const first=await api('/api/kraken-dashboard/chat/read',{method:'POST',body:{conversationId,sequence:1}});assert.equal(first.status,503);
   const unchanged=(await(await fetch(origin+'/__phase3/state')).json()).chat.find((c:any)=>c.id===conversationId);assert.equal(unchanged.unreadAdmin,1);assert.equal(unchanged.needsReply,true);
   assert.equal((await api('/api/kraken-dashboard/chat/read',{method:'POST',body:{conversationId,sequence:1}})).status,200);const read=(await(await fetch(origin+'/__phase3/state')).json()).chat.find((c:any)=>c.id===conversationId);assert.equal(read.unreadAdmin,0);assert.equal(read.needsReply,true);
   const reply=await api('/api/kraken-dashboard/chat/messages',{method:'POST',body:{conversationId,text:'Synthetic local response.',locale:'es'}});assert.equal(reply.status,200);assert.equal((await load()).adminWorkday.counts.unanswered,0);
  });
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));await preview.close();}
});
