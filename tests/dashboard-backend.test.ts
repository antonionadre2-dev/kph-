import test from 'node:test';
import crypto from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {receiptSnapshot} from '../server/dashboard-documents.ts';
import {AccountAuthError} from '../server/account-auth-domain.ts';
import assert from 'node:assert/strict';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createDashboardService,type DashboardActor} from '../server/dashboard-service.ts';
import {createDashboardHandler} from '../server/dashboard.ts';
import {createFirestoreBookingStore} from '../server/booking-store.ts';
import {createBookingService,validateAppointment,BOOKING_TERMS_VERSION} from '../server/booking.ts';
import {DashboardError,bookingDTO,isoStart} from '../server/dashboard-domain.ts';
import {calculatePrice,defaultSelection,PRICING_VERSION} from '../src/booking/pricing.ts';
import {ledgerSummary} from '../src/dashboard/domain.ts';
import {contactEnquiryDTO} from '../server/dashboard-contact.ts';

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
 const data=database(),store=createDashboardStore(data.db,{accountErasureSecret:options.erasureSecret}),bookingStore=createFirestoreBookingStore(data.db);let now=initial,providerPaid=false,refundCents=0,refundVerified=false,unknownRefund=false,unknownCheckout=false;const calls={checkout:0,refund:0,verify:0,verifyRefund:0,emails:[] as any[]};
 const payment={create:async(r:any)=>{calls.checkout++;if(unknownCheckout)throw Error('isolated provider timeout');return{id:42,link:'https://isolated.payrexx.com/checkout'};},verify:async(r:any)=>{calls.verify++;return{status:providerPaid?(options.mode==='test'?'test_paid':'paid'):'pending',transactionId:providerPaid?'77':null};},refund:async(_r:any,amount:number)=>{calls.refund++;refundCents+=amount;if(unknownRefund)throw Error('isolated unknown refund POST');},verifyRefund:async(_r:any,target:number)=>{calls.verifyRefund++;return{verified:refundVerified&&refundCents>=target,refundedCents:refundVerified?refundCents:0,id:'77'};}};
 const send=async(message:any)=>{calls.emails.push(clone(message));if(options.send)return options.send(message);return{id:`10000000-0000-4000-8000-${String(calls.emails.length).padStart(12,'0')}`};};
 if(options.schedule)Object.assign(send,{schedule:options.schedule,cancel:options.cancel,canSchedule:async()=>true});
 const core=createBookingService({store:bookingStore,tokenSecret:'isolated-private-dashboard-token-secret-morethan32',origin:'https://kraken.example',mode:options.mode||'live',payment,sendEmail:send,emailCollectionEnabled:true,paymentNotificationsEnabled:false,sender:'sender@example.test',clock:()=>now});
 const service=createDashboardService({store,bookingService:core,bookingStore,origin:'https://kraken.example',mode:options.mode||'live',paymentReady:options.paymentReady!==false,emailReady:options.emailReady!==false,emailReplies:options.emailReplies!==false,allowedCheckoutOrigins:['https://isolated.payrexx.com'],validateAppointment,clock:()=>now});
 let seq=0;const key=()=>`isolated-key-${++seq}`;
 async function property(actor=a){await service.profile(actor,key(),{name:actor.name,phone:'+41770000000',locale:'es'});return(await service.property(actor,key(),home)).data;}
 async function request(actor=a,serviceId='moveout',scope:any={extras:[],notes:'Synthetic scope'}){const p=await property(actor),q=await service.quote(actor,key(),{propertyId:p.id,service:serviceId,scope,locale:'es'});const input={propertyId:p.id,service:serviceId,scope,locale:'es',quoteId:q.data.id,requestedStart:requested,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true};const result=await service.request(actor,key(),input);return{p,q:q.data,input,result,booking:result.data};}
 async function confirm(id:string,total?:number,start=requested,period?:any){const r=await bookingStore.get(id);return service.admin(admin,id,r.revision,key(),{type:'confirm',confirmedStart:start,totalCents:total??r.quote.totalCents,...(period?{billingPeriod:period}:{})});}
 async function paid(id:string){let r=await bookingStore.get(id);await service.checkout(a,id,r.revision,key());providerPaid=true;await core.reconcile(id);return bookingStore.get(id);}
 return{...data,store,bookingStore,core,service,calls,key,property,request,confirm,paid,setTime:(v:number)=>{now=v;},setPaid:(v:boolean)=>{providerPaid=v;},verifyRefund:()=>{refundVerified=true;},unknownRefund:()=>{unknownRefund=true;},unknownCheckout:()=>{unknownCheckout=true;},get now(){return now;}};
}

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

test('verified email adopts ownerless guest bookings without weakening UID isolation or legacy read-only terms',async()=>{
 const f=fixture(),first=await f.request();await f.property(b);await assert.rejects(f.service.property(b,f.key(),home,first.p.id,1),{code:'NOT_FOUND'});await assert.rejects(f.service.message(b,first.booking.id,f.key(),'other account'),{code:'NOT_FOUND'});await assert.rejects(f.service.checkout(b,first.booking.id,1,f.key()),{code:'NOT_FOUND'});
 const selection=defaultSelection('endOfTenancy'),guest=await f.core.create({selection,customer:{name:a.name,email:a.email,phone:'+41770000000',address:'Guestweg 1',postalCode:'8203',city:'Schaffhausen'},requestedDate:'2026-12-10',requestedTime:'10:00',language:'es',notes:'Synthetic guest',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,acceptedTotalCents:calculatePrice(selection).totalCents,idempotencyKey:'isolated-guest-key'});
 assert.equal((await f.service.load(a)).bookings.length,2);assert.equal((await f.service.load(b)).bookings.length,0);assert.equal((await f.service.load(admin)).bookings.length,2);const old=await f.bookingStore.get(guest.bookingId);old.termsVersion='kraken-agb-2026-11-26-v2';await f.bookingStore.mutate(guest.bookingId,()=>old);assert.equal((await f.service.load(admin)).bookings.find(x=>x.id===guest.bookingId).legacy,true);await assert.rejects(f.service.admin(admin,guest.bookingId,old.revision,f.key(),{type:'cancel',reason:'Synthetic cleanup'}),{code:'LEGACY_BOOKING_READ_ONLY'});
});

