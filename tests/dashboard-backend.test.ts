import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createDashboardService,type DashboardActor} from '../server/dashboard-service.ts';
import {createDashboardHandler} from '../server/dashboard.ts';
import {createFirestoreBookingStore,digest} from '../server/booking-store.ts';
import {createBookingService,validateAppointment,BOOKING_TERMS_VERSION} from '../server/booking.ts';
import {DashboardError,bookingDTO,isoStart} from '../server/dashboard-domain.ts';
import {calculatePrice,defaultSelection,PRICING_VERSION} from '../src/booking/pricing.ts';
import {ledgerSummary} from '../src/dashboard/domain.ts';
import {contactEnquiryDTO} from '../server/dashboard-contact.ts';
import {AVAILABILITY_DAY_COLLECTION} from '../server/booking-capacity.ts';

const clone=(v:any)=>structuredClone(v),initial=Date.parse('2026-11-28T10:00:00Z'),requested='2026-12-10T09:00:00.000Z';
const a:DashboardActor={uid:'customerA',email:'a@example.test',name:'Customer A',verified:true,admin:false};
const b:DashboardActor={uid:'customerB',email:'b@example.test',name:'Customer B',verified:true,admin:false};
const admin:DashboardActor={uid:'staffA',email:'kai@krakenpfm.ch',name:'Staff',verified:true,admin:true};
const home={name:'Synthetic home',type:'apartment',street:'Testweg',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'Synthetic fixture only',favoriteService:'moveout'};
/** Faithful serialized Firestore transaction boundary; all external providers below are in-process fakes. */
function database(){
 const values=new Map<string,any>();let tail=Promise.resolve();
 const snap=(key:string)=>({id:key.slice(key.lastIndexOf('/')+1),exists:values.has(key),data:()=>clone(values.get(key)),ref:{key}});
 const query=(name:string,filters:any[]=[],max=10000,order?:string,desc=false):any=>({
  doc:(id:string)=>({key:`${name}/${id}`,get:async()=>snap(`${name}/${id}`)}),
  where:(field:string,op:string,value:any)=>query(name,[...filters,[field,op,value]],max,order,desc),limit:(n:number)=>query(name,filters,n,order,desc),orderBy:(field:string,dir='asc')=>query(name,filters,max,field,dir==='desc'),
  async get(){const field=(row:any,path:string)=>path.split('.').reduce((v,k)=>v?.[k],row);let rows=[...values.keys()].filter(k=>k.startsWith(name+'/')).map(snap).filter(row=>filters.every(([key,op,value])=>op==='=='?field(row.data(),key)===value:field(row.data(),key)<=value));if(order)rows.sort((x,y)=>(field(x.data(),order)-field(y.data(),order))*(desc?-1:1));return{docs:rows.slice(0,max),empty:!rows.length};},
 });
 const db:any={collection:(name:string)=>query(name),runTransaction:(work:any)=>{const run=tail.then(async()=>{const writes:any[]=[];const result=await work({get:async(ref:any)=>ref.key?snap(ref.key):ref.get(),create:(ref:any,value:any)=>writes.push(()=>{assert.equal(values.has(ref.key),false);values.set(ref.key,clone(value));}),set:(ref:any,value:any)=>writes.push(()=>values.set(ref.key,clone(value))),update:(ref:any,value:any)=>writes.push(()=>values.set(ref.key,{...values.get(ref.key),...clone(value)}))});writes.forEach(fn=>fn());return result;});tail=run.catch(()=>{});return run;}};
 return{db,values};
}
function fixture(options:any={}){
 const data=database(),store=createDashboardStore(data.db),bookingStore=createFirestoreBookingStore(data.db);let now=initial,providerPaid=false,refundCents=0,refundVerified=false,unknownRefund=false,unknownCheckout=false;const calls={checkout:0,refund:0,verify:0,verifyRefund:0,emails:[] as any[]};
 const payment={create:async(r:any)=>{calls.checkout++;if(unknownCheckout)throw Error('isolated provider timeout');return{id:42,link:'https://isolated.payrexx.com/checkout'};},verify:async(r:any)=>{calls.verify++;return{status:providerPaid?(options.mode==='test'?'test_paid':'paid'):'pending',transactionId:providerPaid?'77':null};},refund:async(_r:any,amount:number)=>{calls.refund++;refundCents+=amount;if(unknownRefund)throw Error('isolated unknown refund POST');},verifyRefund:async(_r:any,target:number)=>{calls.verifyRefund++;return{verified:refundVerified&&refundCents>=target,refundedCents:refundVerified?refundCents:0,id:'77'};}};
 const send=async(message:any)=>{calls.emails.push(clone(message));if(options.send)return options.send(message);return{id:`10000000-0000-4000-8000-${String(calls.emails.length).padStart(12,'0')}`};};
 if(options.schedule)Object.assign(send,{schedule:options.schedule,cancel:options.cancel,canSchedule:async()=>true});
 const core=createBookingService({store:bookingStore,tokenSecret:'isolated-private-dashboard-token-secret-morethan32',origin:'https://kraken.example',mode:options.mode||'live',payment,sendEmail:send,emailCollectionEnabled:true,paymentNotificationsEnabled:false,sender:'sender@example.test',clock:()=>now,availabilityEnabled:options.availabilityEnabled});
 const service=createDashboardService({store,bookingService:core,bookingStore,origin:'https://kraken.example',mode:options.mode||'live',paymentReady:options.paymentReady!==false,emailReady:options.emailReady!==false,emailReplies:options.emailReplies!==false,allowedCheckoutOrigins:['https://isolated.payrexx.com'],validateAppointment,clock:()=>now,checkHandover:options.checkHandover,availabilityEnabled:options.availabilityEnabled});
 let seq=0;const key=()=>`isolated-key-${++seq}`;
 async function property(actor=a){await service.profile(actor,key(),{name:actor.name,phone:'+41770000000',locale:'es'});return(await service.property(actor,key(),home)).data;}
 async function request(actor=a,serviceId='moveout',scope:any={extras:[],notes:'Synthetic scope'}){const language=options.language||'es',p=await property(actor),q=await service.quote(actor,key(),{propertyId:p.id,service:serviceId,scope,locale:language});const input={propertyId:p.id,service:serviceId,scope,locale:language,quoteId:q.data.id,requestedStart:requested,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true};const result=await service.request(actor,key(),input);return{p,q:q.data,input,result,booking:result.data};}
 async function confirm(id:string,total?:number,start=requested,period?:any){const r=await bookingStore.get(id);return service.admin(admin,id,r.revision,key(),{type:'confirm',confirmedStart:start,totalCents:total??r.quote.totalCents,...(period?{billingPeriod:period}:{})});}
 async function paid(id:string){let r=await bookingStore.get(id);await service.checkout(a,id,r.revision,key());providerPaid=true;await core.reconcile(id);return bookingStore.get(id);}
 return{...data,store,bookingStore,core,service,calls,key,property,request,confirm,paid,setTime:(v:number)=>{now=v;},setPaid:(v:boolean)=>{providerPaid=v;},verifyRefund:()=>{refundVerified=true;},unknownRefund:()=>{unknownRefund=true;},unknownCheckout:()=>{unknownCheckout=true;},get now(){return now;}};
}

