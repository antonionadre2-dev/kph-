import test from 'node:test';
import assert from 'node:assert/strict';
import {customerTestDatabase} from './helpers/dashboard-customer-runtime.ts';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createFirestoreBookingStore,digest} from '../server/booking-store.ts';
import {createBookingService,validateAppointment} from '../server/booking.ts';
import {createDashboardService} from '../server/dashboard-service.ts';
import {bookingDTO} from '../server/dashboard-domain.ts';
import {bookingIntakeSnapshot,INTAKE_CUSTOMER_COLLECTION,INTAKE_CUSTOMER_COUNTERS,intakeSnapshotHash} from '../server/booking-intake-snapshot.ts';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
import {calculatePrice,defaultSelection,PRICING_VERSION} from '../src/booking/pricing.ts';

const now=Date.parse('2026-12-05T12:00:00Z'),date='2026-12-12',start='2026-12-12T09:00:00.000Z';
const owner={uid:'phase2-owner',email:'owner@example.test',name:'Antonio TEST',verified:true,admin:true};
const client={uid:'phase2-client',email:'client@example.test',name:'Original TEST Client',verified:true,admin:false};
const other={uid:'phase2-other',email:'other@example.test',name:'Other TEST Client',verified:true,admin:false};
const house={name:'TEST apartment',type:'apartment',street:'Teststrasse',number:'3',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'2',elevator:true,fragranceFree:false,pets:true,notes:'TEST access: use the blue bell',favoriteService:'regular'};
function setup(mode:'test'|'live'='test',options:{policy?:boolean}={}){
 const db=customerTestDatabase(),store=createDashboardStore(db.db),bookingStore=createFirestoreBookingStore(db.db),sent:any[]=[];
 const core=createBookingService({store:bookingStore,origin:'https://phase2.example.test',mode,clock:()=>now,tokenSecret:'phase2-synthetic-server-token-not-a-live-credential',sender:'sender@example.test',sendEmail:async message=>{sent.push(message);return{id:'00000000-0000-4000-8000-'+String(sent.length).padStart(12,'0')};},urgentPaymentOwner:options.policy?{recipient:owner.email,allowedRecipients:[owner.email]}:undefined});
 const service=createDashboardService({store,bookingStore,bookingService:core,origin:'https://phase2.example.test',mode,paymentReady:false,emailReady:true,emailReplies:true,allowedCheckoutOrigins:[],clock:()=>now,validateAppointment});
 let n=0;const key=()=>`phase2-test-key-${++n}`;
 async function home(actor=client){await service.profile(actor,key(),{name:actor.name,phone:'+41770000000',locale:'es'});return(await service.property(actor,key(),house)).data;}
 async function request(actor=client,requestKey=key(),property?:any){const p=property||await home(actor),scope={notes:'TEST client: please clean the oven',extras:['oven'],selection:{...defaultSelection('regular'),frequency:'weekly',hours:4,oven:true,materials:true}};const q=(await service.quote(actor,key(),{propertyId:p.id,service:'regular',scope,locale:'es'})).data;const input={propertyId:p.id,service:'regular',scope,locale:'es',quoteId:q.id,requestedStart:start,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true};const result=await service.request(actor,requestKey,input);return{p,input,result,booking:result.data,requestKey};}
 const guestInput=(email=client.email,requestKey=key())=>{const selection={...defaultSelection('endOfTenancy'),rooms:2.5,areaM2:65,bathrooms:1,slatBlinds:3};return{selection,customer:{name:client.name,email,phone:'+41770000000',address:'Teststrasse 3',postalCode:'8203',city:'Schaffhausen'},requestedDate:date,requestedTime:'10:00',language:'fr',notes:'TEST public note',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,acceptedTotalCents:calculatePrice(selection as any).totalCents,idempotencyKey:requestKey};};
 return{...db,store,bookingStore,core,service,sent,key,home,request,guestInput};
}