test('price/date proposal requires explicit owner acceptance and cannot be accepted by staff reconfirmation',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id,60000,'2026-12-11T09:00:00.000Z');let r=await f.bookingStore.get(booking.id);assert.equal(bookingDTO(r).status,'date_proposed');assert.equal(f.core.canCheckout(r),false);await assert.rejects(f.service.checkout(a,booking.id,r.revision,f.key()),{code:'PAYMENT_NOT_ALLOWED'});await assert.rejects(f.service.accept(b,booking.id,r.revision,f.key()),{code:'NOT_FOUND'});
 await f.confirm(booking.id,60000,'2026-12-11T09:00:00.000Z');r=await f.bookingStore.get(booking.id);assert.equal(r.dashboard.requiresCustomerAcceptance,true);await assert.rejects(f.core.confirmAppointment(booking.id,{operatorId:admin.uid}),{code:'DASHBOARD_ACTION_REQUIRED'});
 const key='accept-owner-proposal';await f.service.accept(a,booking.id,r.revision,key);await f.service.accept(a,booking.id,r.revision,key);r=await f.bookingStore.get(booking.id);assert.equal(r.dashboard.requiresCustomerAcceptance,false);assert.equal(r.dashboard.acceptedBy,a.uid);assert.equal(r.dashboard.price.totalCents,booking.price.totalCents);assert.equal(r.dashboard.confirmedPrice.totalCents,60000);assert.equal(r.payment.amountDueNowCents,60000);assert.equal(r.scheduling.date,'2026-12-11');assert.equal(f.core.canCheckout(r),true);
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
 const data=await f.service.load(a),customer=data.messages.find(m=>m.author==='customer'),staff=data.messages.find(m=>m.author==='admin');assert.equal(customer.locale,'es');assert.equal(customer.delivery,'draft');assert.equal(customer.text,'<script>text only</script>');assert.equal(staff.locale,'es');assert.equal(staff.delivery,'unknown');assert.equal(f.calls.emails.length,1);let r=await f.bookingStore.get(booking.id);await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'retry_message',messageId:staff.id}),{code:'EMAIL_OUTCOME_UNKNOWN'});assert.equal(f.calls.emails.length,1);
});

test('safe system email retry preserves the exact prepared recipient and provider key; missing email capability stays draft',async()=>{
 let rejected=true;const f=fixture({send:async()=>{if(rejected){rejected=false;throw Object.assign(Error('isolated rejection'),{code:'EMAIL_PROVIDER_REJECTED',definitelyNotSent:true,providerStatus:403,providerName:'restricted_api_key'});}return{id:'accepted'};}}),{booking,result}=await f.request();await f.service.after(result.effect);const failed=(await f.service.load(admin)).messages.find(m=>m.author==='system');assert.equal(failed.delivery,'failed');const r=await f.bookingStore.get(booking.id),retry=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'retry_message',messageId:failed.id});await f.service.after(retry.effect);assert.equal(f.calls.emails.length,2);assert.deepEqual(f.calls.emails[0],f.calls.emails[1]);assert.equal((await f.service.load(admin)).messages.find(m=>m.id===failed.id).delivery,'sent');
 const disabled=fixture({emailReplies:false}),other=await disabled.request();const message=await disabled.service.message(admin,other.booking.id,disabled.key(),'Saved panel reply');assert.equal(message.effect,null);assert.equal((await disabled.service.load(a)).messages.find(m=>m.author==='admin').delivery,'draft');assert.equal(disabled.calls.emails.length,0);
});

test('ledger excludes server test records and only sums verified captures/refunds',async()=>{
 const f=fixture({mode:'test'}),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);const rows=(await f.service.load(admin)).bookings;assert.equal(rows[0].isTest,true);assert.equal(ledgerSummary(rows).capturedCents,0);assert.equal(ledgerSummary(rows).excludedTestCount,1);assert.equal(f.calls.checkout,1);
});