test('dashboard creates unambiguous references while read DTOs preserve old reference values and stored snapshots',async()=>{
 const f=fixture({mode:'test'}),{booking}=await f.request();
 assert.match(booking.reference,/^K[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/);
 const saved=await f.bookingStore.get(booking.id);saved.reference='K-2026-_TGJ-DPT';saved.dashboard.propertySnapshot.city='- Zürich';
 const shown=bookingDTO(saved);assert.equal(shown.reference,'K-2026-_TGJ-DPT');assert.equal(shown.propertySnapshot.city,'Zürich');assert.equal(saved.dashboard.propertySnapshot.city,'- Zürich');
 const property=(await f.service.property(a,f.key(),{...home,city:'- Zürich',postalCode:'8004'})).data;assert.equal(property.city,'Zürich');
});

test('real calculator quote, immutable property/scope/terms/language snapshots and canonical UID booking survive later edits',async()=>{
 const f=fixture(),{p,q,booking}=await f.request();assert.equal(q.price.totalCents,calculatePrice({...defaultSelection('endOfTenancy'),rooms:2.5,areaM2:65,bathrooms:1}).totalCents);assert.equal(q.requiresReview,false);const saved=await f.bookingStore.get(booking.id);assert.equal(saved.ownerUid,a.uid);assert.equal(saved.payment.model,'full_prepayment');assert.equal(saved.termsVersion,BOOKING_TERMS_VERSION);assert.equal(saved.dashboard.propertySnapshot.id,p.id);assert.equal(saved.termsAcceptance.language,'es');
 await f.service.property(a,f.key(),{...home,name:'Edited later',rooms:3.5},p.id,1);await f.service.profile(a,f.key(),{name:'Changed',phone:'+41771111111',locale:'de'});await f.service.property(a,f.key(),undefined,p.id,2,true);
 const after=(await f.service.load(a)).bookings[0];assert.deepEqual(after.propertySnapshot,booking.propertySnapshot);assert.deepEqual(after.scopeSnapshot,booking.scopeSnapshot);assert.deepEqual(after.price,booking.price);assert.equal(after.locale,'es');assert.equal(after.terms.version,BOOKING_TERMS_VERSION);assert.deepEqual((await f.bookingStore.get(booking.id)).termsAcceptance,saved.termsAcceptance);
});

test('persistent canonical idempotency replays original result after revisions and rejects changed payload across workers',async()=>{
 const f=fixture(),key='persistent-home-key',first=await f.service.property(a,key,home);await f.service.property(a,f.key(),{...home,name:'Changed'},first.data.id,1);
 const reordered=Object.fromEntries(Object.entries(home).reverse());assert.deepEqual((await f.service.property(a,key,reordered)).data,first.data);await assert.rejects(f.service.property(a,key,{...home,name:'Other'}),{code:'IDEMPOTENCY_MISMATCH'});
 const q=await f.service.quote(a,'persistent-quote-key',{propertyId:first.data.id,service:'moveout',scope:{extras:[],notes:''},locale:'es'});assert.deepEqual((await f.service.quote(a,'persistent-quote-key',{scope:{notes:'',extras:[]},locale:'es',service:'moveout',propertyId:first.data.id})).data,q.data);assert.equal((await f.store.list(C.quotes)).length,1);
});

test('quote expiry, property revision, scope/locale and terms mismatches reject before any canonical booking is written',async()=>{
 const f=fixture(),p=await f.property(),input={propertyId:p.id,service:'moveout',scope:{extras:[],notes:''},locale:'es'},q=(await f.service.quote(a,f.key(),input)).data,request={...input,quoteId:q.id,requestedStart:requested,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true};
 await assert.rejects(f.service.request(a,f.key(),{...request,locale:'de'}),{code:'QUOTE_SCOPE_MISMATCH'});await assert.rejects(f.service.request(a,f.key(),{...request,termsVersion:'v3'}),{code:'TERMS_REQUIRED'});await f.service.property(a,f.key(),{...home,name:'Changed'},p.id,1);await assert.rejects(f.service.request(a,f.key(),request),{code:'PROPERTY_CHANGED'});
 const next=(await f.service.quote(a,f.key(),input)).data;f.setTime(f.now+31*60000);await assert.rejects(f.service.request(a,f.key(),{...request,quoteId:next.id}),{code:'QUOTE_EXPIRED'});assert.equal((await f.store.list(C.bookings)).length,0);
});

test('unknown quantities remain unpriced, real supplied selection is revalidated, and moving always requires review',async()=>{
 const f=fixture(),p=await f.property();for(const service of ['windows','regular','deep','moving']){const q=(await f.service.quote(a,f.key(),{propertyId:p.id,service,scope:{extras:[],notes:''},locale:'es'})).data;assert.equal(q.price.totalCents,null);assert.equal(q.requiresReview,true);}
 const selection={...defaultSelection('regular'),frequency:'once',hours:4,oven:true};const q=(await f.service.quote(a,f.key(),{propertyId:p.id,service:'regular',scope:{extras:['oven'],notes:'',selection},locale:'es'})).data;assert.equal(q.price.totalCents,calculatePrice(selection as any).totalCents);assert.equal(q.requiresReview,false);
 await assert.rejects(f.service.quote(a,f.key(),{propertyId:p.id,service:'regular',scope:{extras:[],notes:'',selection},locale:'es'}),{code:'SCOPE_MISMATCH'});await assert.rejects(f.service.quote(a,f.key(),{propertyId:p.id,service:'windows',scope:{extras:['oven'],notes:''},locale:'es'}),{code:'UNSUPPORTED_EXTRAS'});
});

test('UID isolation has no automatic email adoption and staff sees real guest records read-only for old terms',async()=>{
 const f=fixture(),first=await f.request();await f.property(b);await assert.rejects(f.service.property(b,f.key(),home,first.p.id,1),{code:'NOT_FOUND'});await assert.rejects(f.service.message(b,first.booking.id,f.key(),'other account'),{code:'NOT_FOUND'});await assert.rejects(f.service.checkout(b,first.booking.id,1,f.key()),{code:'NOT_FOUND'});
 const selection=defaultSelection('endOfTenancy'),guest=await f.core.create({selection,customer:{name:a.name,email:a.email,phone:'+41770000000',address:'Guestweg 1',postalCode:'8203',city:'Schaffhausen'},requestedDate:'2026-12-10',requestedTime:'10:00',language:'es',notes:'Synthetic guest',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,acceptedTotalCents:calculatePrice(selection).totalCents,idempotencyKey:'isolated-guest-key'});
 assert.equal((await f.service.load(a)).bookings.length,1);assert.equal((await f.service.load(b)).bookings.length,0);assert.equal((await f.service.load(admin)).bookings.length,2);const old=await f.bookingStore.get(guest.bookingId);old.termsVersion='kraken-agb-2026-11-26-v2';await f.bookingStore.mutate(guest.bookingId,()=>old);assert.equal((await f.service.load(admin)).bookings.find(x=>x.id===guest.bookingId).legacy,true);await assert.rejects(f.service.admin(admin,guest.bookingId,old.revision,f.key(),{type:'cancel',reason:'Synthetic cleanup'}),{code:'LEGACY_BOOKING_READ_ONLY'});
});

test('price/date proposal requires explicit owner acceptance and cannot be accepted by staff reconfirmation',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id,60000,'2026-12-11T09:00:00.000Z');let r=await f.bookingStore.get(booking.id);assert.equal(bookingDTO(r).status,'date_proposed');assert.equal(f.core.canCheckout(r),false);await assert.rejects(f.service.checkout(a,booking.id,r.revision,f.key()),{code:'PAYMENT_NOT_ALLOWED'});await assert.rejects(f.service.accept(b,booking.id,r.revision,f.key()),{code:'NOT_FOUND'});
 await f.confirm(booking.id,60000,'2026-12-11T09:00:00.000Z');r=await f.bookingStore.get(booking.id);assert.equal(r.dashboard.requiresCustomerAcceptance,true);await assert.rejects(f.core.confirmAppointment(booking.id,{operatorId:admin.uid}),{code:'DASHBOARD_ACTION_REQUIRED'});
 const key='accept-owner-proposal';await f.service.accept(a,booking.id,r.revision,key);await f.service.accept(a,booking.id,r.revision,key);r=await f.bookingStore.get(booking.id);assert.equal(r.dashboard.requiresCustomerAcceptance,false);assert.equal(r.dashboard.acceptedBy,a.uid);assert.equal(r.dashboard.price.totalCents,booking.price.totalCents);assert.equal(r.dashboard.confirmedPrice.totalCents,60000);assert.equal(r.payment.amountDueNowCents,60000);assert.equal(r.scheduling.date,'2026-12-11');assert.equal(f.core.canCheckout(r),true);
});

test('a manually blocked date rejects new confirmations, proposals and acceptance of an earlier proposal', async () => {
 const f=fixture({availabilityEnabled:true}),{booking}=await f.request();
 const dayKey=AVAILABILITY_DAY_COLLECTION+'/live_2026-12-10';
 const setBlocked=(blocked:boolean)=>f.values.set(dayKey,{blocked,slots:[]});
 const proposal={type:'propose_date',proposedStart:requested,message:'Synthetic alternative'};
 const dayBlocked={code:'AVAILABILITY_DAY_BLOCKED',status:409};
 setBlocked(true);
 await assert.rejects(f.confirm(booking.id),dayBlocked);
 await assert.rejects(f.service.admin(admin,booking.id,1,f.key(),proposal),dayBlocked);
 const selection=defaultSelection('endOfTenancy');
 const guest=await f.core.create({selection,customer:{name:a.name,email:a.email,phone:'+41770000000',address:'Guestweg 1',postalCode:'8203',city:'Schaffhausen'},requestedDate:'2026-12-10',requestedTime:'10:00',language:'es',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,acceptedTotalCents:calculatePrice(selection).totalCents,idempotencyKey:'isolated-blocked-guest-key'});
 await assert.rejects(f.core.confirmAppointment(guest.bookingId,{operatorId:admin.uid}),dayBlocked);
 setBlocked(false);
 await f.service.admin(admin,booking.id,1,f.key(),proposal);
 const pending=await f.bookingStore.get(booking.id);
 setBlocked(true);
 await assert.rejects(f.service.accept(a,booking.id,pending.revision,f.key()),dayBlocked);
 assert.deepEqual(await f.bookingStore.get(booking.id),pending);
 setBlocked(false);
 await f.service.accept(a,booking.id,pending.revision,f.key());
 const confirmed=await f.bookingStore.get(booking.id);
 assert.equal(confirmed.status,'confirmed');
 setBlocked(true);
 assert.deepEqual(await f.bookingStore.get(booking.id),confirmed);
});

test('checkout uses confirmed full cents, remains idempotent and provider verification alone records captured money',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id);const key='full-checkout-key',checkout=await f.service.checkout(a,booking.id,r.revision,key);assert.equal(checkout.url,'https://isolated.payrexx.com/checkout');assert.deepEqual(await f.service.checkout(a,booking.id,r.revision,key),checkout);assert.equal(f.calls.checkout,1);r=await f.bookingStore.get(booking.id);assert.equal(r.payment.amountPaidCents,0);assert.equal(bookingDTO(r).paymentStatus,'awaiting_payment');
 await f.service.checkout(a,booking.id,r.revision,f.key());assert.equal(f.calls.checkout,1,'a fresh UI intent may only reopen the same existing gateway');f.setPaid(true);await f.core.reconcile(booking.id);await f.core.reconcile(booking.id);r=await f.bookingStore.get(booking.id);assert.equal(r.payment.amountPaidCents,r.payment.totalDueCents);assert.equal(bookingDTO(r).paymentStatus,'paid');assert.equal(f.calls.emails.filter(m=>m.templateId==='payment_received').length,1);
});

test('unknown checkout cannot become a second POST and appears as processing rather than a fabricated payment',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);f.unknownCheckout();const r=await f.bookingStore.get(booking.id),key='unknown-checkout-key';assert.equal((await f.service.checkout(a,booking.id,r.revision,key)).url,null);assert.equal((await f.service.checkout(a,booking.id,r.revision,key)).url,null);const current=await f.bookingStore.get(booking.id);assert.equal(bookingDTO(current).paymentStatus,'processing');await assert.rejects(f.service.checkout(a,booking.id,current.revision,f.key()),{code:'PAYMENT_NOT_ALLOWED'});assert.equal(f.calls.checkout,1);assert.equal(current.payment.amountPaidCents,0);
});

test('start and completion require actual full payment, a recorded start, and retain original price independently of execution hours',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id);await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'start'}),{code:'START_NOT_ALLOWED'});await f.paid(booking.id);r=await f.bookingStore.get(booking.id);await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'complete',actualHours:3,note:'Done'}),{code:'COMPLETE_NOT_ALLOWED'});
 await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'start'});r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'complete',actualHours:3.25,note:'Synthetic completion'});const saved=await f.bookingStore.get(booking.id);assert.equal(bookingDTO(saved).status,'completed');assert.equal(saved.dashboardExecution.actualHours,3.25);assert.deepEqual(saved.dashboard.price,booking.price);assert.equal(saved.quote.totalCents,booking.price.totalCents);
});

test('monthly confirmation uses explicit period/full total and never infers a four-week amount',async()=>{
 const f=fixture(),selection={...defaultSelection('regular'),hours:4},x=await f.request(a,'regular',{extras:[],notes:'',selection});assert.equal(x.booking.price.totalCents,16000);assert.equal(x.booking.billingMode,'monthly');await assert.rejects(f.confirm(x.booking.id,80000),{code:'BILLING_PERIOD_REQUIRED'});await f.confirm(x.booking.id,80000,requested,{start:'2026-12-01',end:'2026-12-31',visits:5});let r=await f.bookingStore.get(x.booking.id);assert.equal(r.dashboard.requiresCustomerAcceptance,true);await f.service.accept(a,x.booking.id,r.revision,f.key());r=await f.bookingStore.get(x.booking.id);assert.equal(r.payment.totalDueCents,80000);assert.equal(r.payment.billingPeriod.visits,5);assert.equal(r.dashboard.price.totalCents,16000);assert.equal(r.dashboard.confirmedPrice.totalCents,80000);
});

