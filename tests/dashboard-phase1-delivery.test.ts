import test from 'node:test';
import assert from 'node:assert/strict';
import {phase1MemoryFirestore} from './fixtures/phase1-memory-firestore.ts';
import {createFirestoreBookingStore,digest} from '../server/booking-store.ts';
import {applyVerifiedSuppression} from '../server/booking-email-suppression.ts';
import {mailDeliveryPresentation,nextMailDelivery} from '../server/booking-mail-delivery.ts';

const providerId='10000000-0000-4000-8000-000000000001',to='customer@example.test',now=Date.parse('2026-12-05T10:00:00Z');
function fixture(){const f=phase1MemoryFirestore(),store=createFirestoreBookingStore(f.db);let event=0;
 return{...f,store,apply:(type:string,extra:any={})=>applyVerifiedSuppression({event:{type,created_at:new Date(now).toISOString(),data:{from:'Kraken <kai@krakenpfm.ch>',to:[to],email_id:providerId,...extra}},id:'event-'+(++event),fingerprint:'fingerprint-'+event,domain:'krakenpfm.ch',store,now})};}
test('signed delivery evidence racing the sending response is applied to the right recipient only',async()=>{
 const f=fixture();f.values.set('kraken_booking_outbox/'+digest('job'),{id:'job',bookingId:'bookingA',kind:'request',status:'sending',prepared:{to}});
 await f.apply('email.delivered');await f.store.finishMail('job','sent',providerId);
 const job=await f.store.getMail('job');assert.equal(job.status,'sent');assert.equal(mailDeliveryPresentation(job),'delivered');
 assert.equal(job.delivery.eventType,'email.delivered');
 const other=fixture();other.values.set('kraken_booking_outbox/'+digest('job'),{id:'job',status:'sending',prepared:{to:'different@example.test'}});await other.apply('email.delivered');await other.store.finishMail('job','sent',providerId);assert.equal(mailDeliveryPresentation(await other.store.getMail('job')),'sent');
});
test('delivery events after acceptance update the matching outbox and bounce creates an incident',async()=>{
 const f=fixture();f.values.set('kraken_booking_outbox/'+digest('job'),{id:'job',bookingId:'bookingA',status:'sent',providerId,prepared:{to}});
 await f.apply('email.delivered');assert.equal(mailDeliveryPresentation(await f.store.getMail('job')),'delivered');
 await f.apply('email.bounced');assert.equal(mailDeliveryPresentation(await f.store.getMail('job')),'bounced');assert.equal(await f.store.isEmailSuppressed(to),true);
 const persisted=[...f.values.values()];assert.ok(persisted.some(row=>row.delivery?.state==='bounced'));assert.ok(!JSON.stringify(persisted.filter(row=>row.recipientDigest)).includes(to));
});
test('late sent/delayed events never downgrade delivered or bounced evidence',()=>{
 const delivered={state:'delivered',at:100,receivedAt:100,eventType:'email.delivered'};
 assert.equal(nextMailDelivery(delivered,{state:'sent',at:150,receivedAt:150,eventType:'email.sent'}),delivered);
 const bounced={...delivered,state:'bounced'};assert.equal(nextMailDelivery(bounced,{state:'delivered',at:200,receivedAt:200,eventType:'email.delivered'}),bounced);
 assert.equal(mailDeliveryPresentation({status:'sent'}),'sent','acceptance alone is never Entregado');
});
test('foreign sender events are ignored and invalid/changed recipient evidence is rejected',async()=>{
 const f=fixture();assert.deepEqual(await f.apply('email.delivered',{from:'other@foreign.example'}),{received:true,ignored:true});assert.equal(f.values.size,0);
 await assert.rejects(f.apply('email.delivered',{to:[to,'second@example.test']}),{code:'INVALID_EMAIL_EVENT'});
 await f.apply('email.delivered');await assert.rejects(f.apply('email.delivered',{to:['different@example.test']}),{code:'EMAIL_EVENT_RECIPIENT_CONFLICT'});
});
test('exact event replay is harmless, conflicting payload cannot claim a previous event id',async()=>{
 const f=fixture(),event={type:'email.delivered',created_at:new Date(now).toISOString(),data:{from:'kai@krakenpfm.ch',to:[to],email_id:providerId}};
 const apply=(fingerprint:string)=>applyVerifiedSuppression({event,id:'same-event',fingerprint,domain:'krakenpfm.ch',store:f.store,now});
 await apply('one');const size=f.values.size;await apply('one');assert.equal(f.values.size,size);await assert.rejects(apply('two'),{code:'EVENT_CONFLICT'});
});