async function invoke(handler:any,path:string,{method='GET',body={},headers={},query={}}:any={}){const normalized:any=Object.fromEntries(Object.entries({Authorization:'Bearer synthetic.firebase.token.long-enough',Origin:'https://kraken.example','Content-Type':'application/json','Idempotency-Key':'isolated-handler-key',...headers}).map(([k,v])=>[k.toLowerCase(),v]));const res:any={statusCode:200,headers:{},set(v:any){Object.assign(this.headers,v);return this;},status(v:number){this.statusCode=v;return this;},json(v:any){this.body=v;return this;},send(v:any){this.body=v;return this;}};await handler({path,method,body,query,get:(k:string)=>normalized[k.toLowerCase()],is:()=>normalized['content-type']==='application/json'},res,()=>{throw Error('Unexpected route fallthrough');});return res;}
test('handler verifies revoked tokens, UID/staff authority, exact Origin/capture and If-Match; unverified profile-only exception is bounded',async()=>{
 const f=fixture();let claims:any={uid:a.uid,email:a.email,name:a.name,email_verified:true},capture=true,checks=0;const handler=createDashboardHandler({accountGuard:async()=>{},getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:async(_token:string,revoked:boolean)=>{checks++;assert.equal(revoked,true);return claims;}}),validCapture:()=>capture,clock:()=>initial});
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
 const scheduled:any[]=[],cancelled:any[]=[];const f=fixture({schedule:async(message:any,scheduledAt:string)=>{const id=`10000000-0000-4000-8000-${String(scheduled.length+1).padStart(12,'0')}`;scheduled.push({id,message,scheduledAt});return{id,scheduledAt};},cancel:async(id:string)=>{cancelled.push(id);return{id};}}),{booking}=await f.request();const first=await f.confirm(booking.id);await f.service.after(first.effect);assert.equal(scheduled.length,1);const before=await f.bookingStore.get(booking.id),proposal=await f.service.admin(admin,booking.id,before.revision,f.key(),{type:'propose_date',proposedStart:'2026-12-11T09:00:00.000Z',message:'A different reviewed date'});let r=await f.bookingStore.get(booking.id);const accepted=await f.service.accept(a,booking.id,r.revision,f.key());await f.service.after(accepted.effect);assert.deepEqual(cancelled,[scheduled[0].id]);assert.equal(scheduled.length,2);await f.service.after(proposal.effect);assert.deepEqual(cancelled,[scheduled[0].id]);r=await f.bookingStore.get(booking.id);const jobs=await f.bookingStore.listMailForBooking(booking.id);assert.equal(jobs.find(job=>job.id===r.dashboard.reminderJobId)?.status,'scheduled');assert.equal(jobs.filter(job=>job.kind==='payment_reminder'&&job.status==='scheduled').length,1);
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
 try{for(const code of codes)for(const synchronous of [true,false]){const handler=createDashboardHandler({accountGuard:async()=>{},getRuntime:async()=>({dashboard:{load:async()=>{loads++;return{};}},store:{consumeRate:async()=>{writes++;return true;}},origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:(_token:string,revoked:boolean)=>{assert.equal(revoked,true);const error=Object.assign(new Error('PRIVATE_SDK_DETAIL synthetic.firebase.token a@example.test'),{code});if(synchronous)throw error;return Promise.reject(error);}}),validCapture:()=>true});const response=await invoke(handler,'/api/kraken-dashboard/dashboard');assert.equal(response.statusCode,401,code);assert.equal(response.body.error.code,'SESSION_REQUIRED');assert.equal(response.body.data,undefined);assert.equal(response.headers['Cache-Control'],'private, no-store');assert.doesNotMatch(JSON.stringify(response.body),/PRIVATE_SDK_DETAIL|firebase.token|a@example/);}assert.equal(loads,0);assert.equal(writes,0);assert.equal(logs.length,0);}finally{console.error=original;}
});

test('infrastructure failures remain 503 and diagnostics contain only fixed phase and allowlisted code, never raw SDK details',async()=>{
 const cases=[{phase:'runtime',code:'MODULE_NOT_FOUND',expected:'MODULE_NOT_FOUND'},{phase:'auth',code:'auth/argument-error',expected:'auth/argument-error'},{phase:'auth',code:'ERR_MODULE_NOT_FOUND',expected:'ERR_MODULE_NOT_FOUND'},{phase:'verify',code:'auth/invalid-credential',expected:'auth/invalid-credential'},{phase:'verify',code:'ECONNRESET',expected:'ECONNRESET',async:true},{phase:'verify',code:'PRIVATE_CODE synthetic.firebase.token a@example.test',expected:'unknown',async:true},{phase:'load',code:'firestore/unavailable',expected:'firestore/unavailable'},{phase:'write',code:'auth/internal-error',expected:'auth/internal-error'}],logs:any[]=[],original=console.error;console.error=(...args)=>{logs.push(args);};
 try{for(const item of cases){const error=Object.assign(new Error('PRIVATE_SDK_DETAIL synthetic.firebase.token a@example.test'),{code:item.code});const throwError=()=>{throw error;},dashboard={load:async()=>item.phase==='load'?throwError():{},profile:async()=>throwError()},runtime={dashboard,store:{consumeRate:async()=>true},origin:'https://kraken.example'};const handler=createDashboardHandler({accountGuard:async()=>{},getRuntime:async()=>item.phase==='runtime'?throwError():runtime,getAuth:async()=>{if(item.phase==='auth')throwError();return{verifyIdToken:()=>{if(item.phase==='verify'){if(item.async)return Promise.reject(error);throwError();}return Promise.resolve({uid:a.uid,email:a.email,email_verified:true});}};},validCapture:()=>true});const response=await invoke(handler,'/api/kraken-dashboard/'+(item.phase==='write'?'profile':'dashboard'),item.phase==='write'?{method:'PATCH',body:{input:{name:a.name,phone:'',locale:'es'}}}:{});assert.equal(response.statusCode,503,item.phase+':'+item.expected);assert.equal(response.body.error.code,'DASHBOARD_UNAVAILABLE');assert.deepEqual(logs.at(-1),['[dashboard:unavailable]',{phase:item.phase,errorCode:item.expected}]);assert.doesNotMatch(JSON.stringify(response.body)+JSON.stringify(logs),/PRIVATE_SDK_DETAIL|PRIVATE_CODE|synthetic.firebase.token|a@example/);}assert.equal(logs.length,cases.length);}finally{console.error=original;}
});

test('the newly authorized verified owner reaches the private admin inbox through trusted token claims only',async()=>{
 const f=fixture();
 f.values.set('contact_messages/ownerAccess',{name:'Synthetic contact',email:'contact@example.test',message:'Synthetic owner inbox check',language:'es',createdAt:initial});
 let claims:any={uid:'authorizedOwner',email:'antonionadre2@gmail.com',email_verified:true,admin:true};
 const handler=createDashboardHandler({accountGuard:async()=>{},getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:async(_token:string,revoked:boolean)=>{assert.equal(revoked,true);return claims;}}),validCapture:()=>true,clock:()=>initial});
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