test('a regular request without an agreed frequency stays unpriced and cannot invent monthly billing',async()=>{
 const f=fixture(),x=await f.request(a,'regular',{extras:[],notes:'Please review the scope'});
 assert.equal(x.booking.price.totalCents,null);assert.equal(x.booking.billingMode,'single_visit');
 const stored=await f.bookingStore.get(x.booking.id);assert.equal(stored.selection.frequency,undefined);assert.equal(stored.payment.totalDueCents,null);assert.equal(f.core.canCheckout(stored),false);
});

test('all insufficient cleaning scopes can persist review requests and localized outbox without guessed commercial quantities',async()=>{
 for(const service of ['regular','deep','windows','moving']){const f=fixture(),x=await f.request(a,service,{extras:[],notes:'Scope requires review'});assert.equal(x.booking.price.totalCents,null);assert.equal(x.booking.status,'requested');await f.service.after(x.result.effect);const jobs=await f.bookingStore.listMailForBooking(x.booking.id);assert.equal(jobs.length,1);assert.equal(jobs[0].status,'sent',service+' review message is accepted by the isolated provider');assert.equal(jobs[0].notification.languageSnapshot.language,'es');if(service==='regular')assert.equal(jobs[0].notification.renderData.frequency,undefined);}
});

test('refund request reserves one contractual amount, stays processing before provider proof and reconciles without duplicate POST',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);f.setTime(Date.parse(requested)-24*3600000);let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'cancel',reason:'Synthetic cancellation'});r=await f.bookingStore.get(booking.id);await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'request_refund',amountCents:28001,reason:'Cancellation tier'}),{code:'INVALID_REFUND_AMOUNT'});
 const key='contractual-refund-key',result=await f.service.admin(admin,booking.id,r.revision,key,{type:'request_refund',amountCents:28000,reason:'Cancellation tier'});assert.equal(f.calls.refund,0);assert.equal(bookingDTO(await f.bookingStore.get(booking.id)).refundStatus,'processing');assert.deepEqual((await f.service.admin(admin,booking.id,r.revision,key,{type:'request_refund',amountCents:28000,reason:'Cancellation tier'})).effect,result.effect);
 const current=await f.bookingStore.get(booking.id);await assert.rejects(f.service.admin(admin,booking.id,current.revision,f.key(),{type:'request_refund',amountCents:1,reason:'Another refund'}),{code:'REFUND_IN_PROGRESS'});await f.service.dispatchEffect(result.effect.id);assert.equal(f.calls.refund,1);assert.equal((await f.bookingStore.get(booking.id)).payment.refundedCents,0);f.verifyRefund();await f.service.dispatchEffect(result.effect.id);await f.service.dispatchEffect(result.effect.id);const saved=await f.bookingStore.get(booking.id);assert.equal(saved.payment.refundedCents,28000);assert.equal(bookingDTO(saved).refundStatus,'partial');assert.equal(f.calls.refund,1);
});

test('different administrative actions on the same revision cannot both win',async()=>{
 const f=fixture(),{booking}=await f.request();const results=await Promise.allSettled([f.service.admin(admin,booking.id,1,f.key(),{type:'confirm',confirmedStart:requested,totalCents:56000}),f.service.admin(admin,booking.id,1,f.key(),{type:'cancel',reason:'Synthetic conflict'})]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((results.find(r=>r.status==='rejected') as any).reason.code,'REVISION_CONFLICT');
});

test('messages persist frozen locale; real staff reply uses immutable outbox and unknown provider delivery cannot be retried',async()=>{
 const f=fixture({send:async()=>{throw Error('isolated uncertain provider acceptance');}}),{booking}=await f.request();await f.service.profile(a,f.key(),{name:a.name,phone:'+41770000000',locale:'de'});await f.service.message(a,booking.id,'customer-message-key','<script>text only</script>');const reply=await f.service.message(admin,booking.id,'staff-message-key','Respuesta real de prueba');await f.service.after(reply.effect);
 const data=await f.service.load(a),customer=data.messages.find(m=>m.author==='customer'),staff=data.messages.find(m=>m.author==='admin');assert.equal(customer.locale,'es');assert.equal(customer.delivery,'queued');assert.equal(customer.text,'<script>text only</script>');assert.equal(staff.locale,'es');assert.equal(staff.delivery,'unknown');assert.equal(f.calls.emails.length,1);let r=await f.bookingStore.get(booking.id);await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'retry_message',messageId:staff.id}),{code:'EMAIL_OUTCOME_UNKNOWN'});assert.equal(f.calls.emails.length,1);
});

test('safe system email retry preserves the exact prepared recipient and provider key; missing email capability stays draft',async()=>{
 let rejected=true;const f=fixture({send:async()=>{if(rejected){rejected=false;throw Object.assign(Error('isolated rejection'),{code:'EMAIL_PROVIDER_REJECTED',definitelyNotSent:true,providerStatus:403,providerName:'restricted_api_key'});}return{id:'accepted'};}}),{booking,result}=await f.request();await f.service.after(result.effect);const failed=(await f.service.load(admin)).messages.find(m=>m.author==='system');assert.equal(failed.delivery,'failed');const r=await f.bookingStore.get(booking.id),retry=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'retry_message',messageId:failed.id});await f.service.after(retry.effect);assert.equal(f.calls.emails.length,2);assert.deepEqual(f.calls.emails[0],f.calls.emails[1]);assert.equal((await f.service.load(admin)).messages.find(m=>m.id===failed.id).delivery,'sent');
 const disabled=fixture({emailReplies:false}),other=await disabled.request();const message=await disabled.service.message(admin,other.booking.id,disabled.key(),'Saved panel reply');assert.equal(message.effect,null);assert.equal((await disabled.service.load(a)).messages.find(m=>m.author==='admin').delivery,'draft');assert.equal(disabled.calls.emails.length,0);
});

test('ledger excludes server test records and only sums verified captures/refunds',async()=>{
 const f=fixture({mode:'test'}),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);const rows=(await f.service.load(admin)).bookings;assert.equal(rows[0].isTest,true);assert.equal(ledgerSummary(rows).capturedCents,0);assert.equal(ledgerSummary(rows).excludedTestCount,1);assert.equal(f.calls.checkout,1);
});

async function invoke(handler:any,path:string,{method='GET',body={},headers={}}:any={}){const normalized:any=Object.fromEntries(Object.entries({Authorization:'Bearer synthetic.firebase.token.long-enough',Origin:'https://kraken.example','Content-Type':'application/json','Idempotency-Key':'isolated-handler-key',...headers}).map(([k,v])=>[k.toLowerCase(),v]));const res:any={statusCode:200,headers:{},set(v:any){Object.assign(this.headers,v);return this;},status(v:number){this.statusCode=v;return this;},json(v:any){this.body=v;return this;}};await handler({path,method,body,get:(k:string)=>normalized[k.toLowerCase()],is:()=>normalized['content-type']==='application/json'},res,()=>{throw Error('Unexpected route fallthrough');});return res;}

test('HTTP request acknowledgement is dispatched immediately and a retried browser intent sends only one email',async()=>{
 const f=fixture(),p=await f.property(),scope={extras:[],notes:'Synthetic email workflow only'},q=await f.service.quote(a,f.key(),{propertyId:p.id,service:'moveout',scope,locale:'es'});
 const input={propertyId:p.id,service:'moveout',scope,locale:'es',quoteId:q.data.id,requestedStart:requested,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true};
 const handler=createDashboardHandler({getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:async()=>({uid:a.uid,email:a.email,name:a.name,email_verified:true})}),validCapture:()=>true,clock:()=>initial});
 const first=await invoke(handler,'/api/kraken-dashboard/bookings',{method:'POST',body:input}),replay=await invoke(handler,'/api/kraken-dashboard/bookings',{method:'POST',body:input});
 assert.equal(first.statusCode,200);assert.deepEqual(replay.body,first.body);assert.equal(f.calls.emails.length,1);assert.equal(f.calls.emails[0].templateId,'request_received');assert.equal(f.calls.emails[0].to,a.email);assert.equal(f.calls.emails[0].language,'es');
 const jobs=await f.bookingStore.listMailForBooking(first.body.data.id);assert.equal(jobs.length,1);assert.equal(jobs[0].status,'sent');assert.equal(f.calls.checkout,0);assert.equal(f.calls.refund,0);
});

test('date proposals send the proposed date and amount once without confirming or charging it',async()=>{
 const f=fixture(),{booking}=await f.request(),key='proposal-email-intent',action={type:'propose_date',proposedStart:'2026-12-11T10:00:00.000Z',message:'Synthetic alternative'};
 const proposal=await f.service.admin(admin,booking.id,1,key,action);await f.service.after(proposal.effect);await f.service.after((await f.service.admin(admin,booking.id,1,key,action)).effect);
 const emails=f.calls.emails.filter(m=>m.templateId==='reschedule_proposed');assert.equal(emails.length,1);assert.equal(emails[0].language,'es');assert.match(emails[0].text,/11/);const job=(await f.bookingStore.listMailForBooking(booking.id)).find(j=>j.notification.templateId==='reschedule_proposed');assert.equal(job.notification.renderData.appointment.start,action.proposedStart);assert.equal(job.notification.renderData.appointment.status,'proposed');assert.equal(job.notification.renderData.pricing.totalRappen,booking.price.totalCents);
 const record=await f.bookingStore.get(booking.id);assert.equal(record.dashboard.requiresCustomerAcceptance,true);assert.equal(record.scheduling.status,'requested');assert.equal(record.payment.amountPaidCents,0);assert.equal(f.calls.checkout,0);assert.equal(f.calls.refund,0);
});

