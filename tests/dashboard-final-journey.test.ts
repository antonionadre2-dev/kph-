import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import express from 'express';
import sharp from 'sharp';
import {createPhase4ReviewRuntime,PHASE4_REVIEW_CLOCK,phase4ReviewToken} from './helpers/dashboard-phase4-review-runtime.ts';
import {createBookingService,validateAppointment} from '../server/booking.ts';
import {createDashboardService} from '../server/dashboard-service.ts';
import {createChatMediaIngestRoutes} from '../server/chat-media-ingest.ts';
import {CHAT_MEDIA_COLLECTIONS} from '../server/chat-media-service.ts';
import {createBookingInvoicesService} from '../server/booking-invoices.ts';
import {createFirestoreBookingInvoiceStore} from '../server/booking-invoice-store.ts';
import {createBookingInvoiceDocuments,createFirestoreBookingInvoiceArchive} from '../server/booking-invoice-documents.ts';
import {createBookingInvoiceLifecycle} from '../server/booking-invoice-lifecycle.ts';
import {createResendEmailAdapter} from '../server/booking-email.ts';
import {createBookingBankPayments} from '../server/booking-bank-payments.ts';
import {createBookingInvoiceCash} from '../server/booking-invoice-cash.ts';
import {CHAT_COLLECTIONS} from '../server/chat-store.ts';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
import {syntheticBookingBankConfiguration} from './helpers/booking-bank-fixture.ts';