test('cleaning preferences and editable area scope persist without changing the real tariff or later snapshots',async()=>{
 const f=fixture(),preferences={extras:['oven'],includedAreas:['Kitchen'],excludedAreas:['Balcony'],frequency:'weekly',important:'Use my products',selection:{...defaultSelection('regular'),frequency:'weekly',hours:4,oven:true}};
 const input={...home,favoriteService:'regular',preferences},p=(await f.service.property(a,f.key(),input)).data;assert.deepEqual(p.preferences,preferences);
 await assert.rejects(f.service.property(a,f.key(),{...input,preferences:{...preferences,includedAreas:['Balcony']}}),{code:'INVALID_PREFERENCES'});
 await assert.rejects(f.service.property(a,f.key(),{...input,preferences:{...preferences,extras:['unknown']}}),{code:'INVALID_PREFERENCES'});
 const scope={extras:['oven'],notes:'Customer scope',includedAreas:['Kitchen'],excludedAreas:['Balcony'],important:'Use my products',selection:preferences.selection};
 const q=(await f.service.quote(a,f.key(),{propertyId:p.id,service:'regular',scope,locale:'de'})).data;assert.equal(q.price.totalCents,calculatePrice(preferences.selection as any).totalCents);
 await f.service.profile(a,f.key(),{name:a.name,phone:'+41770000000',locale:'de'});
 const booking=(await f.service.request(a,f.key(),{propertyId:p.id,service:'regular',scope,locale:'de',quoteId:q.id,requestedStart:requested,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true})).data;
 await f.service.property(a,f.key(),{...input,preferences:{...preferences,important:'Changed'}},p.id,1);
 assert.equal((await f.service.load(a)).bookings.find(x=>x.id===booking.id).scopeSnapshot.important,'Use my products');
});

test('guest adoption needs verified exact email, commits one owner under race, imports only complete real home measurements and never steals an owner',async()=>{
 const f=fixture(),selection=defaultSelection('endOfTenancy');
 const guest=await f.core.create({selection,customer:{name:a.name,email:a.email,phone:'+41770000000',address:'Guestweg 1',postalCode:'8203',city:'Schaffhausen'},requestedDate:'2026-12-10',requestedTime:'10:00',language:'de',notes:'Synthetic guest',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,acceptedTotalCents:calculatePrice(selection).totalCents,idempotencyKey:'isolated-adoption-guest'});
 await assert.rejects(f.service.load({...a,verified:false}),{code:'EMAIL_VERIFICATION_REQUIRED'});assert.equal((await f.bookingStore.get(guest.bookingId)).ownerUid,undefined);
 const otherSameEmail={...a,uid:'otherVerifiedIdentity'};await Promise.all([f.service.load(a),f.service.load(otherSameEmail)]);
 const claimed=await f.bookingStore.get(guest.bookingId);assert.ok([a.uid,otherSameEmail.uid].includes(claimed.ownerUid));const losing=claimed.ownerUid===a.uid?otherSameEmail:a;
 assert.equal((await f.service.load(losing)).bookings.length,0);assert.equal((await f.bookingStore.get(guest.bookingId)).ownerUid,claimed.ownerUid);
 const imported=await f.store.list(C.properties);assert.equal(imported.length,1);assert.equal(imported[0].rooms,(selection as any).rooms);assert.equal(imported[0].areaM2,(selection as any).areaM2);assert.equal(imported[0].ownerId,claimed.ownerUid);
 const revision=claimed.revision;await f.service.load(claimed.ownerUid===a.uid?a:otherSameEmail);assert.equal((await f.bookingStore.get(guest.bookingId)).revision,revision);
 const incomplete=structuredClone(claimed);incomplete.bookingId='incomplete-guest';delete incomplete.ownerUid;incomplete.selection={service:'moving'};incomplete.customer.email=b.email;f.values.set(C.bookings+'/'+incomplete.bookingId,incomplete);
 assert.equal((await f.service.load(b)).bookings.length,1);assert.equal((await f.store.list(C.properties)).length,2);const partial=(await f.store.list(C.properties)).find(p=>p.ownerId===b.uid);assert.equal(partial.snapshotIncomplete,true);assert.equal(partial.areaM2,0);await assert.rejects(f.service.quote(b,f.key(),{propertyId:partial.id,service:'moving',scope:{extras:[],notes:''},locale:'de'}),{code:'PROPERTY_INCOMPLETE'});
});

test('customer cancellation preview enforces exact 48h/12h contract boundaries and never issues a refund',async()=>{
 for(const [hours,percent]of [[48,100],[47.999,50],[12,50],[11.999,0]]){
  const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);f.setTime(Date.parse(requested)-hours*3600000);
  const p=await f.service.cancellationPreview(a,booking.id);assert.equal(p.refundPercent,percent);assert.equal(p.refundCents,56000*percent/100);
  await f.service.cancelCustomer(a,booking.id,p.bookingRevision,f.key(),{reason:'Synthetic customer cancellation',refundCents:p.refundCents,retainedCents:p.retainedCents});
  const saved=await f.bookingStore.get(booking.id);assert.equal(saved.status,'cancelled');assert.equal(saved.payment.refundedCents,0);assert.equal(f.calls.refund,0);assert.equal(f.calls.checkout,1);assert.equal((await f.store.list(C.effects)).filter(e=>e.kind==='refund').length,0);
 }
});

test('crossing a cancellation tier or changing the displayed amount requires a fresh preview and cannot cancel another UID',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);f.setTime(Date.parse(requested)-48*3600000);const p=await f.service.cancellationPreview(a,booking.id);
 await assert.rejects(f.service.cancellationPreview(b,booking.id),{code:'NOT_FOUND'});await assert.rejects(f.service.cancelCustomer({...a,verified:false},booking.id,p.bookingRevision,f.key(),{reason:'Synthetic cancel',refundCents:p.refundCents,retainedCents:p.retainedCents}),{code:'EMAIL_VERIFICATION_REQUIRED'});
 f.setTime(f.now+1);await assert.rejects(f.service.cancelCustomer(a,booking.id,p.bookingRevision,f.key(),{reason:'Synthetic cancel',refundCents:p.refundCents,retainedCents:p.retainedCents}),{code:'CANCELLATION_PREVIEW_CHANGED'});assert.equal((await f.bookingStore.get(booking.id)).status,'confirmed');
});

test('date change requests are durable and idempotent without altering date, price or payment and require ownership',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);const before=await f.bookingStore.get(booking.id),key=f.key(),input={requestedStart:'2026-12-12T09:00:00.000Z',message:'Please consider this date'};
 await assert.rejects(f.service.requestDateChange(b,booking.id,before.revision,key,input),{code:'NOT_FOUND'});
 await f.service.requestDateChange(a,booking.id,before.revision,key,input);await f.service.requestDateChange(a,booking.id,before.revision,key,input);
 const after=await f.bookingStore.get(booking.id);assert.deepEqual(after.scheduling,before.scheduling);assert.deepEqual(after.payment,before.payment);assert.deepEqual(after.quote,before.quote);assert.equal(after.dashboard.rescheduleRequest.status,'requested');assert.equal((await f.service.load(admin)).bookings[0].rescheduleRequest.requestedStart,input.requestedStart);assert.equal((await f.store.list(C.messages)).length,1);
});

