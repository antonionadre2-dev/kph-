import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import express from 'express';
import {createHash} from 'node:crypto';
import {createCustomerDashboardTestRuntime,CUSTOMER_TEST_ADMIN,CUSTOMER_TEST_HOME,customerTestGeocode} from './helpers/dashboard-customer-runtime.ts';
import {DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createDashboardHandler} from '../server/dashboard.ts';
import {createDashboardLocalityValidator} from '../server/dashboard-locality.ts';
import {postcodeLocalityMatches} from '../src/dashboard/locality.ts';
import {defaultSelection} from '../src/booking/pricing.ts';
import {BOOKING_TERMS_VERSION} from '../server/booking.ts';

const clone=<T>(value:T):T=>structuredClone(value);
const proof=(f:Awaited<ReturnType<typeof createCustomerDashboardTestRuntime>>)=>({confirmGuestIdentity:()=>f.auth.getUser(f.actor.uid)});
const guest=(f:Awaited<ReturnType<typeof createCustomerDashboardTestRuntime>>)=>f.values.get(C.bookings+'/test-guest-one');

test('only a current verified, enabled, matching server identity may link an original guest booking',async()=>{
  for(const change of [{uid:'other-user'},{email:'other@example.test'},{emailVerified:false},{disabled:true},{disabled:undefined}]){
    const f=await createCustomerDashboardTestRuntime(),before=clone(guest(f));
    await assert.rejects(f.dashboard.load(f.actor,{confirmGuestIdentity:async()=>({...await f.auth.getUser(f.actor.uid),...change})}),{code:'SESSION_REQUIRED'});
    assert.deepEqual(guest(f),before);assert.equal(f.metrics.writes,0);assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
  }
  const f=await createCustomerDashboardTestRuntime();
  await assert.rejects(f.dashboard.load({...f.actor,verified:false},proof(f)),{code:'EMAIL_VERIFICATION_REQUIRED'});
  assert.equal(f.metrics.reads.length,0);assert.equal(f.metrics.writes,0);
});

test('linking is explicit to the trusted handler, atomic, audited once and preserves every commercial snapshot',async()=>{
  const f=await createCustomerDashboardTestRuntime(),before=clone(guest(f));
  assert.equal((await f.dashboard.load(f.actor)).bookings.length,2);
  assert.equal(guest(f).ownerUid,undefined);
  const [first,retry]=await Promise.all([f.dashboard.load(f.actor,proof(f)),f.dashboard.load(f.actor,proof(f))]);
  for(const data of [first,retry])assert.equal(data.bookings.filter(row=>row.id==='test-guest-one').length,1);
  const after=guest(f);
  assert.equal(after.ownerUid,f.actor.uid);assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.accountLink,{version:1,source:'verified_email',uid:f.actor.uid,linkedAt:new Date(f.clock()).toISOString()});
  for(const key of Object.keys(before))if(key!=='revision')assert.deepEqual(after[key],before[key],key+' changed during a technical link');
  const audit=[...f.values.entries()].filter(([key,value])=>key.startsWith(C.audit+'/')&&value.action==='guest_account_linked');
  assert.equal(audit.length,1);assert.equal(audit[0][1].ownerUid,f.actor.uid);assert.equal(audit[0][1].source,'verified_email');
  f.resetMetrics();await f.dashboard.load(f.actor,proof(f));assert.equal(f.metrics.writes,0);
  assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
});

test('fresh transaction reads cannot steal an owned record or follow a changed email',async()=>{
  for(const change of [{ownerUid:'different-customer'},{ownerUid:''},{customer:{...CUSTOMER_TEST_HOME,email:'other@example.test'}}]){
    const f=await createCustomerDashboardTestRuntime();
    const data=await f.dashboard.load(f.actor,{confirmGuestIdentity:async()=>{
      f.values.set(C.bookings+'/test-guest-one',{...guest(f),...change});return f.auth.getUser(f.actor.uid);
    }});
    assert.ok(!data.bookings.some(row=>row.id==='test-guest-one'));
    assert.equal(f.metrics.writes,0);assert.equal(guest(f).accountLink,undefined);
  }
});