test('a newer same-date price proposal cancels the old unsent email instead of asking the customer to accept stale terms',async()=>{
 const f=fixture(),{booking}=await f.request(),first=await f.service.admin(admin,booking.id,1,f.key(),{type:'confirm',confirmedStart:requested,totalCents:60000});let r=await f.bookingStore.get(booking.id);const second=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'confirm',confirmedStart:requested,totalCents:65000});await f.service.after(first.effect);assert.equal((await f.bookingStore.getMail(first.effect.jobId)).status,'cancelled');assert.equal(f.calls.emails.length,0);await f.service.after(second.effect);assert.equal(f.calls.emails.filter(m=>m.templateId==='reschedule_proposed').length,1);const job=await f.bookingStore.getMail(second.effect.jobId);assert.equal(job.notification.renderData.pricing.totalRappen,65000);r=await f.bookingStore.get(booking.id);assert.equal(r.dashboard.requiresCustomerAcceptance,true);assert.equal(r.payment.amountPaidCents,0);
});

test('accepted proposals are not re-sent later and a definitive provider failure can retry the still-current proposal',async()=>{
 const f=fixture(),{booking}=await f.request(),proposal=await f.service.admin(admin,booking.id,1,f.key(),{type:'confirm',confirmedStart:requested,totalCents:60000});let r=await f.bookingStore.get(booking.id);await f.service.accept(a,booking.id,r.revision,f.key());await f.service.after(proposal.effect);assert.equal((await f.bookingStore.getMail(proposal.effect.jobId)).status,'cancelled');assert.equal(f.calls.emails.length,0);
 let reject=true;const g=fixture({send:async()=>{if(reject){reject=false;throw Object.assign(Error('isolated rejection'),{code:'EMAIL_PROVIDER_REJECTED',definitelyNotSent:true,providerStatus:403,providerName:'restricted_api_key'});}return{id:'accepted'};}}),other=await g.request(),current=await g.service.admin(admin,other.booking.id,1,g.key(),{type:'confirm',confirmedStart:requested,totalCents:60000});await g.service.after(current.effect);r=await g.bookingStore.get(other.booking.id);const retry=await g.service.admin(admin,other.booking.id,r.revision,g.key(),{type:'retry_message',messageId:`mail:${current.effect.jobId}`});await g.service.after(retry.effect);assert.equal((await g.bookingStore.getMail(current.effect.jobId)).status,'sent');assert.equal(g.calls.emails.length,2);assert.deepEqual(g.calls.emails[0],g.calls.emails[1]);
});

test('cancellation email dispatch does not wait for the daily job or depend on reminder cancellation succeeding',async()=>{
 const f=fixture(),{booking}=await f.request(),before=await f.bookingStore.get(booking.id),cancel=await f.service.admin(admin,booking.id,1,'cancel-email-intent',{type:'cancel',reason:'Synthetic cancellation'});
 f.core.cancelPaymentReminders=async()=>{throw new Error('isolated reminder-provider failure');};
 await assert.rejects(f.service.after(cancel.effect),/isolated reminder-provider failure/);await assert.rejects(f.service.after(cancel.effect),/isolated reminder-provider failure/);
 const emails=f.calls.emails.filter(m=>m.templateId==='cancellation_confirmed');assert.equal(emails.length,1);assert.equal(emails[0].language,'es');const after=await f.bookingStore.get(booking.id);assert.equal(after.status,'cancelled');assert.deepEqual(after.payment,before.payment);assert.equal(f.calls.refund,0);
});

test('recorded service completion sends its summary once without inventing a financial settlement',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);let record=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,record.revision,f.key(),{type:'start'});record=await f.bookingStore.get(booking.id);const agreedPayment=clone(record.payment),result=await f.service.admin(admin,booking.id,record.revision,'completed-email-intent',{type:'complete',actualHours:3.5,note:'Synthetic completion'});
 await f.service.after(result.effect);await f.service.after(result.effect);const emails=f.calls.emails.filter(m=>m.templateId==='service_completed');assert.equal(emails.length,1);assert.equal(emails[0].language,'es');record=await f.bookingStore.get(booking.id);assert.equal(record.status,'completed');assert.deepEqual(record.payment,agreedPayment);assert.equal(record.workSettlement,undefined);assert.equal(f.calls.refund,0);
});

test('a completion email cannot be sent when the current service record is no longer completed',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'start'});r=await f.bookingStore.get(booking.id);const completed=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'complete',actualHours:3,note:'Synthetic completion'});await f.bookingStore.mutate(booking.id,row=>({...row,status:'in_progress',scheduling:{...row.scheduling,status:'confirmed'}}));await f.service.after(completed.effect);assert.equal((await f.bookingStore.getMail(completed.effect.jobId)).status,'cancelled');assert.equal(f.calls.emails.filter(m=>m.templateId==='service_completed').length,0);
});

test('customer messages receive one acknowledgement in the saved language and no email is claimed when disabled',async()=>{
 const f=fixture(),{booking}=await f.request(),key='customer-ack-intent',body='Synthetic customer question';const first=await f.service.message(a,booking.id,key,body);await f.service.after(first.effect);await f.service.after((await f.service.message(a,booking.id,key,body)).effect);const emails=f.calls.emails.filter(m=>m.templateId==='support_received');assert.equal(emails.length,1);assert.equal(emails[0].to,a.email);assert.equal(emails[0].language,'es');assert.equal((await f.service.load(a)).messages.find(m=>m.author==='customer').delivery,'sent');
 const g=fixture({emailReady:false}),other=await g.request(),disabled=await g.service.message(a,other.booking.id,g.key(),body);assert.equal(disabled.effect,null);assert.equal((await g.service.load(a)).messages.find(m=>m.author==='customer').delivery,'draft');assert.equal(g.calls.emails.length,0);
});

test('request, proposal, customer acknowledgement, cancellation and completion render in all six saved customer languages',async()=>{
 for(const language of ['de','en','es','pt','it','fr']){
  const f=fixture({language}),x=await f.request();await f.service.after(x.result.effect);await f.service.after((await f.service.message(a,x.booking.id,f.key(),'Synthetic customer enquiry')).effect);
  const proposal=await f.service.admin(admin,x.booking.id,1,f.key(),{type:'propose_date',proposedStart:'2026-12-11T09:00:00.000Z',message:'Synthetic proposed date'});await f.service.after(proposal.effect);let r=await f.bookingStore.get(x.booking.id);await f.service.after((await f.service.admin(admin,x.booking.id,r.revision,f.key(),{type:'cancel',reason:'Synthetic cancellation'})).effect);
  for(const template of ['request_received','support_received','reschedule_proposed','cancellation_confirmed']){const message=f.calls.emails.find(m=>m.templateId===template);assert.ok(message,`${language}: ${template}`);assert.equal(message.language,language);assert.equal(message.headers['Content-Language'],language);assert.doesNotMatch(message.text,/\{\{/);}
  const g=fixture({language}),y=await g.request();await g.confirm(y.booking.id);await g.paid(y.booking.id);r=await g.bookingStore.get(y.booking.id);await g.service.admin(admin,y.booking.id,r.revision,g.key(),{type:'start'});r=await g.bookingStore.get(y.booking.id);await g.service.after((await g.service.admin(admin,y.booking.id,r.revision,g.key(),{type:'complete',actualHours:3,note:'Synthetic completion'})).effect);assert.equal(g.calls.emails.find(m=>m.templateId==='service_completed')?.language,language);
 }
});

test('handler verifies revoked tokens, UID/staff authority, exact Origin/capture and If-Match; unverified profile-only exception is bounded',async()=>{
 const f=fixture();let claims:any={uid:a.uid,email:a.email,name:a.name,email_verified:true},capture=true,checks=0;const handler=createDashboardHandler({getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:async(_token:string,revoked:boolean)=>{checks++;assert.equal(revoked,true);return claims;}}),validCapture:()=>capture,clock:()=>initial});
 const path='/api/kraken-dashboard';assert.equal((await invoke(handler,path+'/dashboard',{headers:{Authorization:''}})).statusCode,401);assert.equal(checks,0);claims.email_verified=false;assert.equal((await invoke(handler,path+'/dashboard')).body.error.code,'EMAIL_VERIFICATION_REQUIRED');assert.equal((await invoke(handler,path+'/profile',{method:'PATCH',body:{input:{name:a.name,phone:'',locale:'es'}}})).statusCode,200);assert.equal((await invoke(handler,path+'/profile',{method:'PATCH',headers:{'Idempotency-Key':'other-handler-key'},body:{input:{name:a.name,phone:'',locale:'es',admin:true}}})).statusCode,400);claims.email_verified=true;
 for(const origin of [undefined,'null','https://attacker.example'])assert.equal((await invoke(handler,path+'/properties',{method:'POST',body:{input:home},headers:{Origin:origin}})).statusCode,403);capture=false;assert.equal((await invoke(handler,path+'/properties',{method:'POST',body:{input:home}})).statusCode,403);capture=true;
 const created=await invoke(handler,path+'/properties',{method:'POST',body:{input:home}});assert.equal(created.statusCode,200);assert.equal(created.body.data.ownerId,a.uid);const edit=await invoke(handler,path+'/properties/'+created.body.data.id,{method:'PATCH',body:{input:home,expectedRevision:1},headers:{'If-Match':'"2"','Idempotency-Key':'edit-handler-key'}});assert.equal(edit.statusCode,412);
 const adminAttempt=await invoke(handler,path+'/admin/bookings/not-owned/actions',{method:'POST',body:{action:{type:'cancel',reason:'No rights'},expectedRevision:1},headers:{'If-Match':'"1"','X-Role':'admin'}});assert.equal(adminAttempt.statusCode,403);assert.equal(created.headers['Cache-Control'],'private, no-store');assert.doesNotMatch(JSON.stringify((await invoke(handler,path+'/dashboard')).body),/firebase.token|private-dashboard-token-secret/);
});

test('invalid calendar dates and silently shifted local instants are rejected',()=>{
 assert.throws(()=>isoStart('2027-02-30T09:00:00Z',initial,validateAppointment),{code:'INVALID_DATE'});assert.throws(()=>isoStart('2026-12-10T09:00:30Z',initial,validateAppointment),{code:'INVALID_DATE'});assert.throws(()=>isoStart('2026-12-10T10:00:00',initial,validateAppointment),{code:'INVALID_DATE'});assert.equal(isoStart(requested,initial,validateAppointment).time,'10:00');
});

test('reverting to the originally requested price/date still requires acceptance after a newer proposal was accepted',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id,60000,'2026-12-11T09:00:00.000Z');let r=await f.bookingStore.get(booking.id);await f.service.accept(a,booking.id,r.revision,f.key());await f.confirm(booking.id,56000,requested);r=await f.bookingStore.get(booking.id);assert.equal(r.dashboard.requiresCustomerAcceptance,true);assert.equal(bookingDTO(r).confirmedStart,'2026-12-11T09:00:00.000Z');assert.equal(bookingDTO(r).proposedStart,requested);assert.equal(f.core.canCheckout(r),false);
 await assert.rejects(f.core.checkout(booking.id,f.core.token(booking.id),{termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,acceptedQuoteRevision:r.quoteRevision,acceptedTotalDueCents:r.payment.totalDueCents,language:'es'}),{code:'CHECKOUT_NOT_AVAILABLE'});assert.equal(f.calls.checkout,0);
});