test('manual transfer/QR requires exact server balance and explicit owner confirmation; concurrent writes cannot double-record money or call Payrexx',async()=>{
 for(const method of ['bank_transfer','qr_invoice']){
  const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);const r=await f.bookingStore.get(booking.id),key=f.key(),action={type:'record_payment',method,amountCents:56000,paidAt:new Date(f.now).toISOString(),reference:'SYNTHETIC TRANSFER',confirmed:true};
  await assert.rejects(f.service.admin(a,booking.id,r.revision,f.key(),action),{code:'FORBIDDEN'});await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{...action,amountCents:1}),{code:'MANUAL_PAYMENT_NOT_ALLOWED'});await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{...action,confirmed:false}),{code:'MANUAL_PAYMENT_NOT_ALLOWED'});
  const responses=await Promise.allSettled([f.service.admin(admin,booking.id,r.revision,key,action),f.service.admin(admin,booking.id,r.revision,f.key(),action)]);assert.equal(responses.filter(v=>v.status==='fulfilled').length,1);
  await f.service.admin(admin,booking.id,r.revision,key,action);const saved=await f.bookingStore.get(booking.id);assert.equal(saved.payment.amountPaidCents,56000);assert.equal(saved.payment.manualPayments.length,1);assert.equal(saved.payment.status,'paid');assert.equal(saved.payment.outstandingCents,0);assert.equal(f.calls.checkout,0);assert.equal(f.calls.refund,0);
  const effect=(responses.find(v=>v.status==='fulfilled') as PromiseFulfilledResult<any>).value.effect;await f.service.after(effect);assert.equal(f.calls.emails.length,1);assert.ok(f.calls.emails[0].subject);assert.equal((await f.service.load(a)).bookings[0].receiptAvailable,true);
 }
});

test('an existing online checkout must be reconciled before a manual payment can be recorded',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id);await f.service.checkout(a,booking.id,r.revision,f.key());r=await f.bookingStore.get(booking.id);
 await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_payment',method:'bank_transfer',amountCents:56000,paidAt:new Date(f.now).toISOString(),reference:'TEST',confirmed:true}),{code:'MANUAL_PAYMENT_NOT_ALLOWED'});assert.equal((await f.bookingStore.get(booking.id)).payment.amountPaidCents,0);
});

test('recording an actual manual refund is explicit, bounded and audited without any provider money operation',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_payment',method:'bank_transfer',amountCents:56000,paidAt:new Date(f.now).toISOString(),reference:'TEST transfer',confirmed:true});r=await f.bookingStore.get(booking.id);
 await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'cancel',reason:'Synthetic early cancellation'});r=await f.bookingStore.get(booking.id);
 await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_refund',amountCents:56001,refundedAt:new Date(f.now).toISOString(),reference:'TEST refund',confirmed:true}),{code:'MANUAL_REFUND_NOT_ALLOWED'});
 await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_refund',amountCents:56000,refundedAt:new Date(f.now).toISOString(),reference:'TEST refund',confirmed:true});r=await f.bookingStore.get(booking.id);assert.equal(r.payment.refundedCents,56000);assert.equal(r.payment.status,'refunded');assert.equal(f.calls.refund,0);assert.ok((await f.store.list(C.audit)).some(e=>e.action==='record_refund'));
});

test('private booking/customer notes never enter customer DTOs, messages, audit contents or receipt and compare revisions',async()=>{
 const f=fixture(),{booking}=await f.request();const note='PRIVATE INTERNAL SYNTHETIC 782';let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'note',text:note});await f.service.customerNote(admin,a.uid,1,f.key(),note);
 await assert.rejects(f.service.customerNote(admin,a.uid,1,f.key(),'stale'),{code:'REVISION_CONFLICT'});await assert.rejects(f.service.customerNote(a,a.uid,2,f.key(),note),{code:'FORBIDDEN'});
 const staff=await f.service.load(admin),customer=await f.service.load(a);assert.equal(staff.bookings[0].internalNote,note);assert.equal(staff.customers.find(c=>c.id===a.uid).internalNote,note);assert.equal(staff.customers.find(c=>c.id===a.uid).noteRevision,2);assert.equal(JSON.stringify(customer).includes(note),false);assert.equal('internalNote' in customer.bookings[0],false);
});

test('paid receipt is a private PDF for owner/staff, unavailable before payment, and payment deadline survives overdue without freeing the date',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id);await assert.rejects(f.service.receipt(a,booking.id),{code:'RECEIPT_UNAVAILABLE'});const date=r.scheduling.date;
 f.setTime(Date.parse(r.payment.paymentDueAt)+1);let dto=(await f.service.load(a)).bookings[0];assert.equal(dto.overdue,true);assert.equal(dto.paymentDueAt,r.payment.paymentDueAt);assert.equal((await f.bookingStore.get(booking.id)).scheduling.date,date);assert.equal((await f.bookingStore.get(booking.id)).status,'confirmed');
 await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_payment',method:'bank_transfer',amountCents:56000,paidAt:new Date(f.now).toISOString(),reference:'TEST',confirmed:true});await assert.rejects(f.service.receipt(b,booking.id),{code:'NOT_FOUND'});
 for(const actor of [a,admin]){const pdf=await f.service.receipt(actor,booking.id);assert.ok(Buffer.isBuffer(pdf));assert.equal(pdf.subarray(0,4).toString(),'%PDF');assert.ok(pdf.length>1000);}
 dto=(await f.service.load(a)).bookings[0];assert.equal(dto.overdue,false);assert.equal(dto.receiptAvailable,true);
});