test('TEST guest adoption cannot claim LIVE, malformed or conflicting records',async()=>{
  const f=await createCustomerDashboardTestRuntime();
  for(const [id,patch] of [['guest-live',{mode:'live'}],['guest-invalid-owner',{ownerUid:''}],['guest-invalid-revision',{revision:0}],['guest-other-email',{customer:{...guest(f).customer,email:'other@example.test'}}]] as const){
    f.values.set(C.bookings+'/'+id,{...clone(guest(f)),bookingId:id,...patch});
  }
  const data=await f.dashboard.load(f.actor,proof(f));
  assert.equal(data.bookings.length,3);
  for(const id of ['guest-live','guest-invalid-owner','guest-invalid-revision','guest-other-email'])assert.equal(f.values.get(C.bookings+'/'+id).accountLink,undefined);
  const other={...f.actor,uid:'other-customer'};
  await assert.rejects(f.dashboard.load(other,{confirmGuestIdentity:async()=>({...await f.auth.getUser(f.actor.uid),uid:other.uid,disabled:true})}),{code:'SESSION_REQUIRED'});
});

test('a removed owner field cannot turn an already associated account record back into an original guest',async()=>{
  for(const patch of [{accountLink:{version:1,uid:'previous-owner'}},{dashboard:{propertySnapshot:{ownerId:'previous-owner'}}}]){
    const f=await createCustomerDashboardTestRuntime();f.values.set(C.bookings+'/test-guest-one',{...guest(f),...patch});
    const data=await f.dashboard.load(f.actor,proof(f));assert.ok(!data.bookings.some(row=>row.id==='test-guest-one'));
    assert.equal(f.authCalls.fresh,0);assert.equal(f.metrics.writes,0);
  }
});

test('a newly linked guest keeps the exact original TEST invoice, PDF, agreement hash and counter',async()=>{
  const f=await createCustomerDashboardTestRuntime();
  const record={...clone(f.records.future),bookingId:'guest-original-invoice',reference:'K-TEST-ORIGINAL'};delete(record as any).ownerUid;delete(record as any).dashboard;
  f.values.set(C.bookings+'/'+record.bookingId,record);
  const invoice=await f.invoices.issue(CUSTOMER_TEST_ADMIN,record.bookingId,record.revision);
  const source=await f.invoices.getInternalDocumentSource(invoice.id),original=await f.invoiceDocuments.getOrCreate(source,'invoice');
  assert.ok(!(await f.invoices.list(f.actor)).some(row=>row.id===invoice.id));
  const counters=clone([...f.values.entries()].filter(([key])=>key.startsWith('kraken_test_invoice_counters/')));
  await f.dashboard.load(f.actor,proof(f));
  assert.ok((await f.invoices.list(f.actor)).some(row=>row.id===invoice.id));
  const after=await f.invoices.getDocumentSource(f.actor,invoice.id);
  assert.equal(after.agreementHash,source.agreementHash);
  assert.deepEqual((await f.invoiceDocuments.getOrCreate(after,'invoice')).bytes,original.bytes);
  assert.deepEqual([...f.values.entries()].filter(([key])=>key.startsWith('kraken_test_invoice_counters/')),counters);
  assert.equal(f.values.get('kraken_test_invoices/'+invoice.id).ownerUid,null);
  assert.deepEqual(await f.invoices.list({...f.actor,uid:'wrong-user'}),[]);
  assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
});