// A local integration test, not proof of delivery or settlement by a provider.
// Memory storage replaces Firestore/Supabase; only the upload ingress uses HTTP,
// on loopback. Payrexx and Resend requests are resolved by explicit local stubs.
test('customer home/photos -> request -> confirmation/invoice -> reminder -> simulated TEST payment/receipt -> contractual cancellation/refund',async()=>{
 const app=express(),server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const address=server.address();assert.ok(address&&typeof address!=='string');
 const origin=`http://127.0.0.1:${address.port}`,base=await createPhase4ReviewRuntime(origin);
 let now=PHASE4_REVIEW_CLOCK;const clock=()=>now,customer=base.actor('customer'),owner=base.actor('owner'),foreign=base.actor('daniel');
 const evidence:any={source:'real domain services and private-upload ingress; synthetic memory/transport only',steps:[],providers:{externalRequests:0,paymentCreates:0,paymentVerifications:0,refundCreates:0,refundVerifications:0,resendStubRequests:0},photos:[],mail:[],documents:[]};
 const step=(name:string,detail:any={})=>evidence.steps.push({name,...detail});
 let refunded=0;
 const payment={
  async create(record:any){assert.equal(record.mode,'test');assert.equal(record.payment.amountDueNowCents,record.payment.totalDueCents);evidence.providers.paymentCreates++;return{id:'synthetic-test-gateway',link:'https://payment.example.test/checkout/final-journey'};},
  async verify(record:any){assert.equal(record.checkout.gatewayId,'synthetic-test-gateway');evidence.providers.paymentVerifications++;return{status:'test_paid',transactionId:'990042'};},
  async refund(record:any,amount:number){assert.equal(record.mode,'test');assert.equal(record.payment.transactionId,'990042');evidence.providers.refundCreates++;refunded+=amount;},
  async verifyRefund(_record:any,target:number){evidence.providers.refundVerifications++;assert.equal(refunded,target);return{verified:true,refundedCents:refunded,id:'synthetic-test-refund'};},
 };
 const resendAdapter=createResendEmailAdapter('synthetic-not-a-real-key',async(url,options)=>{
  assert.equal(String(url),'https://api.resend.com/emails');
  const body=JSON.parse(String(options?.body));assert.deepEqual(body.to,[customer.email]);
  assert.match(new Headers(options?.headers).get('Idempotency-Key')||'',/^kraken-booking:/);
  evidence.providers.resendStubRequests++;
  evidence.mail.push({subject:body.subject,language:body.headers?.['Content-Language'],attachments:(body.attachments||[]).map((a:any)=>({filename:a.filename,bytes:Buffer.from(a.content,'base64').length})),delivery:'LOCAL STUB ACCEPTED — not externally delivered'});
  return Response.json({id:`10000000-0000-4000-8000-${String(evidence.providers.resendStubRequests).padStart(12,'0')}`});
 },clock);
 // Exercise durable runDue delivery at the exact reminder time; do not pretend
 // that an external scheduling service or permanent executor has run here.
 const sendEmail=(message:any)=>resendAdapter(message);
 const core=createBookingService({store:base.bookingStore,mode:'test',origin:'https://journey.example.test',clock,tokenSecret:'final-journey-local-test-only-secret-32characters',payment,sendEmail,emailCollectionEnabled:true,paymentNotificationsEnabled:true});
 const invoiceStore=createFirestoreBookingInvoiceStore(base.memory.db);
 const invoices=createBookingInvoicesService({store:invoiceStore,bookingService:core,mode:'test',clock,bankConfiguration:syntheticBookingBankConfiguration()});
 const documents=createBookingInvoiceDocuments({archive:createFirestoreBookingInvoiceArchive(base.memory.db),clock});
 const lifecycle=createBookingInvoiceLifecycle({invoices,store:invoiceStore,documents});core.setInvoiceIntegration(lifecycle);
 const dashboard=createDashboardService({store:base.store,bookingStore:base.bookingStore,bookingService:core,origin:'https://journey.example.test',mode:'test',paymentReady:true,emailReady:true,emailReplies:true,allowedCheckoutOrigins:['https://payment.example.test'],validateAppointment,clock,invoicesEnabled:true,onInvoiceConfirmed:lifecycle.capture});
 dashboard.setIntakePhotoSnapshotter(input=>base.media.snapshotBookingPhotos(input));
 const networkFetch=globalThis.fetch;
 app.use(createChatMediaIngestRoutes({getRuntime:async()=>({mode:'test',origin,mediaConfig:base.mediaConfig,mediaStorage:base.mediaStorage,mediaStore:base.mediaStore}),getAuth:async()=>base.auth,validCapture:()=>true,clock:()=>PHASE4_REVIEW_CLOCK}));
 try{
  globalThis.fetch=((input,options)=>{const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);if(url.origin!==origin){evidence.providers.externalRequests++;throw Error('EXTERNAL_NETWORK_BLOCKED_IN_FINAL_TEST');}return networkFetch(input,options);}) as typeof fetch;
  const created=await dashboard.property(customer,'final-journey-home',{name:'Final synthetic home',type:'apartment',street:'Fixtureweg',number:'99',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'Synthetic integration record; no real residence.',favoriteService:'moveout'});
  const home=created.data;assert.equal(home.ownerId,customer.uid);step('customer creates home',{revision:home.revision});
  const source=await sharp(await readFile(new URL('./fixtures/phase2-private-photo.svg',import.meta.url))).jpeg().toBuffer();
  const reservations=await base.media.reserveProperty(customer,'final-journey-reserve',home.id,{files:Array.from({length:3},()=>({bytes:source.length,type:'image/jpeg'}))});
  assert.equal(reservations.length,3);
  for(const reservation of reservations){
   const uploaded=await fetch(origin+'/api/kraken-dashboard/chat/media/upload',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+phase4ReviewToken('customer'),'Content-Type':'image/jpeg','X-Kraken-Upload-Ticket':reservation.ticket},body:source});
   const payload:any=await uploaded.json();assert.equal(uploaded.status,200,JSON.stringify(payload));
   const photo=await base.media.finalize(customer,'finalize-'+reservation.id,reservation.id,{receipt:payload.data.receipt});
   assert.equal(photo.id,reservation.id);
   const manifest=await base.mediaStore.get(CHAT_MEDIA_COLLECTIONS.media,photo.id);assert.equal(manifest.state,'attached');assert.equal(manifest.isTest,true);
   await assert.rejects(base.media.access(foreign,photo.id),{code:'NOT_FOUND'});
   const access=await base.media.access(customer,photo.id);assert.ok(access.src.includes('token='));
   const token=new URL(access.src,origin).searchParams.get('token');const content=await base.media.content(photo.id,token);assert.ok(content);
   evidence.photos.push({private:true,ingested:true,finalized:true,foreignAccessDenied:true});
  }
  step('three actual JPEGs reserved, sanitized by ingress and privately finalized',{count:3});
  const scope={extras:[],notes:'Synthetic final journey scope'},quoteInput={propertyId:home.id,service:'moveout',scope,locale:'es'};
  const quote=await dashboard.quote(customer,'final-journey-quote',quoteInput);assert.ok(quote.data.price.totalCents>0);
  const start='2026-12-12T09:00:00.000Z';
  const input={...quoteInput,quoteId:quote.data.id,requestedStart:start,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true,photoIds:reservations.map(r=>r.id)};
  const request=await dashboard.request(customer,'final-journey-request',input),id=request.data.id;
  await dashboard.after(request.effect);
  const replay=await dashboard.request(customer,'final-journey-request',input);assert.equal(replay.data.id,id);
  let record=await base.bookingStore.get(id);assert.equal(record.intakeSnapshot.photos.length,3);assert.equal(record.payment.amountPaidCents,0);
  assert.equal(evidence.mail.length,1);step('request committed once; frozen scope, customer and three private photo snapshots',{mailAcceptedByStub:1});
  const confirmation=await dashboard.admin(owner,id,record.revision,'final-journey-confirm',{type:'confirm',confirmedStart:start,totalCents:quote.data.price.totalCents});
  await dashboard.after(confirmation.effect);
  record=await base.bookingStore.get(id);assert.equal(record.status,'confirmed');assert.equal(record.invoiceDocumentPending,false);
  assert.equal(record.payment.amountDueNowCents,quote.data.price.totalCents);
  const sourceInvoice=await invoices.lookupInternalForBooking(id);assert.ok(sourceInvoice);assert.equal(sourceInvoice.invoice.test,true);assert.equal(sourceInvoice.invoice.locale,'es');
  const invoice=await documents.getOrCreate(sourceInvoice,'invoice');assert.ok(invoice.bytes.subarray(0,4).equals(Buffer.from('%PDF')));
  evidence.documents.push({kind:'invoice',locale:invoice.locale,test:invoice.test,bytes:invoice.size,sha256:invoice.sha256});
  step('owner confirms original fixed price; actual Spanish invoice PDF archived and attached',{totalCents:record.payment.totalDueCents,paymentDueAt:record.payment.paymentDueAt});
  const jobs=await base.bookingStore.listMailForBooking(id),reminder=jobs.find((job:any)=>job.kind==='payment_reminder');assert.ok(reminder);
  assert.equal(reminder.dueAt,Date.parse(record.payment.paymentDueAt)-24*3600000);
  now=reminder.dueAt;
  assert.equal((await core.runDue({jobId:reminder.id,limit:1})).sent,1);
  const beforeRepeat=evidence.mail.length;assert.equal((await core.runDue({jobId:reminder.id,limit:1})).sent,0);assert.equal(evidence.mail.length,beforeRepeat);
  step('durable unpaid reminder dispatched once at due time to local Resend stub',{dueAt:new Date(now).toISOString(),permanentExecutorTested:false});
  record=await base.bookingStore.get(id);
  const checkout=await dashboard.checkout(customer,id,record.revision,'final-journey-checkout');assert.equal(checkout.isTest,true);assert.equal(checkout.url,'https://payment.example.test/checkout/final-journey');
  await core.reconcile(id);
  record=await base.bookingStore.get(id);assert.equal(record.payment.status,'test_paid');assert.equal(record.payment.amountPaidCents,record.payment.totalDueCents);assert.equal(record.payment.outstandingCents,0);
  const paidSource=await invoices.lookupInternalForBooking(id);assert.ok(paidSource);
  const receipt=await documents.getOrCreate(paidSource,'receipt');assert.ok(receipt.bytes.subarray(0,4).equals(Buffer.from('%PDF')));assert.equal(receipt.locale,'es');
  evidence.documents.push({kind:'receipt',locale:receipt.locale,test:receipt.test,bytes:receipt.size,sha256:receipt.sha256});
  assert.ok(evidence.mail.some((m:any)=>m.attachments.length>=2));
  const settledMail=evidence.mail.length;await core.reconcile(id);assert.equal(evidence.providers.paymentCreates,1);assert.equal(evidence.mail.length,settledMail);
  step('TEST callback reconciliation simulated; full payment and original invoice + receipt attachments produced',{status:record.payment.status,noRealPayment:true});
  now=Date.parse(start)-30*3600000;
  const cancelQuote=await dashboard.cancellationQuote(customer,id);assert.equal(cancelQuote.eligible,true);assert.equal(cancelQuote.refundPercent,50);assert.equal(cancelQuote.refundCents+cancelQuote.retainedCents,record.payment.amountPaidCents);
  const cancel=await dashboard.cancelBooking(customer,id,record.revision,'final-journey-cancel',{quoteId:cancelQuote.quoteId,confirmed:true,reason:'Synthetic cancellation 30 hours before appointment.'});await dashboard.after(cancel.effect);
  record=await base.bookingStore.get(id);assert.equal(record.status,'cancelled');
  const refund=await dashboard.admin(owner,id,record.revision,'final-journey-refund',{type:'request_refund',amountCents:cancelQuote.refundCents,reason:'Synthetic approved contractual half refund.'});
  await dashboard.dispatchEffect(refund.effect.id);await dashboard.dispatchEffect(refund.effect.id);
  record=await base.bookingStore.get(id);assert.equal(record.payment.status,'partially_refunded');assert.equal(record.payment.refundedCents,cancelQuote.refundCents);assert.equal(record.payment.outstandingCents,0);assert.equal(evidence.providers.refundCreates,1);
  const refundJob=(await base.bookingStore.listMailForBooking(id)).find((job:any)=>job.notification?.templateId==='refund_issued');assert.ok(refundJob);assert.equal((await core.runDue({jobId:refundJob.id,limit:1})).sent,1);
  step('server computes cancellation at 30h: retains 50%; owner-authorized refund verified once by stub',{refundPercent:cancelQuote.refundPercent,refundedCents:record.payment.refundedCents,retainedCents:cancelQuote.retainedCents});
  // A distinct agreed booking exercises the owner's genuine manual-payment
  // path; no browser-paid flag or invented Payrexx transaction is written.
  const manualQuote=await dashboard.quote(customer,'final-manual-quote',quoteInput);
  const manualStart='2026-12-18T09:00:00.000Z';
  const manualRequest=await dashboard.request(customer,'final-manual-request',{...input,quoteId:manualQuote.data.id,requestedStart:manualStart,photoIds:[]});
  await dashboard.after(manualRequest.effect);
  let manualRecord=await base.bookingStore.get(manualRequest.data.id);
  const manualConfirmation=await dashboard.admin(owner,manualRecord.bookingId,manualRecord.revision,'final-manual-confirm',{type:'confirm',confirmedStart:manualStart,totalCents:manualQuote.data.price.totalCents});await dashboard.after(manualConfirmation.effect);
  manualRecord=await base.bookingStore.get(manualRecord.bookingId);
  const manualSource=await invoices.lookupInternalForBooking(manualRecord.bookingId);assert.ok(manualSource?.bankSnapshot);
  const bankPayments=createBookingBankPayments({store:base.store,mode:'test',bookingService:core,clock});
  const manualKey=randomUUID(),manualInput={expectedRevision:manualRecord.revision,amountCents:manualSource.invoice.totalCents,method:'cash',paidDate:new Date(now).toISOString().slice(0,10),receiptConfirmed:true,note:'SYNTHETIC cash received confirmation; local TEST only.'};
  await assert.rejects(bankPayments.record(customer,manualSource.invoice.id,randomUUID(),manualInput),{code:'FORBIDDEN'});
  const manualPayment=await bankPayments.record(owner,manualSource.invoice.id,manualKey,manualInput);await bankPayments.after(manualPayment.effect);
  const manualMail=evidence.mail.length;const manualReplay=await bankPayments.record(owner,manualSource.invoice.id,manualKey,manualInput);await bankPayments.after(manualReplay.effect);assert.equal(evidence.mail.length,manualMail);
  manualRecord=await base.bookingStore.get(manualRecord.bookingId);assert.equal(manualRecord.payment.status,'test_paid');assert.equal(manualRecord.payment.transactionId,undefined);
  const paidManual=await invoices.get(customer,manualSource.invoice.id);assert.equal(paidManual.payment?.source,'owner_manual');assert.equal(paidManual.payment?.method,'cash');
  const cash=createBookingInvoiceCash({mode:'test',invoices,store:base.store,clock});
  await assert.rejects(cash.export(customer,{month:'2026-12'}),{code:'FORBIDDEN'});
  const cashSummary=await cash.summary(owner,{month:'2026-12'}),csv=await cash.export(owner,{month:'2026-12'});
  assert.equal(cashSummary.totals.receivedCents,cancelQuote.retainedCents+manualSource.invoice.totalCents);assert.equal(cashSummary.totals.refundedCents,cancelQuote.refundCents);assert.ok(csv.content.includes('"cash"'));assert.ok(csv.content.includes(manualSource.invoice.number));
  evidence.cash={mode:'test',filename:csv.filename,sha256:csv.csvHash,totals:cashSummary.totals,customerExportDenied:true};
  step('owner records manual cash payment once; private receipt and same server-cohort CSV agree',{noPayrexxTransactionInvented:true});
  const newCustomer=base.actor('second');assert.equal(await base.mediaStore.get(CHAT_COLLECTIONS.conversations,newCustomer.uid),null);
  const ownerMessage=await base.chat.send(owner,'final-new-recipient-owner',{conversationId:newCustomer.uid,text:'Synthetic owner initiation for a new recipient.',locale:'es'});
  const ownerReplay=await base.chat.send(owner,'final-new-recipient-owner',{conversationId:newCustomer.uid,text:'Synthetic owner initiation for a new recipient.',locale:'es'});assert.deepEqual(ownerReplay,ownerMessage);
  const beforeReply=await base.chat.load(newCustomer,{});assert.equal(beforeReply.conversations[0].id,newCustomer.uid);
  const firstMessage=beforeReply.messages.find((m:any)=>m.author==='admin');assert.ok(firstMessage);
  await base.chat.send(newCustomer,'final-new-recipient-reply',{conversationId:newCustomer.uid,text:'Synthetic customer reply to the same conversation.',locale:'es',replyToMessageId:firstMessage.id});
  const ownerThread=await base.chat.load(owner,{conversationId:newCustomer.uid});assert.ok(ownerThread.conversations.some((c:any)=>c.id===newCustomer.uid));assert.equal(ownerThread.messages.filter((m:any)=>['admin','customer'].includes(m.author)).length,2);assert.equal(ownerThread.messages.find((m:any)=>m.author==='customer')?.replyTo?.id,firstMessage.id);
  await assert.rejects(base.chat.load(foreign,{conversationId:newCustomer.uid}),{code:'NOT_FOUND'});
  step('owner starts new-recipient chat; customer replies in same UID-bound conversation',{messageCount:2,ownerReplayDoesNotDuplicate:true,foreignAccessDenied:true});
  const liveKeys=[...base.memory.values.keys()].filter(key=>/^kraken_(invoices|invoice_documents|invoice_heads|invoice_counters)\//.test(key));assert.deepEqual(liveKeys,[]);
  assert.equal(evidence.providers.externalRequests,0);assert.equal(evidence.providers.paymentCreates,1);assert.equal(evidence.providers.refundCreates,1);
  evidence.result='PASS';evidence.limits=['Memory transaction/query adapter, not deployed Firestore rules or indexes.','Payrexx and Resend accepted synthetic responses only; no external payment, refund or email delivery.','Upload HTTP is loopback with fixture authentication/capture; not physical-device/browser proof.','Reminder executor infrastructure and provider scheduling are not validated by this test.'];
  const output=process.env.KRAKEN_FINAL_JOURNEY_EVIDENCE;if(output){await mkdir(resolve(output,'..'),{recursive:true});await writeFile(output,JSON.stringify(evidence,null,2)+'\n');}
 }finally{globalThis.fetch=networkFetch;server.close();await once(server,'close');}
});