test('manual payment reminder sends only on explicit action and does not replace the automatic 24h reminder',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id),original=r.dashboard.reminderJobId;const automatic=await f.bookingStore.getMail(original);assert.equal(automatic.dueAt,Date.parse(r.payment.paymentDueAt)-86400000);assert.equal(f.calls.emails.length,0);
 const result=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'send_payment_reminder'});await f.service.after(result.effect);assert.equal(f.calls.emails.length,1);r=await f.bookingStore.get(booking.id);assert.equal(r.dashboard.reminderJobId,original);assert.equal((await f.bookingStore.getMail(original)).status,'queued');
});

test('refund review alerts at seven days and archiving TEST records never deletes or changes money',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'cancel',reason:'Synthetic early cancellation'});const cancelledAt=f.now;
 f.setTime(cancelledAt+7*86400000-1);assert.equal((await f.service.load(admin)).bookings[0].refundOverdue,false);f.setTime(f.now+1);assert.equal((await f.service.load(admin)).bookings[0].refundOverdue,true);
 r=await f.bookingStore.get(booking.id);await assert.rejects(f.service.admin(admin,booking.id,r.revision,f.key(),{type:'archive_test',confirmed:true}),{code:'TEST_ARCHIVE_NOT_ALLOWED'});await f.bookingStore.mutate(booking.id,row=>({...row,reference:'K-2026-LHXMMLVI'}));const before=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,before.revision,f.key(),{type:'archive_test',confirmed:true});const after=await f.bookingStore.get(booking.id);assert.deepEqual(after.payment,before.payment);assert.equal(after.dashboard.archived,true);assert.equal((await f.service.load(admin)).bookings[0].canArchiveTest,true);assert.equal(f.calls.refund,0);
});

test('monthly cash uses actual payment/refund dates, excludes TEST, and neutralizes formulas without exposing private notes',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id);
 await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_payment',method:'qr_invoice',amountCents:56000,paidAt:new Date(f.now).toISOString(),reference:'@PAYREF',confirmed:true});
 await f.bookingStore.mutate(booking.id,row=>({...row,customer:{...row.customer,name:'=HYPERLINK("https://example.invalid")'},dashboard:{...row.dashboard,internalNote:'PRIVATE CSV SECRET'}}));r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'cancel',reason:'Synthetic cash cancellation'});
 f.setTime(Date.parse('2026-12-01T10:00:00Z'));r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_refund',amountCents:10000,refundedAt:new Date(f.now).toISOString(),reference:'TEST cash refund',confirmed:true});
 const november:any=await f.service.cash(admin,'2026-11'),december:any=await f.service.cash(admin,'2026-12');assert.equal(november.receivedCents,56000);assert.equal(november.refundedCents,0);assert.equal(december.receivedCents,0);assert.equal(december.refundedCents,10000);
 const csv:any=await f.service.cash(admin,'2026-11',true);assert.ok(csv.includes("'=HYPERLINK"));assert.ok(csv.includes("'@PAYREF"));assert.equal(csv.includes('PRIVATE CSV SECRET'),false);assert.ok(csv.startsWith('\uFEFF'));await assert.rejects(f.service.cash(a,'2026-11'),{code:'FORBIDDEN'});await assert.rejects(f.service.cash(admin,'2026-13'),{code:'INVALID_MONTH'});
 const historical=await f.bookingStore.get(booking.id);historical.bookingId='historic-without-paid-at';historical.reference='historic';historical.customer.name='Historic customer';historical.payment={status:'paid',amountPaidCents:10000,refundedCents:0};f.values.set(C.bookings+'/'+historical.bookingId,historical);
 assert.equal((await f.service.cash(admin,'2026-11') as any).unallocatedCents,10000);
 const test=structuredClone(historical);test.bookingId='test-money';test.reference='K-2026-UFCZX0JD';test.payment.paidAt=initial;f.values.set(C.bookings+'/'+test.bookingId,test);assert.equal((await f.service.cash(admin,'2026-11') as any).receivedCents,56000);
});

test('tomorrow unpaid status uses Zurich calendar dates across daylight saving transitions',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);const r=await f.bookingStore.get(booking.id),now=Date.parse('2027-03-27T22:30:00Z');r.scheduling.date='2027-03-28';r.scheduling.time='10:00';
 assert.equal(bookingDTO(r,now).unpaidTomorrow,true);r.scheduling.date='2027-03-29';assert.equal(bookingDTO(r,now).unpaidTomorrow,false);
});

test('frequency intent is retained without inventing hours and conflicts with quantified frequency are rejected',async()=>{
 const f=fixture(),p=await f.property(),scope={extras:[],notes:'Weekly preference',frequency:'weekly'};const q=await f.service.quote(a,f.key(),{propertyId:p.id,service:'regular',scope,locale:'de'});assert.equal(q.data.price.totalCents,null);assert.equal(q.data.requiresReview,true);const raw=await f.store.get(C.quotes,q.data.id);assert.equal(raw.selection.frequency,'weekly');assert.equal(raw.selection.hours,undefined);
 await assert.rejects(f.service.quote(a,f.key(),{propertyId:p.id,service:'regular',scope:{...scope,selection:{...defaultSelection('regular'),frequency:'once'}},locale:'de'}),{code:'SCOPE_MISMATCH'});
});

test('a paid date-change proposal and customer acceptance retain settled money and never create another checkout',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);await f.paid(booking.id);let r=await f.bookingStore.get(booking.id),paid=r.payment.amountPaidCents,transactions=f.calls.checkout;
 await f.service.requestDateChange(a,booking.id,r.revision,f.key(),{requestedStart:'2026-12-12T09:00:00.000Z',message:'Please move the date'});r=await f.bookingStore.get(booking.id);
 const proposed=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'propose_date',proposedStart:'2026-12-12T09:00:00.000Z',message:'Reviewed same-price new date'});r=await f.bookingStore.get(booking.id);assert.equal(r.dashboard.requiresCustomerAcceptance,true);assert.equal(r.scheduling.date,'2026-12-10');assert.equal(r.payment.status,'paid');assert.equal(r.dashboard.rescheduleRequest.status,'reviewed');
 await f.service.after(proposed.effect);const accepted=await f.service.accept(a,booking.id,r.revision,f.key());await f.service.after(accepted.effect);r=await f.bookingStore.get(booking.id);assert.equal(r.scheduling.date,'2026-12-12');assert.equal(r.payment.status,'paid');assert.equal(r.payment.amountPaidCents,paid);assert.equal(r.payment.outstandingCents,0);assert.equal(f.calls.checkout,transactions);assert.equal(f.core.canCheckout(r),false);
});