test('request replay returns its durable original result after its appointment and quote expire',async()=>{
 const f=fixture(),p=await f.property(),scope={extras:[],notes:''},q=(await f.service.quote(a,f.key(),{propertyId:p.id,service:'moveout',scope,locale:'es'})).data,input={propertyId:p.id,service:'moveout',scope,locale:'es',quoteId:q.id,requestedStart:requested,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true},key='request-replay-after-date';const first=await f.service.request(a,key,input);f.setTime(Date.parse(requested)+86400000);assert.deepEqual((await f.service.request(a,key,input)).data,first.data);assert.equal((await f.store.list(C.bookings)).length,1);
});

test('dashboard language remains immutable through the legacy language API and the recorded snapshot wins raw record changes',async()=>{
 const f=fixture(),{booking}=await f.request();await assert.rejects(f.core.changeEmailLanguage(booking.id,f.core.token(booking.id),{language:'de'}),{code:'DASHBOARD_LANGUAGE_FROZEN'});await f.bookingStore.mutate(booking.id,r=>({...r,language:'de'}));assert.equal((await f.service.load(a)).bookings[0].locale,'es');
});

test('completion hours alone never alter agreed price or create refundable credit; an existing reviewed settlement remains bounded',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'start'});r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'complete',actualHours:3,note:'Fixed-price completion'});r=await f.bookingStore.get(booking.id);await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'request_refund',amountCents:1,reason:'Not a reviewed entitlement'}),{code:'INVALID_REFUND_AMOUNT'});assert.equal(f.calls.refund,0);
 const g=fixture(),selection={...defaultSelection('regular'),frequency:'once',hours:4},x=await g.request(a,'regular',{extras:[],notes:'Actual quoted hourly work',selection});await g.confirm(x.booking.id);await g.paid(x.booking.id);r=await g.bookingStore.get(x.booking.id);await g.service.admin(admin,x.booking.id,r.revision,g.key(),{type:'start'});r=await g.bookingStore.get(x.booking.id);await g.service.admin(admin,x.booking.id,r.revision,g.key(),{type:'complete',actualHours:1,note:'Shorter actual work'});r=await g.bookingStore.get(x.booking.id);assert.equal(r.workSettlement,undefined);assert.equal(r.payment.outstandingCents,0);assert.equal(bookingDTO(r).refundableAllowanceCents,0);assert.equal(r.quote.totalCents,17600);await assert.rejects(g.service.admin(admin,x.booking.id,r.revision,g.key(),{type:'request_refund',amountCents:1,reason:'Hours alone are not financial approval'}),{code:'INVALID_REFUND_AMOUNT'});r=await g.bookingStore.mutate(x.booking.id,row=>({...row,workSettlement:{finalTotalCents:11000,refundDueCents:6600,settledAt:g.now,settledBy:admin.uid}}));assert.equal(bookingDTO(r).refundableAllowanceCents,6600);const refund=await g.service.admin(admin,x.booking.id,r.revision,g.key(),{type:'request_refund',amountCents:6600,reason:'Actual duration bounded by minimum'});assert.equal(refund.effect.kind,'refund');assert.equal(g.calls.refund,0);
});

test('an old refund reconciler cannot overwrite a newer operation reservation or downgrade a verified state',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'cancel',reason:'Synthetic early cancellation'});r=await f.bookingStore.get(booking.id);const result=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'request_refund',amountCents:1000,reason:'First partial refund'});await f.service.dispatchEffect(result.effect.id);
 const original=f.core.refund.bind(f.core);let release!:(v:any)=>void,entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});f.core.refund=async()=>{entered();return new Promise(resolve=>{release=resolve;});};const pending=f.service.dispatchEffect(result.effect.id);await started;
 const before=await f.bookingStore.get(booking.id),newRequest={id:'new-refund-operation',effectAttempt:'new-attempt',status:'processing',amountCents:2000,maximumCents:55000,requestedBy:admin.uid};await f.bookingStore.mutate(booking.id,row=>({...row,dashboard:{...row.dashboard,refundRequest:newRequest}}));release({...before,payment:{...before.payment,refunds:[{idempotencyKey:result.effect.id,status:'verified'}]}});await pending;assert.deepEqual((await f.bookingStore.get(booking.id)).dashboard.refundRequest,newRequest);f.core.refund=original;
});


test('monthly date-only proposals retain the accepted period and reject dates outside it; unpriced scope cannot be accepted',async()=>{
 const f=fixture(),selection={...defaultSelection('regular'),hours:4},x=await f.request(a,'regular',{extras:[],notes:'',selection}),period={start:'2026-12-01',end:'2026-12-31',visits:5};await f.confirm(x.booking.id,80000,requested,period);let r=await f.bookingStore.get(x.booking.id);await f.service.accept(a,x.booking.id,r.revision,f.key());r=await f.bookingStore.get(x.booking.id);await f.service.admin(admin,x.booking.id,r.revision,f.key(),{type:'propose_date',proposedStart:'2026-12-11T09:00:00.000Z',message:'Reviewed alternative date'});r=await f.bookingStore.get(x.booking.id);assert.deepEqual(r.dashboard.proposal.billingPeriod,period);await f.service.accept(a,x.booking.id,r.revision,f.key());r=await f.bookingStore.get(x.booking.id);assert.equal(r.scheduling.date,'2026-12-11');await assert.rejects(f.service.admin(admin,x.booking.id,r.revision,f.key(),{type:'propose_date',proposedStart:'2027-01-05T09:00:00.000Z',message:'Requires a new explicit period'}),{code:'BILLING_PERIOD_REQUIRED'});
 const g=fixture(),y=await g.request(a,'moving');await g.service.admin(admin,y.booking.id,1,g.key(),{type:'propose_date',proposedStart:'2026-12-11T09:00:00.000Z',message:'Date without final scope or price'});const unpriced=await g.bookingStore.get(y.booking.id);assert.equal(unpriced.dashboard.proposal.totalCents,null);await assert.rejects(g.service.accept(a,y.booking.id,unpriced.revision,g.key()),{code:'PROPOSAL_NOT_READY'});assert.equal(g.calls.checkout,0);
});

test('recording longer actual work preserves full paid agreement without creating a hidden extra invoice',async()=>{
 const f=fixture(),selection={...defaultSelection('regular'),frequency:'once',hours:4},x=await f.request(a,'regular',{extras:[],notes:'',selection});await f.confirm(x.booking.id);await f.paid(x.booking.id);let r=await f.bookingStore.get(x.booking.id);const payment=clone(r.payment),quote=clone(r.quote);await f.service.admin(admin,x.booking.id,r.revision,f.key(),{type:'start'});r=await f.bookingStore.get(x.booking.id);await f.service.admin(admin,x.booking.id,r.revision,f.key(),{type:'complete',actualHours:6,note:'Execution record only'});r=await f.bookingStore.get(x.booking.id);assert.deepEqual(r.payment,payment);assert.deepEqual(r.quote,quote);assert.equal(r.workSettlement,undefined);assert.equal(r.dashboardExecution.actualHours,6);assert.equal(bookingDTO(r).paymentStatus,'paid');assert.equal(bookingDTO(r).refundableAllowanceCents,0);
});

test('unknown refund POST is reconciled by the same durable operation and never sent twice',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'cancel',reason:'Synthetic early cancellation'});r=await f.bookingStore.get(booking.id);const allowance=bookingDTO(r).refundableAllowanceCents;assert.equal(allowance,r.payment.amountPaidCents);const refund=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'request_refund',amountCents:1000,reason:'Reviewed first partial refund'});f.unknownRefund();await f.service.dispatchEffect(refund.effect.id);r=await f.bookingStore.get(booking.id);assert.equal(r.payment.refundedCents,0);assert.equal(bookingDTO(r).refundableAllowanceCents,0);await f.service.dispatchEffect(refund.effect.id);assert.equal(f.calls.refund,1);f.verifyRefund();await f.service.dispatchEffect(refund.effect.id);r=await f.bookingStore.get(booking.id);assert.equal(r.payment.refundedCents,1000);assert.equal(f.calls.refund,1);assert.equal(bookingDTO(r).refundableAllowanceCents,allowance-1000);
});


test('reconfirming cancels only stale scheduled reminders and delayed proposal cleanup cannot cancel the new accepted reminder',async()=>{
 const scheduled:any[]=[],cancelled:any[]=[];const f=fixture({schedule:async(message:any,scheduledAt:string)=>{const id=`10000000-0000-4000-8000-${String(scheduled.length+1).padStart(12,'0')}`;scheduled.push({id,message,scheduledAt});return{id,scheduledAt};},cancel:async(id:string)=>{cancelled.push(id);return{id};}}),{booking}=await f.request();f.setTime(Date.parse('2026-12-06T10:00:00Z'));const first=await f.confirm(booking.id);await f.service.after(first.effect);assert.equal(scheduled.length,1);const before=await f.bookingStore.get(booking.id),proposal=await f.service.admin(admin,booking.id,before.revision,f.key(),{type:'propose_date',proposedStart:'2026-12-11T09:00:00.000Z',message:'A different reviewed date'});let r=await f.bookingStore.get(booking.id);const accepted=await f.service.accept(a,booking.id,r.revision,f.key());await f.service.after(accepted.effect);assert.deepEqual(cancelled,[scheduled[0].id]);assert.equal(scheduled.length,2);await f.service.after(proposal.effect);assert.deepEqual(cancelled,[scheduled[0].id]);r=await f.bookingStore.get(booking.id);const jobs=await f.bookingStore.listMailForBooking(booking.id);assert.equal(jobs.find(job=>job.id===r.dashboard.reminderJobId)?.status,'scheduled');assert.equal(jobs.filter(job=>job.kind==='payment_reminder'&&job.status==='scheduled').length,1);
});

test('dispute and chargeback are visible as review processing and never as a new payable request',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);for(const status of ['disputed','chargeback']){const r=await f.bookingStore.mutate(booking.id,row=>({...row,payment:{...row.payment,status}}));assert.equal(bookingDTO(r).paymentStatus,'processing');assert.equal(bookingDTO(r).refundableAllowanceCents,0);assert.equal(f.core.canCheckout(r),false);}
});