test('public intake preserves supplied contact and every known measurement without inventing account/home details',async()=>{
 const f=setup('test',{policy:true}),input=f.guestInput(),created=await f.core.create(input),record=await f.bookingStore.get(created.bookingId),snapshot=record.intakeSnapshot;
 assert.equal(snapshot.source,'public');assert.equal(snapshot.customer.name,client.name);assert.equal(snapshot.customer.accountAtRequest,false);assert.equal(snapshot.customer.locale,'fr');assert.equal(snapshot.customer.customerNumber,'TEST-KD-10001');assert.equal(snapshot.customer.previousBookings,0);
 assert.deepEqual(snapshot.home,{type:'apartment',rooms:2.5,areaM2:65,bathrooms:1,pets:null,fragranceFree:null});assert.equal(snapshot.address.floor,null);assert.equal(snapshot.address.elevator,null);assert.equal(snapshot.service.hours,null);assert.equal(snapshot.service.materials,null);assert.ok(snapshot.service.extras.includes('slatBlinds'));assert.equal(snapshot.notes.customer,'TEST public note');assert.deepEqual(snapshot.photos,[]);
 input.customer.name='Edited after submit';input.selection.rooms=8.5;assert.equal((await f.bookingStore.get(created.bookingId)).intakeSnapshot.customer.name,client.name);assert.equal((await f.bookingStore.get(created.bookingId)).intakeSnapshot.home.rooms,2.5);
 const jobs=await f.bookingStore.listMailForBooking(created.bookingId),ownerJob=jobs.find(j=>j.kind==='owner_request');assert.equal(jobs.length,2);assert.equal(ownerJob.intakeHash,intakeSnapshotHash(snapshot));assert.equal(jobs.find(j=>j.kind==='request').notification.templateId,'request_received');
 const repeat=await f.core.create({...f.guestInput(client.email,input.idempotencyKey)});assert.equal(repeat.bookingId,created.bookingId);assert.equal((await f.bookingStore.listMailForBooking(created.bookingId)).length,2);assert.equal(f.values.get(INTAKE_CUSTOMER_COUNTERS+'/test').value,10001);
});

test('account intake is immutable after profile/home edits or archive, with original contact and split access notes',async()=>{
 const f=setup('test',{policy:true}),made=await f.request(),before=made.booking.intakeSnapshot;
 assert.equal(before.source,'account');assert.equal(before.customer.accountAtRequest,true);assert.equal(before.customer.customerNumber,'TEST-KD-10001');assert.equal(before.address.street,'Teststrasse');assert.equal(before.address.number,'3');assert.equal(before.address.floor,'2');assert.equal(before.address.elevator,true);assert.equal(before.home.pets,true);assert.equal(before.service.hours,4);assert.equal(before.service.frequency,'weekly');assert.equal(before.service.materials,true);assert.deepEqual(before.service.extras,['oven']);assert.equal(before.notes.access,house.notes);
 await f.service.profile(client,f.key(),{name:'Updated profile',phone:'+41771111111',locale:'de'});await f.service.property(client,f.key(),{...house,rooms:4.5,notes:'Changed door'},made.p.id,1);await f.service.property(client,f.key(),undefined,made.p.id,2,true);
 const shown=(await f.service.load(owner)).bookings.find(row=>row.id===made.booking.id);assert.deepEqual(shown.intakeSnapshot,before);assert.equal(shown.intakeSnapshot.customer.phone,'+41770000000');assert.equal((await f.service.load(client)).bookings[0].intakeSnapshot.customer.name,client.name);
 const replay=await f.service.request(client,made.requestKey,made.input);assert.equal(replay.replay,true);assert.deepEqual(replay.data.intakeSnapshot,before);
});

test('legacy fallback preserves each available measurement and uses no current profile or fabricated booleans',()=>{
 const original:any={bookingId:'old-one',createdAt:now,ownerUid:'later-linked-client',accountLink:{source:'verified_email'},customer:{name:'Original guest',email:'original@example.test',address:'Oldweg 8',postalCode:'8203',city:'Schaffhausen'},language:'de',selection:{service:'endOfTenancy',rooms:2.5,areaM2:65},dashboard:{}};
 const s=bookingIntakeSnapshot(original);assert.equal(s.source,'legacy');assert.equal(s.customer.name,'Original guest');assert.equal(s.customer.accountAtRequest,false);assert.equal(s.customer.customerNumber,null);assert.equal(s.customer.previousBookings,null);assert.equal(s.home.rooms,2.5);assert.equal(s.home.areaM2,65);assert.equal(s.home.bathrooms,null);assert.equal(s.home.type,null);assert.equal(s.home.pets,null);assert.equal(s.address.elevator,null);assert.equal(s.address.floor,null);
 const record={...original,revision:1,reference:'OLD',quote:{totalCents:45000,pricingVersion:'old'},payment:{status:'not_started'},termsVersion:BOOKING_TERMS_VERSION};assert.equal(bookingDTO(record).intakeSnapshot.home.areaM2,65);
});