test('customer history batches projected mail queries, with no unrelated or prepared mail payload',async()=>{
  const f=await createCustomerDashboardTestRuntime({latencyMs:2});
  for(let index=0;index<14;index++){
    const id='owned-history-'+index,job='mail-history-'+index;
    f.values.set(C.bookings+'/'+id,{...clone(f.records.future),bookingId:id,reference:'K-TEST-'+index,privateProviderBlob:'not returned'});
    f.values.set(C.mail+'/'+createHash('sha256').update(job).digest('hex'),{id:job,bookingId:id,status:'sent',createdAt:f.clock(),kind:'request',prepared:{html:'SECRET-PREPARED-BODY'},notification:{templateId:'support_received',languageSnapshot:{language:'de'}}});
    f.values.set(C.messages+'/message-'+index,{id:'message-'+index,bookingId:id,ownerUid:f.actor.uid,author:'customer',text:'TEST question '+index,createdAt:new Date(f.clock()).toISOString(),delivery:'queued',locale:'de',mailJobId:job});
    f.values.set(C.audit+'/audit-'+index,{id:'audit-'+index,bookingId:id,ownerUid:f.actor.uid,action:'requested',actor:f.actor.uid,isTest:true,createdAt:new Date(f.clock()).toISOString(),technicalPrivateSnapshot:'not returned'});
  }
  f.resetMetrics();const data=await f.dashboard.load(f.actor);
  assert.equal(data.messages.length,14);assert.ok(data.messages.every(row=>row.delivery==='sent'));
  assert.ok(f.metrics.peak>1&&f.metrics.peak<=8,'mail fanout must remain bounded alongside the two history queries');
  const history=f.metrics.reads.filter(read=>read.kind==='query'&&[C.messages,C.audit,C.mail,C.bookings].includes(read.collection));
  assert.ok(history.every(read=>Array.isArray(read.fields)&&read.fields.length>0));
  assert.ok(history.filter(read=>read.collection===C.messages||read.collection===C.audit).every(read=>read.filters[0][1]==='in'));
  const mail=history.filter(read=>read.collection===C.mail);assert.equal(mail.length,1);assert.equal(mail[0].filters[0][1],'in');
  assert.doesNotMatch(JSON.stringify(data),/SECRET-PREPARED-BODY|technicalPrivateSnapshot|privateProviderBlob/);
});

test('customer mail batches thirty owned IDs, preserves delivery metadata and keeps six queries in flight',async()=>{
 const f=await createCustomerDashboardTestRuntime({latencyMs:1}),ids=Array.from({length:200},(_,index)=>'customer-mail-order-'+index);
 ids.forEach((bookingId,index)=>f.values.set(C.mail+'/customer-mail-'+index,{id:'customer-mail-'+index,bookingId,status:'sent',delivery:{state:'delivered',at:f.clock()},prepared:{private:'PRIVATE-PREPARED-BODY'},notification:{templateId:'support_received',data:{private:'PRIVATE-NOTIFICATION-DATA'},languageSnapshot:{language:'de'}}}));
 f.values.set(C.mail+'/foreign-mail',{id:'foreign-mail',bookingId:'another-customer-order',status:'queued'});
 f.resetMetrics();const rows=await f.store.customerMailForBookings([...ids,ids[0]]);
 assert.equal(rows.length,200);assert.equal(f.metrics.reads.length,7);assert.ok(f.metrics.peak>1&&f.metrics.peak<=6);
 assert.ok(f.metrics.reads.every(read=>read.kind==='query'&&read.collection===C.mail&&read.filters[0][0]==='bookingId'&&read.filters[0][1]==='in'&&read.filters[0][2].length<=30&&read.bound===50));
 assert.ok(rows.every(row=>row.delivery.state==='delivered'));assert.doesNotMatch(JSON.stringify(rows),/PRIVATE-PREPARED-BODY|PRIVATE-NOTIFICATION-DATA|foreign-mail/);
 f.resetMetrics();assert.deepEqual(await f.store.customerMailForBookings([]),[]);assert.equal(f.metrics.reads.length,0);
 await assert.rejects(f.store.customerMailForBookings(Array.from({length:501},(_,index)=>'test-'+index)),{code:'DATASET_LIMIT_REACHED'});
 await assert.rejects(f.store.customerMailForBookings(['../another-customer-order']),{code:'DATASET_LIMIT_REACHED'});
 assert.equal(f.metrics.writes,0);assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
});