test('top-level historical TEST flags remain excluded from the ledger and audit pins the acted-on revision and terms',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);await f.bookingStore.mutate(booking.id,row=>({...row,isTest:true}));const rows=(await f.service.load(admin)).bookings;assert.equal(rows[0].isTest,true);assert.equal(ledgerSummary(rows).capturedCents,0);const r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'start'});const event=(await f.store.list(C.audit)).find((event:any)=>event.action==='start');assert.equal(event.isTest,true);assert.equal(event.revision,r.revision+1);assert.equal(event.termsVersion,BOOKING_TERMS_VERSION);assert.equal(event.quoteRevision,r.quoteRevision);
});


test('public v3 and legacy construction bookings retain their real service identity and unchanged price in the dashboard schema',async()=>{
 const f=fixture(),selection={...defaultSelection('construction'),areaM2:65},quote=calculatePrice(selection),created=await f.core.create({selection,customer:{name:a.name,email:a.email,phone:'+41770000000',address:'Synthetic construction 1',postalCode:'8203',city:'Schaffhausen'},requestedDate:'2026-12-10',requestedTime:'10:00',language:'es',notes:'Actual construction scope fixture',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,acceptedTotalCents:quote.totalCents,idempotencyKey:'isolated-construction-public-v3'});let stored=await f.bookingStore.get(created.bookingId),dto=(await f.service.load(admin)).bookings.find(row=>row.id===created.bookingId);assert.equal(dto.service,'construction');assert.equal(dto.propertySnapshot.favoriteService,'construction');assert.equal(dto.scopeSnapshot.selection.service,'construction');assert.equal(dto.price.totalCents,quote.totalCents);assert.equal(dto.legacy,false);assert.deepEqual(stored.quote,quote);
 stored=await f.bookingStore.mutate(created.bookingId,row=>({...row,termsVersion:'kraken-agb-2026-11-26-v2'}));dto=bookingDTO(stored);assert.equal(dto.service,'construction');assert.equal(dto.legacy,true);assert.deepEqual(dto.price,{totalCents:quote.totalCents,currency:'CHF',pricingVersion:PRICING_VERSION});await assert.rejects(f.service.admin(admin,created.bookingId,stored.revision,f.key(),{type:'cancel',reason:'Legacy must remain untouched'}),{code:'LEGACY_BOOKING_READ_ONLY'});
});

test('construction without quantified scope creates a genuine review request and localized outbox without invented mode or hours',async()=>{
 const f=fixture(),x=await f.request(a,'construction',{extras:[],notes:'Construction scope awaits review'});assert.equal(x.q.requiresReview,true);assert.equal(x.booking.service,'construction');assert.equal(x.booking.price.totalCents,null);assert.equal(x.booking.billingMode,'single_visit');const stored=await f.bookingStore.get(x.booking.id);assert.deepEqual(stored.selection,{service:'construction',areaM2:home.areaM2});assert.equal(stored.selection.mode,undefined);assert.equal(stored.selection.hours,undefined);assert.equal(stored.quote.totalCents,null);assert.equal(f.core.canCheckout(stored),false);assert.equal(stored.termsVersion,BOOKING_TERMS_VERSION);await f.service.after(x.result.effect);const jobs=await f.bookingStore.listMailForBooking(x.booking.id);assert.equal(jobs.length,1);assert.equal(jobs[0].status,'sent');assert.equal(jobs[0].notification.renderData.service,'construction');assert.equal(jobs[0].notification.renderData.areaM2,home.areaM2);assert.equal(jobs[0].notification.languageSnapshot.language,'es');assert.equal(jobs[0].notification.renderData.pricing,undefined);assert.equal(f.calls.checkout,0);
});

test('explicit construction area and hourly selections use the unchanged real calculator and the saved property area',async()=>{
 const f=fixture(),p=await f.property();for(const mode of ['area','hourly']){const selection={...defaultSelection('construction'),mode,areaM2:home.areaM2,hours:5},input={propertyId:p.id,service:'construction',scope:{extras:[],notes:'Explicit actual construction quantities',selection},locale:'es'},result=await f.service.quote(a,f.key(),input);assert.equal(result.data.price.totalCents,calculatePrice(selection as any).totalCents);assert.equal(result.data.requiresReview,false);await assert.rejects(f.service.quote(a,f.key(),{...input,scope:{...input.scope,selection:{...selection,areaM2:home.areaM2+1}}}),{code:'PROPERTY_SCOPE_MISMATCH'});await assert.rejects(f.service.quote(a,f.key(),{...input,scope:{...input.scope,selection:{...selection,mode:'invented'}}}),{code:'INVALID_SELECTION'});}
 const incomplete={service:'construction',areaM2:home.areaM2};await assert.rejects(f.service.quote(a,f.key(),{propertyId:p.id,service:'construction',scope:{extras:[],notes:'',selection:incomplete},locale:'es'}),{code:'INVALID_SELECTION'});
});

test('Firebase token credential failures are 401 for synchronous throws and rejected promises without reaching domain state',async()=>{
 const codes=['auth/argument-error','auth/invalid-argument','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found'],logs:any[]=[],original=console.error;console.error=(...args)=>{logs.push(args);};let loads=0,writes=0;
 try{for(const code of codes)for(const synchronous of [true,false]){const handler=createDashboardHandler({getRuntime:async()=>({dashboard:{load:async()=>{loads++;return{};}},store:{consumeRate:async()=>{writes++;return true;}},origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:(_token:string,revoked:boolean)=>{assert.equal(revoked,true);const error=Object.assign(new Error('PRIVATE_SDK_DETAIL synthetic.firebase.token a@example.test'),{code});if(synchronous)throw error;return Promise.reject(error);}}),validCapture:()=>true});const response=await invoke(handler,'/api/kraken-dashboard/dashboard');assert.equal(response.statusCode,401,code);assert.equal(response.body.error.code,'SESSION_REQUIRED');assert.equal(response.body.data,undefined);assert.equal(response.headers['Cache-Control'],'private, no-store');assert.doesNotMatch(JSON.stringify(response.body),/PRIVATE_SDK_DETAIL|firebase.token|a@example/);}assert.equal(loads,0);assert.equal(writes,0);assert.equal(logs.length,0);}finally{console.error=original;}
});

test('infrastructure failures remain 503 and diagnostics contain only fixed phase and allowlisted code, never raw SDK details',async()=>{
 const cases=[{phase:'runtime',code:'MODULE_NOT_FOUND',expected:'MODULE_NOT_FOUND'},{phase:'auth',code:'auth/argument-error',expected:'auth/argument-error'},{phase:'auth',code:'ERR_MODULE_NOT_FOUND',expected:'ERR_MODULE_NOT_FOUND'},{phase:'verify',code:'auth/invalid-credential',expected:'auth/invalid-credential'},{phase:'verify',code:'ECONNRESET',expected:'ECONNRESET',async:true},{phase:'verify',code:'PRIVATE_CODE synthetic.firebase.token a@example.test',expected:'unknown',async:true},{phase:'load',code:'firestore/unavailable',expected:'firestore/unavailable'},{phase:'write',code:'auth/internal-error',expected:'auth/internal-error'}],logs:any[]=[],original=console.error;console.error=(...args)=>{logs.push(args);};
 try{for(const item of cases){const error=Object.assign(new Error('PRIVATE_SDK_DETAIL synthetic.firebase.token a@example.test'),{code:item.code});const throwError=()=>{throw error;},dashboard={load:async()=>item.phase==='load'?throwError():{},profile:async()=>throwError()},runtime={dashboard,store:{consumeRate:async()=>true},origin:'https://kraken.example'};const handler=createDashboardHandler({getRuntime:async()=>item.phase==='runtime'?throwError():runtime,getAuth:async()=>{if(item.phase==='auth')throwError();return{verifyIdToken:()=>{if(item.phase==='verify'){if(item.async)return Promise.reject(error);throwError();}return Promise.resolve({uid:a.uid,email:a.email,email_verified:true});}};},validCapture:()=>true});const response=await invoke(handler,'/api/kraken-dashboard/'+(item.phase==='write'?'profile':'dashboard'),item.phase==='write'?{method:'PATCH',body:{input:{name:a.name,phone:'',locale:'es'}}}:{});assert.equal(response.statusCode,503,item.phase+':'+item.expected);assert.equal(response.body.error.code,'DASHBOARD_UNAVAILABLE');assert.deepEqual(logs.at(-1),['[dashboard:unavailable]',{phase:item.phase,errorCode:item.expected}]);assert.doesNotMatch(JSON.stringify(response.body)+JSON.stringify(logs),/PRIVATE_SDK_DETAIL|PRIVATE_CODE|synthetic.firebase.token|a@example/);}assert.equal(logs.length,cases.length);}finally{console.error=original;}
});

test('the newly authorized verified owner reaches the private admin inbox through trusted token claims only',async()=>{
 const f=fixture();
 f.values.set('contact_messages/ownerAccess',{name:'Synthetic contact',email:'contact@example.test',message:'Synthetic owner inbox check',language:'es',createdAt:initial});
 let claims:any={uid:'authorizedOwner',email:'antonionadre2@gmail.com',email_verified:true};
 const handler=createDashboardHandler({getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:async(_token:string,revoked:boolean)=>{assert.equal(revoked,true);return claims;}}),validCapture:()=>true,clock:()=>initial});
 const before=clone([...f.values]);
 let response=await invoke(handler,'/api/kraken-dashboard/dashboard');
 assert.equal(response.statusCode,200);assert.equal(response.body.data.session.role,'admin');assert.equal(response.body.data.contactEnquiries.length,1);
 assert.equal(response.body.data.contactEnquiries[0].id,'ownerAccess');
 for(const email of ['someone@gmail.com','antonionadre2+test@gmail.com','antonionadre2@gmail.com.attacker.test']){
  claims={uid:'unrelatedCustomer',email,email_verified:true};
  response=await invoke(handler,'/api/kraken-dashboard/dashboard',{body:{admin:true,email:'antonionadre2@gmail.com'}});
  assert.equal(response.statusCode,200);assert.equal(response.body.data.session.role,'customer');assert.equal(Object.hasOwn(response.body.data,'contactEnquiries'),false);
 }
 claims={uid:'unverifiedOwner',email:'antonionadre2@gmail.com',email_verified:false,admin:true};
 response=await invoke(handler,'/api/kraken-dashboard/dashboard');assert.equal(response.statusCode,403);assert.equal(response.body.error.code,'EMAIL_VERIFICATION_REQUIRED');
 assert.deepEqual([...f.values],before);assert.equal(f.calls.checkout,0);assert.equal(f.calls.refund,0);assert.equal(f.calls.emails.length,0);
});