test('new requests across public/account share one server identity and history while TEST and LIVE remain separate',async()=>{
 const f=setup('test'),first=await f.core.create(f.guestInput()),second=await f.request(),again=await f.core.create(f.guestInput());
 const a=await f.bookingStore.get(first.bookingId),b=await f.bookingStore.get(second.booking.id),c=await f.bookingStore.get(again.bookingId);
 assert.equal(a.intakeSnapshot.customer.customerNumber,b.intakeSnapshot.customer.customerNumber);assert.equal(b.intakeSnapshot.customer.customerNumber,c.intakeSnapshot.customer.customerNumber);assert.equal(b.intakeSnapshot.customer.previousBookings,1);assert.equal(c.intakeSnapshot.customer.previousBookings,2);
 const different=await f.core.create(f.guestInput(other.email));assert.equal((await f.bookingStore.get(different.bookingId)).intakeSnapshot.customer.customerNumber,'TEST-KD-10002');
 const live=setup('live'),real=await live.core.create(live.guestInput());assert.equal((await live.bookingStore.get(real.bookingId)).intakeSnapshot.customer.customerNumber,'KD-10001');assert.equal([...f.values.keys()].filter(k=>k.startsWith(INTAKE_CUSTOMER_COLLECTION+'/')).length,2);
});

test('concurrent same-key public requests commit one intake, one customer number and one owner outbox job',async()=>{
 const f=setup('test',{policy:true}),input=f.guestInput(),results=await Promise.all(Array.from({length:5},()=>f.core.create(input)));
 assert.equal(new Set(results.map(r=>r.bookingId)).size,1);assert.equal([...f.values.keys()].filter(k=>k.startsWith(C.bookings+'/')).length,1);const jobs=await f.bookingStore.listMailForBooking(results[0].bookingId);assert.equal(jobs.filter(j=>j.kind==='owner_request').length,1);assert.equal(f.values.get(INTAKE_CUSTOMER_COUNTERS+'/test').value,10001);
 await f.core.dispatchNewRequestOwner(results[0].bookingId);await f.core.dispatchNewRequestOwner(results[0].bookingId);assert.equal(f.sent.length,1);assert.equal(f.sent[0].to,owner.email);assert.match(f.sent[0].text,/TEST-KD-10001/);assert.match(f.sent[0].text,/Original TEST Client/);
});

test('media snapshotting only receives canonical own home and is not repeated after an idempotent request/archive',async()=>{
 const f=setup('test'),calls:any[]=[],photo={id:'a'.repeat(32),width:1200,height:800};f.service.setIntakePhotoSnapshotter(async input=>{calls.push(structuredClone(input));return[photo];});
 const made=await f.request();assert.equal(calls.length,1);assert.equal(calls[0].record.ownerUid,client.uid);assert.equal(calls[0].propertyId,made.p.id);assert.equal(calls[0].actor.uid,client.uid);assert.deepEqual(made.booking.intakeSnapshot.photos,[photo]);
 await assert.rejects(f.service.request(other,f.key(),made.input),{code:'NOT_FOUND'});assert.equal(calls.length,1);
 await f.service.property(client,f.key(),undefined,made.p.id,1,true);assert.equal((await f.service.request(client,made.requestKey,made.input)).replay,true);assert.equal(calls.length,1);
 const data=await f.service.load(other);assert.equal(data.bookings.length,0);assert.equal(JSON.stringify(data).includes(photo.id),false);
});