test('a fifty-row mixed batch replaces incomplete buckets without duplicate or missing mail',async()=>{
 const f=await createCustomerDashboardTestRuntime({latencyMs:1}),ids=['mixed-a','mixed-b','mixed-c'];
 for(let index=0;index<25;index++)for(const bookingId of ids){const id=bookingId+'-'+index;f.values.set(C.mail+'/'+id,{id,bookingId,status:'sent'});}
 const expected=(await Promise.all(ids.map(id=>f.store.customerMailForBooking(id)))).flat();
 f.resetMetrics();const rows=await f.store.customerMailForBookings(ids);
 assert.deepEqual(rows,expected);assert.equal(rows.length,75);assert.equal(new Set(rows.map(row=>row.id)).size,75);
 assert.equal(f.metrics.reads.filter(read=>read.filters[0][1]==='in').length,1);
 assert.equal(f.metrics.reads.filter(read=>read.filters[0][1]==='==').length,3);
 assert.ok(f.metrics.reads.every(read=>read.bound===50));assert.ok(f.metrics.peak<=6);assert.equal(f.metrics.writes,0);
});

test('a saturated shared mail query preserves every booking and the previous fifty-row limit',async()=>{
 const f=await createCustomerDashboardTestRuntime({latencyMs:1}),ids=Array.from({length:65},(_,index)=>'customer-large-history-'+index);
 // Saturate all three groups before other booking mail is encountered. This
 // also exercises the shared fallback pool rather than a pool for each group.
 for(const groupStart of [0,30,60])for(let index=0;index<520;index++)f.values.set(C.mail+'/large-'+groupStart+'-'+index,{id:'large-'+groupStart+'-'+index,bookingId:ids[groupStart],status:'sent'});
 for(const bookingId of ids)f.values.set(C.mail+'/tail-'+bookingId,{id:'tail-'+bookingId,bookingId,status:'queued'});
 const expected=(await Promise.all(ids.map(id=>f.store.customerMailForBooking(id)))).flat();
 f.resetMetrics();const rows=await f.store.customerMailForBookings(ids);
 assert.deepEqual(rows,expected);assert.equal(rows.length,3*50+62);assert.ok(f.metrics.peak<=6);
 assert.equal(f.metrics.reads.filter(read=>read.filters[0][1]==='in').length,3);
 assert.equal(f.metrics.reads.filter(read=>read.filters[0][1]==='==').length,62);
 assert.equal(rows.filter(row=>row.bookingId===ids[0]).length,50);assert.ok(rows.some(row=>row.bookingId===ids.at(-1)));
 assert.equal(f.metrics.writes,0);assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
});

test('the authenticated GET keeps revoked-token verification and exposes only fixed nonidentifying timing phases',async()=>{
  const f=await createCustomerDashboardTestRuntime(),app=express();
  app.use(createDashboardHandler({getRuntime:async()=>f.runtime,getAuth:async()=>f.auth,validCapture:()=>false,clock:f.clock}));
  const server=createServer(app);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const address=server.address();assert.ok(address&&typeof address==='object');
    const response=await fetch('http://127.0.0.1:'+address.port+'/api/kraken-dashboard/dashboard?uid=wrong-user&email=other@example.test',{headers:{Authorization:'Bearer '+f.token}});
    assert.equal(response.status,200);assert.match(response.headers.get('cache-control')!,/private, no-store/);
    const timing=response.headers.get('server-timing')!;
    assert.match(timing,/^(?:(?:runtime|auth|account|records|guest_link|history|app);dur=\d+\.\d(?:, )?)+$/);
    assert.ok(!timing.includes(f.actor.uid)&&!timing.includes(f.actor.email));
    const data=(await response.json()).data;assert.equal(data.session.uid,f.actor.uid);assert.equal(data.bookings.length,3);
    assert.deepEqual(f.authCalls,{verify:1,fresh:1});
    const second=await fetch('http://127.0.0.1:'+address.port+'/api/kraken-dashboard/dashboard',{headers:{Authorization:'Bearer '+f.token}});
    assert.equal(second.status,200);assert.deepEqual(f.authCalls,{verify:2,fresh:1},'fresh email proof is needed only while an original guest is eligible');
    assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});