test('contact enquiries load read-only for staff with an allowlist and real document IDs, never as bookings or income',async()=>{
 const f=fixture();const reference='KCT-'+'A'.repeat(20);
 f.values.set('contact_messages/contactA',{id:'spoofed-id',reference,name:'Contact person',email:'person@example.test',phone:'+41 77 000 00 00',channel:'phone',effectiveChannel:'phone',service:'windows',postalCode:'8203',message:'Please contact me about windows.',subject:'Window enquiry',language:'fr',status:'new',createdAt:initial,turnstileToken:'private-challenge-token',internalNotes:'private-operator-note',envelope:{token:'private-envelope'},ownerUid:'not-a-dashboard-owner'});
 f.values.set('contact_messages/legacyContact',{name:'Historical person',email:'legacy@example.test',message:'Historical enquiry remains available.',subject:'Original subject',language:'pt',status:'done',createdAt:{_seconds:initial/1000-60,_nanoseconds:0}});
 const before=clone([...f.values]),data=await f.service.load(admin);assert.deepEqual([...f.values],before);assert.equal(data.contactEnquiries?.length,2);assert.equal(data.bookings.length,0);assert.equal(data.customers.length,0);assert.equal(ledgerSummary(data.bookings).capturedCents,0);
 assert.deepEqual(data.contactEnquiries[0],{id:'contactA',reference,name:'Contact person',email:'person@example.test',phone:'+41 77 000 00 00',service:'windows',postalCode:'8203',message:'Please contact me about windows.',subject:'Window enquiry',locale:'fr',channel:'phone',effectiveChannel:'phone',createdAt:new Date(initial).toISOString()});
 assert.equal(data.contactEnquiries[1].id,'legacyContact');assert.equal(data.contactEnquiries[1].reference,null);assert.equal(data.contactEnquiries[1].channel,null);assert.equal(data.contactEnquiries[1].createdAt,new Date(initial-60000).toISOString());
 assert.doesNotMatch(JSON.stringify(data),/private-challenge-token|private-operator-note|private-envelope|not-a-dashboard-owner|spoofed-id/);assert.equal(Object.hasOwn(data.contactEnquiries[0],'status'),false);assert.equal(f.calls.checkout,0);assert.equal(f.calls.refund,0);assert.equal(f.calls.emails.length,0);
});

test('customer loads never query or return the staff contact inbox, including a large unrelated inbox',async()=>{
 const f=fixture();let contactReads=0;f.store.listContactEnquiries=async()=>{contactReads++;throw Error('Customers must never query contact_messages');};
 for(const actor of [a,b]){const data=await f.service.load(actor);assert.equal(Object.hasOwn(data,'contactEnquiries'),false);assert.doesNotMatch(JSON.stringify(data),/contact_messages|contactEnquiries/);}assert.equal(contactReads,0);
 const g=fixture();for(let i=0;i<501;i++)g.values.set('contact_messages/contact'+i,{name:'Synthetic',email:'local@example.test',createdAt:initial,message:'Synthetic enquiry'});
 await assert.rejects(g.service.load(admin),{code:'DATASET_LIMIT_REACHED'});assert.equal(Object.hasOwn(await g.service.load(a),'contactEnquiries'),false);
});

test('contact DTO preserves unknown historical fields as empty/null and rejects unsafe email/phone values',()=>{
 const row=contactEnquiryDTO({id:'legacy',name:'Original name',email:'<script>@example.test',phone:'javascript:alert(1)',service:'invented-service',postalCode:8203,channel:'sms',effectiveChannel:'invented',language:'unknown',createdAt:'not-a-date',reference:'invented-reference',message:'<script>Still only text</script>',admin:true});
 assert.equal(row?.email,'');assert.equal(row?.phone,'');assert.equal(row?.service,null);assert.equal(row?.postalCode,'');assert.equal(row?.channel,null);assert.equal(row?.effectiveChannel,null);assert.equal(row?.locale,'de');assert.equal(row?.createdAt,null);assert.equal(row?.reference,null);assert.equal(row?.message,'<script>Still only text</script>');assert.equal(Object.hasOwn(row!,'admin'),false);
 assert.equal(contactEnquiryDTO({id:'sdk-timestamp',createdAt:{toMillis:()=>initial}})?.createdAt,new Date(initial).toISOString());assert.equal(contactEnquiryDTO({id:'bad-timestamp',createdAt:{toMillis:()=>Infinity}})?.createdAt,null);assert.equal(contactEnquiryDTO({id:'huge-timestamp',createdAt:1e30})?.createdAt,null);
});

test('absent onboarding permits the first account visit, corrupt metadata stays quiet and customers expose only their own preference',async()=>{
 const f=fixture();
 f.values.set(`${C.profiles}/${a.uid}`,{id:a.uid,name:a.name,phone:'',locale:'es'});
 const absentBefore=clone([...f.values]);
 assert.deepEqual((await f.service.load(a)).onboarding,{version:1,eligible:true,status:null});
 assert.deepEqual([...f.values],absentBefore);
 for(const raw of [null,{}, {version:1,eligible:true}, {version:2,eligible:true,status:null}, {version:1,eligible:'yes',status:null}, {version:1,eligible:true,status:'running'}]){
  f.values.set(`${C.profiles}/${a.uid}`,{id:a.uid,name:a.name,phone:'',locale:'es',...(raw===undefined?{}:{onboarding:raw})});
  assert.deepEqual((await f.service.load(a)).onboarding,{version:1,eligible:false,status:null});
 }
 f.values.set(`${C.profiles}/${a.uid}`,{id:a.uid,onboarding:{version:1,eligible:true,status:'completed',privateLegacyNote:'must not escape'}});
 f.values.set(`${C.profiles}/${b.uid}`,{id:b.uid,onboarding:{version:1,eligible:true,status:null}});
 const before=clone([...f.values]);
 assert.deepEqual((await f.service.load(a)).onboarding,{version:1,eligible:true,status:'completed'});
 assert.deepEqual((await f.service.load(b)).onboarding,{version:1,eligible:true,status:null});
 assert.equal(Object.hasOwn(await f.service.load(admin),'onboarding'),false);
 assert.deepEqual([...f.values],before);assert.equal(f.calls.emails.length,0);assert.equal(f.calls.checkout,0);
});

test('registration eligibility needs server proof, is scoped to the actor UID and is idempotent after the fresh-registration window',async()=>{
 const f=fixture(),key='synthetic-registration-marker',fresh={...a,onboardingRegistrationEligible:true};
 await assert.rejects(f.service.profile(a,f.key(),{onboardingRegistration:true}),{code:'ONBOARDING_NOT_ELIGIBLE'});
 assert.equal(await f.store.get(C.profiles,a.uid),null);
 const result=await f.service.profile(fresh,key,{onboardingRegistration:true}),saved=await f.store.get(C.profiles,a.uid);
 assert.deepEqual(saved.onboarding,{version:1,eligible:true,status:null});assert.equal(saved.name,a.name);assert.equal(saved.email,a.email);
 assert.equal(await f.store.get(C.profiles,b.uid),null);
 assert.deepEqual((await f.service.profile(a,key,{onboardingRegistration:true})).data,result.data);
 assert.deepEqual(await f.store.get(C.profiles,a.uid),saved);
 await assert.rejects(f.service.profile(a,'different-registration-intent',{onboardingRegistration:true}),{code:'ONBOARDING_NOT_ELIGIBLE'});
});

test('manual tour preferences preserve contact data, survive ordinary edits, and registration never reopens completed or dismissed state',async()=>{
 const f=fixture(),fresh={...a,onboardingRegistrationEligible:true};
 f.values.set(`${C.profiles}/${a.uid}`,{id:a.uid,email:a.email,name:'Legacy name',phone:'+41770000000',locale:'fr',revision:7,legacyPreference:'kept during tour write'});
 await f.service.profile(a,f.key(),{onboarding:{version:1,status:'dismissed'}});
 let saved=await f.store.get(C.profiles,a.uid);
 assert.equal(saved.name,'Legacy name');assert.equal(saved.phone,'+41770000000');assert.equal(saved.locale,'fr');assert.equal(saved.legacyPreference,'kept during tour write');
 assert.deepEqual(saved.onboarding,{version:1,eligible:true,status:'dismissed'});
 for(const status of ['completed','dismissed']){
  await f.service.profile(a,f.key(),{onboarding:{version:1,status}});
  await f.service.profile(fresh,f.key(),{onboardingRegistration:true});
  await f.service.profile(a,f.key(),{name:'Contact edited',phone:'+41771111111',locale:'de'});
  saved=await f.store.get(C.profiles,a.uid);assert.deepEqual(saved.onboarding,{version:1,eligible:true,status});assert.equal(saved.name,'Contact edited');
 }
 assert.equal(f.calls.emails.length,0);assert.equal(f.calls.checkout,0);assert.equal(f.calls.refund,0);
});

test('onboarding profile writes reject client eligibility, owner IDs, arbitrary versions and mixed contact payloads before mutation',async()=>{
 const f=fixture();
 const attempts=[{onboardingRegistration:false},{onboardingRegistration:true,uid:b.uid},{onboardingRegistration:true,name:'Mixed'},
  {onboarding:{version:1,status:'completed',eligible:true}},{onboarding:{version:1,status:null}},{onboarding:{version:2,status:'completed'}},
  {onboarding:{version:1,status:'dismissed'},name:'Mixed'}, {onboarding:null}, {onboarding:[]}, {onboarding:{version:1,status:'completed'},onboardingRegistration:true}];
 for(const input of attempts)await assert.rejects(f.service.profile({...a,onboardingRegistrationEligible:true},f.key(),input),{code:'INVALID_BODY'});
 assert.equal(f.values.size,0);
 const key='synthetic-tour-terminal-intent';await f.service.profile(a,key,{onboarding:{version:1,status:'completed'}});
 await assert.rejects(f.service.profile(a,key,{onboarding:{version:1,status:'dismissed'}}),{code:'IDEMPOTENCY_MISMATCH'});
 assert.deepEqual((await f.store.get(C.profiles,a.uid)).onboarding,{version:1,eligible:true,status:'completed'});
});