test('new private HTTP routes enforce verified UID, staff authorization, revisions and document content types',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let claims:any={uid:a.uid,email:a.email,email_verified:true};const handler=createDashboardHandler({accountGuard:async()=>{},getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:async()=>claims}),validCapture:()=>true,clock:()=>f.now});
 const base='/api/kraken-dashboard',p=await invoke(handler,`${base}/bookings/${booking.id}/cancellation-preview`);assert.equal(p.statusCode,200);assert.equal(p.body.data.bookingId,booking.id);assert.equal((await invoke(handler,base+'/admin/cash',{query:{month:'2026-11'}})).statusCode,403);
 const bad=await invoke(handler,`${base}/bookings/${booking.id}/date-change`,{method:'POST',body:{expectedRevision:p.body.data.bookingRevision,input:{requestedStart:'2026-12-12T09:00:00Z',message:'Synthetic new date'}},headers:{'If-Match':'"999"'}});assert.equal(bad.statusCode,412);
 let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_payment',method:'bank_transfer',amountCents:56000,paidAt:new Date(f.now).toISOString(),reference:'TEST API receipt',confirmed:true});let pdf=await invoke(handler,`${base}/bookings/${booking.id}/receipt`);assert.equal(pdf.statusCode,200);assert.equal(pdf.headers['Content-Type'],'application/pdf');assert.equal(pdf.headers['Cache-Control'],'private, no-store');assert.equal(pdf.body.subarray(0,4).toString(),'%PDF');
 claims={uid:b.uid,email:b.email,email_verified:true};assert.equal((await invoke(handler,`${base}/bookings/${booking.id}/receipt`)).statusCode,404);claims={uid:admin.uid,email:admin.email,email_verified:true,admin:true};const csv=await invoke(handler,base+'/admin/cash.csv',{query:{month:'2026-11'}});assert.equal(csv.statusCode,200);assert.equal(csv.headers['Content-Type'],'text/csv; charset=utf-8');assert.ok(csv.body.includes('560.00'));
 const note=await invoke(handler,`${base}/admin/customers/${a.uid}/note`,{method:'POST',body:{expectedRevision:1,text:'Private API note'},headers:{'If-Match':'"1"','Idempotency-Key':'api-customer-note'}});assert.equal(note.statusCode,200);
});

test('required account guard fails closed, receives exact admin/profile policy and preserves localized auth errors',async()=>{
 const f=fixture();let claims:any={uid:a.uid,email:a.email,email_verified:true},optionsSeen:any[]=[];
 const create=(accountGuard:any)=>createDashboardHandler({accountGuard,getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin:'https://kraken.example'}),getAuth:async()=>({verifyIdToken:async()=>claims}),validCapture:()=>true,clock:()=>f.now});
 const missing=await invoke(create(undefined),'/api/kraken-dashboard/dashboard');assert.equal(missing.statusCode,503);assert.equal(missing.body.error.code,'ACCOUNT_SECURITY_NOT_CONFIGURED');
 const handler=create(async(_req:any,_claims:any,options:any)=>{optionsSeen.push(options);if(options.admin)throw new AccountAuthError('TOTP_REQUIRED',403);});
 const denied=await invoke(handler,'/api/kraken-dashboard/admin/cash',{query:{month:'2026-11'},headers:{'X-Kraken-Language':'en'}});assert.equal(denied.statusCode,403);assert.equal(denied.body.error.code,'TOTP_REQUIRED');assert.match(denied.body.error.message,/authenticator app/);assert.deepEqual(optionsSeen.at(-1),{admin:true,allowUnverified:false});
 claims={...claims,admin:true};assert.equal((await invoke(handler,'/api/kraken-dashboard/dashboard')).body.error.code,'TOTP_REQUIRED');claims={uid:a.uid,email:a.email,email_verified:false};
 await invoke(handler,'/api/kraken-dashboard/profile',{method:'PATCH',body:{input:{name:a.name,phone:'',locale:'de'}}});assert.deepEqual(optionsSeen.at(-1),{admin:false,allowUnverified:true});
 await invoke(handler,'/api/kraken-dashboard/dashboard');assert.deepEqual(optionsSeen.at(-1),{admin:false,allowUnverified:false});
 for(const [language,word]of [['de','bestätigen'],['en','verify'],['es','Verifique'],['pt','Verifique'],['it','Verifichi'],['fr','vérifier']]){const r=await invoke(create(async()=>{throw new AccountAuthError('EMAIL_VERIFICATION_REQUIRED',403);}),'/api/kraken-dashboard/dashboard',{headers:{'X-Kraken-Language':language}});assert.ok(r.body.error.message.includes(word));}
});

test('account-erasure transaction fence rejects new mutations and idempotent replays after data was erased',async()=>{
 const secret='isolated-erasure-secret-at-least-32-characters',f=fixture({erasureSecret:secret}),key=f.key(),saved=await f.service.property(a,key,home),deletionId=crypto.createHmac('sha256',secret).update(a.uid).digest('hex');
 f.values.set('kraken_account_deletions/'+deletionId,{status:'data_erased'});
 await assert.rejects(f.service.property(a,key,home),{code:'ACCOUNT_DELETION_PENDING'});await assert.rejects(f.service.profile(a,f.key(),{name:a.name,phone:'',locale:'de'}),{code:'ACCOUNT_DELETION_PENDING'});assert.equal((await f.store.list(C.properties)).length,1);assert.equal((await f.store.get(C.properties,saved.data.id)).revision,1);
});