test('missing private photo service fails before writing an intake, identity or owner mail',async()=>{
 const f=setup('test',{policy:true});f.service.setIntakePhotoSnapshotter(async()=>{throw Object.assign(Error('unavailable'),{code:'BOOKING_PHOTOS_UNAVAILABLE',status:503});});await assert.rejects(f.request(),{code:'BOOKING_PHOTOS_UNAVAILABLE'});
 assert.equal([...f.values.keys()].filter(k=>k.startsWith(C.bookings+'/')).length,0);assert.equal([...f.values.keys()].filter(k=>k.startsWith(INTAKE_CUSTOMER_COLLECTION+'/')).length,0);assert.equal([...f.values.keys()].filter(k=>k.startsWith(C.mail+'/')).length,0);
});


test('legacy bridge snapshots do not upgrade generated apartment/false defaults to known home details',()=>{
 const record={bookingId:'bridged',createdAt:now,customer:{name:'Original',email:'old@example.test'},language:'es',selection:{service:'construction',areaM2:85},dashboard:{propertySnapshot:{type:'apartment',rooms:0,areaM2:85,bathrooms:0,elevator:false,pets:false,fragranceFree:false,floor:'',snapshotIncomplete:true}}};
 const s=bookingIntakeSnapshot(record);assert.equal(s.home.type,null);assert.equal(s.home.rooms,null);assert.equal(s.home.areaM2,85);assert.equal(s.home.bathrooms,null);assert.equal(s.home.pets,null);assert.equal(s.home.fragranceFree,null);assert.equal(s.address.elevator,null);assert.equal(s.address.floor,null);
});

test('customer delivery suppression does not cancel a separately authorized owner request notice',async()=>{
 const f=setup('test',{policy:true}),created=await f.core.create(f.guestInput());await f.bookingStore.suppressEmail(client.email,'bounce',now);
 const jobs=await f.bookingStore.listMailForBooking(created.bookingId);assert.equal(jobs.find(j=>j.kind==='request').status,'cancelled');assert.equal(jobs.find(j=>j.kind==='owner_request').status,'queued');await f.core.dispatchNewRequestOwner(created.bookingId);assert.equal(f.sent.length,1);assert.equal(f.sent[0].to,owner.email);
});

test('intake fingerprint is stable across Firestore map ordering and rejects any changed copied fact',()=>{
 const s=bookingIntakeSnapshot({createdAt:now,customer:{name:'TEST',email:'test@example.test'},language:'es',selection:{service:'windows',standard:3}},'public');
 const reorder=(v:any):any=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).reverse().map(([k,x])=>[k,reorder(x)])):v;
 assert.equal(intakeSnapshotHash(s),intakeSnapshotHash(reorder(s)));assert.notEqual(intakeSnapshotHash(s),intakeSnapshotHash({...s,customer:{...s.customer,name:'Changed'}}));
});

test('invalid half-hour appointment is refused before making private photo copies',async()=>{
 const f=setup(),p=await f.home(),scope={extras:[],notes:''},q=(await f.service.quote(client,f.key(),{propertyId:p.id,service:'moveout',scope,locale:'es'})).data;let copied=0;f.service.setIntakePhotoSnapshotter(async()=>{copied++;return[];});
 await assert.rejects(f.service.request(client,f.key(),{propertyId:p.id,service:'moveout',scope,locale:'es',quoteId:q.id,requestedStart:'2026-12-12T09:15:00.000Z',termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true}),{code:'INVALID_DATE'});assert.equal(copied,0);
});

test('unconfigured payments preserve request intake without inventing LIVE or TEST customer numbers',async()=>{
 const memory=customerTestDatabase(),store=createFirestoreBookingStore(memory.db),source=setup().guestInput();
 const core=createBookingService({store,origin:'https://unconfigured.example.test',tokenSecret:'synthetic-unconfigured-phase2-server-token',clock:()=>now});
 const made=await core.create(source),record=await store.get(made.bookingId);assert.equal(record.mode,'unconfigured');assert.equal(record.intakeSnapshot.source,'public');assert.equal(record.intakeSnapshot.customer.name,client.name);assert.equal(record.intakeSnapshot.customer.customerNumber,null);assert.equal(record.intakeSnapshot.customer.previousBookings,null);assert.equal([...memory.values.keys()].some(key=>key.startsWith(INTAKE_CUSTOMER_COUNTERS+'/')),false);
});