test('profile HTTP accepts eligibility only from matching recent Firebase creation metadata, never token claims or client flags',async()=>{
 const cases=[{age:0,good:true},{age:300000,good:true},{age:300001,good:false},{age:-1,good:false},
  {creation:'not-a-date',good:false},{missing:true,good:false},{otherUid:true,good:false},{disabled:true,good:false}];
 for(const item of cases){
  const f=fixture(),lookups:string[]=[],provider={verifyIdToken:async(_token:string,revoked:boolean)=>{assert.equal(revoked,true);return{uid:a.uid,email:a.email,name:a.name,email_verified:false,onboardingRegistrationEligible:true};},
   getUser:async(uid:string)=>{lookups.push(uid);return{uid:item.otherUid?b.uid:a.uid,disabled:item.disabled===true,metadata:item.missing?{}:{creationTime:item.creation??new Date(initial-(item.age??0)).toISOString()}};}};
  const handler=createDashboardHandler({getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>provider,validCapture:()=>true,clock:()=>initial});
  const response=await invoke(handler,'/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{onboardingRegistration:true}}});
  assert.equal(response.statusCode,item.good?200:409,JSON.stringify(item));assert.deepEqual(lookups,[a.uid]);
  assert.equal((await f.store.get(C.profiles,a.uid))?.onboarding.eligible,item.good?true:undefined);
  assert.equal(await f.store.get(C.profiles,b.uid),null);assert.equal(f.calls.emails.length,0);
 }
});

test('profile metadata lookup is limited to explicit registration after CSRF and schema checks; ordinary preferences use no new Firebase operation',async()=>{
 const f=fixture();let gets=0;
 const handler=createDashboardHandler({getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:async()=>({uid:a.uid,email:a.email,name:a.name,email_verified:true}),getUser:async()=>{gets++;throw Object.assign(Error('SENSITIVE_PROVIDER_DETAIL'),{code:'auth/insufficient-permission'});}}),validCapture:()=>true,clock:()=>initial});
 assert.equal((await invoke(handler,'/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{onboardingRegistration:true}},headers:{Origin:'https://untrusted.invalid'}})).statusCode,403);
 assert.equal((await invoke(handler,'/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{onboardingRegistration:true,uid:b.uid}}})).statusCode,400);assert.equal(gets,0);
 assert.equal((await invoke(handler,'/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{name:a.name,phone:'',locale:'es'}}})).statusCode,200);
 assert.equal((await invoke(handler,'/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{onboarding:{version:1,status:'dismissed'}}}})).statusCode,200);assert.equal(gets,0);
 const original=console.error;console.error=()=>{};
 try{const response=await invoke(handler,'/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{onboardingRegistration:true}}});assert.equal(response.statusCode,503);assert.doesNotMatch(JSON.stringify(response.body),/SENSITIVE_PROVIDER_DETAIL/);}finally{console.error=original;}
 assert.equal(gets,1);assert.equal((await f.store.get(C.profiles,a.uid)).onboarding.status,'dismissed');
});

test('TEST payment link resend requires staff, CAS and exact current unpaid state, replays once and never creates a gateway',async()=>{
 const f=fixture({mode:'test'}),{booking}=await f.request(),confirmed=await f.confirm(booking.id);
 await f.service.after(confirmed.effect);
 f.setTime(Date.parse(requested)-24*3600000);
 const original=await f.bookingStore.get(booking.id),beforeMail=f.calls.emails.length,key='test-payment-link-resend';
 const owner={...admin,name:'Antonio'};
 const data=await f.service.load(owner);assert.ok('adminAlerts' in data);assert.equal(data.adminAlerts.find(row=>row.bookingId===booking.id),undefined);assert.equal(data.adminWorkday.queues.unpaid.includes(booking.id),false);
 assert.equal(Object.hasOwn(await f.service.load(a),'adminAlerts'),false);
 await assert.rejects(f.service.admin(a,booking.id,original.revision,key,{type:'resend_payment_link'}),{code:'FORBIDDEN'});
 const result=await f.service.admin(owner,booking.id,original.revision,key,{type:'resend_payment_link'}),replay=await f.service.admin(owner,booking.id,original.revision,key,{type:'resend_payment_link'});
 assert.equal(replay.replay,true);assert.deepEqual(replay.effect,result.effect);
 const queued=await f.bookingStore.getMail(result.effect.jobId);assert.equal(queued.kind,'payment_ready');assert.equal(queued.status,'queued');assert.equal(queued.actorName,'Antonio');
 const after=await f.bookingStore.get(booking.id);assert.equal(after.revision,original.revision+1);assert.deepEqual(after.quote,original.quote);assert.deepEqual(after.payment,original.payment);assert.equal(after.customer.email,original.customer.email);
 await assert.rejects(f.service.admin(owner,booking.id,original.revision,f.key(),{type:'resend_payment_link'}),{code:'REVISION_CONFLICT'});
 await assert.rejects(f.service.admin(owner,booking.id,after.revision,f.key(),{type:'resend_payment_link'}),{code:'PAYMENT_LINK_ALREADY_PENDING'});
 await f.service.after(result.effect);await f.service.after(replay.effect);
 assert.equal(f.calls.emails.length,beforeMail+1);assert.equal(f.calls.checkout,0);assert.equal(f.calls.refund,0);
 const activity=(await f.service.load(owner)).audit;assert.equal(activity.find(row=>row.action==='resend_payment_link')?.actorName,'Antonio');assert.equal(activity.find(row=>row.id==='mail:'+result.effect.jobId)?.delivery,'sent');assert.notEqual(activity.find(row=>row.id==='mail:'+result.effect.jobId)?.delivery,'delivered');
});

test('TEST payment resend fails closed for changed or suppressed records without outbox writes or provider calls',async()=>{
 const changes=[{status:'cancelled'},{payment:{status:'paid',amountPaidCents:45000}},{dashboard:{requiresCustomerAcceptance:true}},{checkout:{status:'unknown'}},{mode:'live'}];
 for(const change of changes){
  const f=fixture({mode:'test'}),{booking}=await f.request();await f.confirm(booking.id);const stored=await f.bookingStore.get(booking.id);
  await f.bookingStore.mutate(booking.id,()=>({...stored,...change,...(change.payment?{payment:{...stored.payment,...change.payment}}:{}),...(change.dashboard?{dashboard:{...stored.dashboard,...change.dashboard}}:{})}));
  const before=clone([...f.values]);await assert.rejects(f.service.admin(admin,booking.id,stored.revision,f.key(),{type:'resend_payment_link'}),{code:'PAYMENT_LINK_NOT_ALLOWED'});assert.deepEqual([...f.values],before);assert.equal(f.calls.emails.length,0);assert.equal(f.calls.checkout,0);
 }
 const f=fixture({mode:'test'}),{booking}=await f.request();await f.confirm(booking.id);const stored=await f.bookingStore.get(booking.id);f.values.set('kraken_booking_email_suppressions/'+digest(stored.customer.email),{reason:'bounce'});
 const before=clone([...f.values]);await assert.rejects(f.service.admin(admin,booking.id,stored.revision,f.key(),{type:'resend_payment_link'}),{code:'EMAIL_SUPPRESSED'});assert.deepEqual([...f.values],before);assert.equal(f.calls.emails.length,0);
});

test('staff mail activity uses verified delivery and display names without exposing prepared customer payload',async()=>{
 const f=fixture({mode:'test'}),{booking}=await f.request();const confirmation=await f.confirm(booking.id);await f.service.after(confirmation.effect);
 const record=await f.bookingStore.get(booking.id),jobId=record.dashboard.paymentReadyJobId,path=C.mail+'/'+digest(jobId),job=f.values.get(path);
 f.values.set(path,{...job,delivery:{state:'bounced',at:f.now+5000},prepared:{secret:'do-not-project-prepared-payload'},providerPayload:{secret:'do-not-project-provider-payload'}});
 const data=await f.service.load({...admin,name:'Antonio'}),mail=data.audit.find(row=>row.id==='mail:'+jobId);
 assert.equal(mail?.delivery,'bounced');assert.equal(mail?.createdAt,new Date(f.now+5000).toISOString());assert.equal(data.messages.find(row=>row.id==='mail:'+jobId)?.delivery,'bounced');assert.equal(data.audit.find(row=>row.action==='confirm')?.actorName,'Staff');
 assert.doesNotMatch(JSON.stringify(data),/do-not-project-prepared-payload|do-not-project-provider-payload/);
 assert.equal(Object.hasOwn(await f.service.load(b),'adminAlerts'),false);
});

test('owner confirms a flexible move-out request only after recording the approved handover and claiming current capacity',async()=>{
 const at='2026-12-11T09:00:00.000Z',endsAt='2026-12-10T15:00:00.000Z',slotId='isolated-handover-slot';
 const f=fixture({mode:'test',checkHandover:async (data:any)=>{
   assert.equal(data.handover.at,at);
   assert.equal(data.requestedDate,'2026-12-10');
   return {...data.handover,endsAt,slotId};
 }});
 const {booking}=await f.request();
 assert.deepEqual(booking.handover,{at:null,mode:'flexible',endsAt:undefined});
 const record=await f.bookingStore.get(booking.id);
 assert.equal(record.status,'awaiting_confirmation');
 const command={type:'confirm',confirmedStart:requested,totalCents:record.quote.totalCents};
 await assert.rejects(f.service.admin(admin,booking.id,1,f.key(),command),{code:'HANDOVER_REVIEW_REQUIRED'});
 const agreement={date:'2026-12-11',time:'10:00',confirmed:true};
 await assert.rejects(f.service.admin(admin,booking.id,1,f.key(),{...command,agreedHandover:agreement}),{code:'AVAILABILITY_CHANGED'});
 f.values.set('kraken_availability_admin_days/test_2026-12-10',{blocked:false,slots:[
   {id:slotId,startsAt:requested,endsAt,closed:false,postalCodes:['8203']},
 ]});
 const key=f.key();
 const first=await f.service.admin(admin,booking.id,1,key,{...command,agreedHandover:agreement});
 assert.equal(first.replay,false);
 const saved=await f.bookingStore.get(booking.id);
 assert.equal(saved.scheduling.status,'confirmed');
 assert.equal(saved.handover.at,at);
 assert.equal(saved.capacityClaim.slotId,slotId);
 assert.equal(saved.includedScope.language,'es');
 assert.equal(saved.payment.status,'awaiting_payment');
 assert.equal((await f.service.admin(admin,booking.id,1,key,{...command,agreedHandover:agreement})).replay,true);
 assert.equal(f.calls.checkout,0);
});