test('postcode and city use actual shared postcode candidates; mismatches and unavailable lookups remain unsaved',async()=>{
  assert.equal(postcodeLocalityMatches('8802','Zürich',customerTestGeocode('8802')),false);
  assert.equal(postcodeLocalityMatches('8802','  kílchberg zh ',customerTestGeocode('8802')),true);
  assert.equal(postcodeLocalityMatches('8001','Zúrich',customerTestGeocode('8001')),true);
  assert.equal(postcodeLocalityMatches('8802','Kilchberg',customerTestGeocode('8001')),false);
  const f=await createCustomerDashboardTestRuntime(),{id,ownerId,revision,archived,...input}=CUSTOMER_TEST_HOME;
  await assert.rejects(f.dashboard.property(f.actor,'mismatch-property-key',{...input,postalCode:'8802',city:'Zürich'}),{code:'POSTCODE_LOCALITY_MISMATCH'});
  await assert.rejects(f.dashboard.property(f.actor,'unknown-property-key',{...input,postalCode:'9999',city:'Unknown'}),{code:'POSTCODE_LOCALITY_UNAVAILABLE'});
  assert.equal(f.metrics.writes,0);
  assert.equal((await f.dashboard.property(f.actor,'valid-property-key',{...input,postalCode:'8802',city:'Kilchberg'})).data.city,'Kilchberg');
});

test('server locality verification uses only a postcode, bounds responses/time and coalesces the same public lookup',async()=>{
  const calls:string[]=[];
  const validate=createDashboardLocalityValidator({fetcher:async(input)=>{calls.push(String(input));return Response.json({results:[{id:1,attrs:{origin:'zipcode',label:'8802 <b>Kilchberg (ZH)</b>',lon:8.54,lat:47.32}}]});}});
  await Promise.all([validate('8802','Kilchberg'),validate('8802','Kilchberg ZH')]);
  assert.equal(calls.length,1);const url=new URL(calls[0]);assert.equal(url.searchParams.get('searchText'),'8802');assert.equal(url.searchParams.get('origins'),'zipcode');assert.ok(!calls[0].includes('Kilchberg'));
  await assert.rejects(validate('8802','Zürich'),{code:'POSTCODE_LOCALITY_MISMATCH'});assert.equal(calls.length,1);
  for(const fetcher of [async()=>Response.json({results:[]}),async()=>new Response('x'.repeat(100)),async()=>new Promise<Response>(()=>{})]){
    const unavailable=createDashboardLocalityValidator({fetcher:fetcher as typeof fetch,maxBytes:50,timeoutMs:5});
    await assert.rejects(unavailable('8802','Kilchberg'),{code:'POSTCODE_LOCALITY_UNAVAILABLE'});
  }
});

test('customer appointment requests use half-hour slots while preserving the public appointment rule and price engine',async()=>{
  const f=await createCustomerDashboardTestRuntime(),input={propertyId:CUSTOMER_TEST_HOME.id,service:'moveout',scope:{extras:[],notes:'TEST appointment'},locale:'de'};
  const quote=await f.dashboard.quote(f.actor,'half-hour-quote-key',input);
  const request={...input,quoteId:quote.data.id,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true};
  await assert.rejects(f.dashboard.request(f.actor,'quarter-hour-rejected',{...request,requestedStart:'2026-12-17T08:15:00Z'}),{code:'INVALID_DATE'});
  const accepted=await f.dashboard.request(f.actor,'half-hour-accepted',{...request,requestedStart:'2026-12-17T08:30:00Z'});
  assert.equal(accepted.data.requestedStart,'2026-12-17T08:30:00.000Z');
  assert.equal(accepted.data.price.totalCents,quote.data.price.totalCents);assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
});

test('explicit moving quantities are validated by the shared engine without converting operator review into an automatic price',async()=>{
  const f=await createCustomerDashboardTestRuntime(),input={propertyId:CUSTOMER_TEST_HOME.id,service:'moving',scope:{extras:[],notes:'TEST move',selection:{...defaultSelection('moving'),team:2,estimatedHours:3,distanceKm:20}},locale:'de'};
  const valid=await f.dashboard.quote(f.actor,'moving-valid-selection',input);assert.equal(valid.data.requiresReview,true);assert.equal(valid.data.price.totalCents,null);
  for(const selection of [{...input.scope.selection,team:3},{...input.scope.selection,estimatedHours:-1},{...input.scope.selection,boxes:-1}])await assert.rejects(f.dashboard.quote(f.actor,'moving-invalid-'+String(selection.team)+'-'+String(selection.estimatedHours)+'-'+String(selection.boxes),{...input,scope:{...input.scope,selection}}),{code:'INVALID_SELECTION'});
});