test('a customer-controlled TEST name permits archiving but cannot hide genuine LIVE money or claim a TEST receipt',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_payment',method:'bank_transfer',amountCents:56000,paidAt:new Date(f.now).toISOString(),reference:'Synthetic live-model bank fixture',confirmed:true});await f.bookingStore.mutate(booking.id,row=>({...row,customer:{...row.customer,name:'TEST example supplied by customer'}}));r=await f.bookingStore.get(booking.id);const dto=bookingDTO(r,f.now,true);assert.equal(dto.isTest,false);assert.equal(dto.canArchiveTest,true);assert.equal((await f.service.cash(admin,'2026-11') as any).receivedCents,56000);await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'archive_test',confirmed:true});assert.equal((await f.service.cash(admin,'2026-11') as any).receivedCents,56000);
});

test('receipt snapshot has a nested financial allowlist and cannot be changed by a later payment or private profile edit',async()=>{
 const f=fixture(),{booking}=await f.request();await f.confirm(booking.id);let r=await f.bookingStore.get(booking.id);const result=await f.service.admin(admin,booking.id,r.revision,f.key(),{type:'record_payment',method:'bank_transfer',amountCents:56000,paidAt:new Date(f.now).toISOString(),reference:'FIRST PAYMENT',confirmed:true});
 const queued=await f.bookingStore.getMail(result.effect.jobId);assert.equal(queued.receiptSnapshot.payment.amountPaidCents,56000);
 r=await f.bookingStore.get(booking.id);r.customer.phone='PRIVATE PHONE';r.customer.internalNote='PRIVATE CUSTOMER NOTE';r.dashboard.internalNote='PRIVATE STAFF NOTE';r.payment.secret='PRIVATE SECRET';r.payment.manualPayments[0].notes='PRIVATE PAYMENT NOTE';
 const snapshot=receiptSnapshot(r);assert.equal(JSON.stringify(snapshot).includes('PRIVATE'),false);r.payment.amountPaidCents=60000;r.payment.manualPayments[0].reference='CHANGED LATER';assert.equal(snapshot.payment.amountPaidCents,56000);assert.equal(snapshot.payment.manualPayments[0].reference,'FIRST PAYMENT');
 await f.bookingStore.mutate(booking.id,row=>({...row,payment:{...row.payment,amountPaidCents:60000},workSettlement:{finalTotalCents:60000}}));await f.service.after(result.effect);
 assert.equal(f.calls.emails.length,1);const bytes=Buffer.from(f.calls.emails[0].attachments[0].content,'base64');let content='';const latin=bytes.toString('latin1'),pattern=/stream\r?\n/g;let match:RegExpExecArray|null;
 while((match=pattern.exec(latin))){const end=latin.indexOf('endstream',match.index+match[0].length);if(end<0)break;let data=bytes.subarray(match.index+match[0].length,end);if(data[data.length-1]===10)data=data.subarray(0,-1);try{content+=inflateSync(data).toString('latin1');}catch{/* A non-compressed PDF stream is not relevant here. */}pattern.lastIndex=end+9;}
 assert.ok(content.includes('CHF 560.00'));assert.equal(content.includes('CHF 600.00'),false);const saved=await f.bookingStore.getMail(result.effect.jobId);assert.equal(saved.prepared.attachments[0].content,f.calls.emails[0].attachments[0].content);assert.equal(saved.receiptSnapshot.payment.amountPaidCents,56000);
});

test('A4 windows guest adoption preserves a partial real address and blocks all pricing until the customer completes unknown home fields',async()=>{
 const f=fixture(),selection=defaultSelection('windows'),guest=await f.core.create({selection,customer:{name:a.name,email:a.email,phone:'+41770000000',address:'Actualweg 7',postalCode:'8203',city:'Schaffhausen'},requestedDate:'2026-12-10',requestedTime:'10:00',language:'de',notes:'Synthetic windows guest',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,acceptedTotalCents:calculatePrice(selection).totalCents,idempotencyKey:'isolated-windows-claim-key'});
 const data=await f.service.load(a),property=data.properties[0];assert.equal(data.bookings.length,1);assert.equal(data.bookings[0].id,guest.bookingId);assert.equal(property.street,'Actualweg');assert.equal(property.number,'7');assert.equal(property.postalCode,'8203');assert.equal(property.city,'Schaffhausen');assert.equal(property.favoriteService,'windows');assert.equal(property.snapshotIncomplete,true);assert.equal(property.rooms,0);assert.equal(property.areaM2,0);assert.equal(property.bathrooms,0);assert.deepEqual(property.incompleteFields,['type','rooms','areaM2','bathrooms']);
 const scope={extras:[],notes:'',selection},input={propertyId:property.id,service:'windows',scope,locale:'de'};
 await assert.rejects(f.service.quote(a,f.key(),input),{code:'PROPERTY_INCOMPLETE'});
 // Even an otherwise genuine stored quote cannot bypass a newly imported incomplete home.
 const quoteId='synthetic-partial-quote';f.values.set(C.quotes+'/'+quoteId,{id:quoteId,ownerUid:a.uid,propertyRevision:1,input,expiresAt:new Date(f.now+60000).toISOString()});await assert.rejects(f.service.request(a,f.key(),{...input,quoteId,requestedStart:requested,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true}),{code:'PROPERTY_INCOMPLETE'});assert.equal((await f.store.list(C.bookings)).length,1);
 const completed=await f.service.property(a,f.key(),{...home,name:property.name,street:property.street,number:property.number,postalCode:property.postalCode,city:property.city,favoriteService:'windows'},property.id,property.revision);assert.equal(completed.data.snapshotIncomplete,undefined);assert.equal(completed.data.incompleteFields,undefined);const q=await f.service.quote(a,f.key(),input);assert.equal(q.data.price.totalCents,calculatePrice(selection).totalCents);assert.equal(q.data.requiresReview,false);
 await f.service.load(a);assert.equal((await f.store.list(C.properties)).length,1);
});