test('staff never triggers customer adoption and its new mail metadata reads stay scoped and projected',async()=>{
  const f=await createCustomerDashboardTestRuntime();
  const data=await f.dashboard.load(CUSTOMER_TEST_ADMIN,{confirmGuestIdentity:async()=>{throw Error('No customer adoption for staff');}});
  assert.equal(data.session.role,'admin');assert.equal(data.bookings.length,3);assert.equal(guest(f).ownerUid,undefined);
  assert.equal(f.metrics.writes,0);
  const queries=f.metrics.reads.filter(read=>read.kind==='query'),mail=queries.filter(read=>read.collection===C.mail);
  const staffMetadata=['kraken_chat_conversations','kraken_admin_customer_notes'];
  assert.ok(queries.filter(read=>read.collection!==C.mail&&!staffMetadata.includes(read.collection)).every(read=>read.fields===undefined));
  assert.ok(queries.filter(read=>staffMetadata.includes(read.collection)).every(read=>Array.isArray(read.fields)&&!read.fields.includes('prepared')&&!read.fields.includes('photos')));
  assert.ok(mail.length>0);assert.ok(mail.every(read=>Array.isArray(read.fields)&&read.filters.some(([field,op]:any[])=>field==='bookingId'&&op==='in')));
  assert.ok(mail.every(read=>!read.fields.some((field:string)=>['notification.data','prepared','message','customer','authorisedLinks'].includes(field))));
  assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
});

test('staff mail metadata batches thirty booking IDs, uses getAll for missing IDs and refuses over 500 rows',async()=>{
 const f=await createCustomerDashboardTestRuntime({latencyMs:1}),ids=Array.from({length:200},(_,index)=>'test-mail-order-'+index),jobIds=ids.map(id=>id+':confirmation');
 ids.forEach((bookingId,index)=>f.values.set(C.mail+'/'+createHash('sha256').update(jobIds[index]).digest('hex'),{id:jobIds[index],bookingId,kind:'payment_ready',status:'sent',providerId:'synthetic-provider-'+index,delivery:{state:'delivered',at:f.clock()},createdAt:f.clock(),prepared:{private:'must-not-leave-store'},notification:{templateId:'payment_requested',data:{private:'must-not-leave-store'},languageSnapshot:{language:'de'}}}));
 f.resetMetrics();const rows=await f.store.adminMailForBookings(ids);
 assert.equal(rows.length,200);assert.equal(f.metrics.reads.filter(read=>read.kind==='query').length,7);assert.ok(f.metrics.peak<=6);assert.ok(f.metrics.peak>1);
 assert.ok(f.metrics.reads.every(read=>read.filters[0][0]==='bookingId'&&read.filters[0][1]==='in'&&read.filters[0][2].length<=30));assert.doesNotMatch(JSON.stringify(rows),/must-not-leave-store|prepared/);assert.equal(rows[0].delivery.state,'delivered');
 f.resetMetrics();const selected=await f.store.adminMailJobs(jobIds);assert.equal(selected.length,200);assert.equal(f.metrics.reads.length,2);assert.ok(f.metrics.reads.every(read=>read.kind==='getAll'&&read.count<=100));assert.doesNotMatch(JSON.stringify(selected),/must-not-leave-store|prepared/);
 for(let index=0;index<501;index++)f.values.set(C.mail+'/test-limit-'+index,{id:'test-limit-'+index,bookingId:'test-over-limit',status:'queued'});
 await assert.rejects(f.store.adminMailForBookings(['test-over-limit']),{code:'DATASET_LIMIT_REACHED'});
 await assert.rejects(f.store.adminMailForBookings(Array.from({length:501},(_,index)=>'test-'+index)),{code:'DATASET_LIMIT_REACHED'});
 assert.equal(f.metrics.writes,0);assert.deepEqual(f.providers,{checkout:0,refund:0,email:0});
});
