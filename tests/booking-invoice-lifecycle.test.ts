import test from 'node:test';
import assert from 'node:assert/strict';
import {createBookingInvoiceLifecycle} from '../server/booking-invoice-lifecycle.ts';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
const snapshot={language:'es',source:'selected',version:1};

function fixture(){
 const calls:string[]=[],invoice:any={id:'invoice-one',test:false,totalCents:56000,status:'open',receiptReady:false};
 const source:any={invoice},document:any={documentId:'a'.repeat(64),sha256:'b'.repeat(64),filename:'R-2026-0001-invoice-es.pdf',test:false,locale:'es'};
 let failArchive=false,lookups=true;
 const lifecycle=createBookingInvoiceLifecycle({invoices:{captureConfirmedBooking:async(id,revision)=>{calls.push(`capture:${id}:${revision}`);return invoice;},getInternalDocumentSource:async()=>source,lookupInternalForBooking:async()=>lookups?source:null},
  store:{markDocumentReady:async()=>true,listPending:async()=>[{bookingId:'booking-one',revision:3}],markProcessed:async(id,revision)=>{calls.push(`processed:${id}:${revision}`);return true;}},
  documents:{getOrCreate:async(_source,kind)=>{calls.push('archive:'+kind);if(failArchive)throw new Error('synthetic archive unavailable');return{...document,filename:kind==='receipt'?'R-2026-0001-receipt-es.pdf':document.filename};},hydrate:async(value)=>{calls.push('hydrate');return{filename:value.filename,content:Buffer.from('%PDF-synthetic')};}}});
 return{calls,invoice,lifecycle,source,document,setFail:(value:boolean)=>{failArchive=value;},setLookups:(value:boolean)=>{lookups=value;}};
}
test('a committed confirmation stays pending until its private original PDF has been archived',async()=>{
 const f=fixture();f.setFail(true);assert.deepEqual(await f.lifecycle.runPending(),{processed:0,deferred:1});assert.equal(f.calls.some(value=>value.startsWith('processed:')),false);
 f.setFail(false);assert.deepEqual(await f.lifecycle.runPending(),{processed:1,deferred:0});assert.deepEqual(f.calls.slice(-3),['capture:booking-one:3','archive:invoice','processed:booking-one:3']);
});
test('mail persists bounded archive descriptors then hydrates PDFs only for the same customer and mode',async()=>{
 const f=fixture(),record={bookingId:'booking-one',revision:3,termsVersion:BOOKING_TERMS_VERSION,mode:'live',customer:{email:'customer@example.test'},payment:{model:'full_prepayment',totalDueCents:56000}},job={bookingId:'booking-one',kind:'payment_ready',notification:{languageSnapshot:snapshot,renderData:{pricing:{totalRappen:56000}}}};
 const values=await f.lifecycle.describe(record,job,record.customer.email);assert.deepEqual(values,[f.document]);assert.equal(JSON.stringify(values).includes('%PDF'),false);
 const bytes=await f.lifecycle.hydrate(record,record.customer.email,values);assert.equal(bytes[0].content.subarray(0,4).toString(),'%PDF');
 await assert.rejects(f.lifecycle.describe(record,job,'different@example.test'),{code:'INVOICE_EMAIL_RECIPIENT_MISMATCH'});
 assert.deepEqual(await f.lifecycle.describe(record,{...job,notification:{languageSnapshot:snapshot,renderData:{pricing:{totalRappen:1}}}},record.customer.email),[]);
 await assert.rejects(f.lifecycle.hydrate(record,record.customer.email,[{...f.document,test:true}]),{code:'INVOICE_ATTACHMENT_BINDING_INVALID'});
 assert.deepEqual(await f.lifecycle.describe(record,{...job,kind:'payment_reminder'},record.customer.email),[]);
 assert.deepEqual(await f.lifecycle.describe(record,{...job,kind:'receipt'},record.customer.email),[]);
 f.invoice.receiptReady=true;f.invoice.paymentProof={transactionId:'verified-123',amountCents:56000,verifiedAt:'2026-11-29T12:00:00Z'};
 assert.equal((await f.lifecycle.describe(record,{...job,kind:'receipt'},record.customer.email)).length,2);
 delete f.invoice.paymentProof;f.invoice.status='paid';f.invoice.payment={id:'BANK-TEST-1',amountCents:56000,method:'bank_transfer',paidAt:'2026-11-30',source:'owner_manual'};
 assert.equal((await f.lifecycle.describe(record,{...job,kind:'receipt'},record.customer.email)).length,2);
 f.invoice.payment.source='browser_return';
 assert.deepEqual(await f.lifecycle.describe(record,{...job,kind:'receipt'},record.customer.email),[]);
});

test('missing or conflicting communication snapshots cannot attach a PDF in an administrator/default language',async()=>{
 const f=fixture(),record={bookingId:'booking-one',revision:3,language:'es',termsVersion:BOOKING_TERMS_VERSION,mode:'live',customer:{email:'customer@example.test'},payment:{model:'full_prepayment',totalDueCents:56000}};
 const job={bookingId:record.bookingId,kind:'payment_ready',notification:{languageSnapshot:snapshot,renderData:{pricing:{totalRappen:56000}}}};
 await assert.rejects(f.lifecycle.describe(record,{...job,notification:{...job.notification,languageSnapshot:undefined}},record.customer.email),{code:'INVOICE_EMAIL_LANGUAGE_REQUIRED'});
 await assert.rejects(f.lifecycle.describe(record,{...job,notification:{...job.notification,languageSnapshot:{...snapshot,language:'xx'}}},record.customer.email),{code:'INVOICE_EMAIL_LANGUAGE_REQUIRED'});
 await assert.rejects(f.lifecycle.describe(record,job,record.customer.email,'fr'),{code:'INVOICE_EMAIL_LANGUAGE_MISMATCH'});
 const descriptors=await f.lifecycle.describe(record,job,record.customer.email,'es');
 await assert.rejects(f.lifecycle.hydrate(record,record.customer.email,descriptors,'fr'),{code:'INVOICE_EMAIL_LANGUAGE_MISMATCH'});
 const {locale:_oldMarker,...oldPrepared}=f.document;
 // Existing prepared outbox descriptors are deliberately not reinterpreted or
 // replaced using a customer's newly changed language.
 assert.equal((await f.lifecycle.hydrate(record,record.customer.email,[oldPrepared])).length,1);
 await assert.rejects(f.lifecycle.hydrate(record,record.customer.email,[oldPrepared],'es'),{code:'INVOICE_EMAIL_LANGUAGE_MISMATCH'});
 assert.equal((await f.lifecycle.describe(record,{...job,notification:undefined},record.customer.email,'es')).length,1,'legacy body language is the actual raw record language');
});

test('unsupported PDF glyphs omit only the attachment while recipient, mode and integrity checks fail closed',async()=>{
 let processed=0,renders=0,source:any={invoice:{id:'R-2026-0001',test:false,totalCents:56000,status:'open',receiptReady:false}};
 let code='INVOICE_DOCUMENT_UNSUPPORTED_TEXT';
 const lifecycle=createBookingInvoiceLifecycle({invoices:{captureConfirmedBooking:async()=>source.invoice,getInternalDocumentSource:async()=>source,lookupInternalForBooking:async()=>source},
  store:{markDocumentReady:async()=>true,listPending:async()=>[{bookingId:'booking-one',revision:3}],markProcessed:async()=>{processed++;return true;}},
  documents:{getOrCreate:async()=>{renders++;throw Object.assign(new Error(code),{code});},hydrate:async()=>{throw Error('No PDF should be hydrated');}}});
 const record={bookingId:'booking-one',revision:3,termsVersion:BOOKING_TERMS_VERSION,mode:'live',customer:{name:'TEST 王',email:'customer@example.test'},payment:{model:'full_prepayment',totalDueCents:56000}};
 const job={bookingId:record.bookingId,kind:'payment_ready',notification:{languageSnapshot:snapshot,renderData:{pricing:{totalRappen:56000}}}};
 assert.deepEqual(await lifecycle.describe(record,job,record.customer.email),[]);
 assert.equal(renders,1);
 assert.deepEqual(await lifecycle.hydrate(record,record.customer.email,[]),[]);
 assert.deepEqual(await lifecycle.runPending(),{processed:0,deferred:1});assert.equal(processed,0);
 await assert.rejects(lifecycle.describe(record,job,'other@example.test'),{code:'INVOICE_EMAIL_RECIPIENT_MISMATCH'});
 assert.deepEqual(await lifecycle.describe(record,{...job,kind:'receipt'},record.customer.email),[]);
 source={invoice:{...source.invoice,paymentReviewCode:'TEST_RECONCILIATION_REQUIRED'}};
 assert.deepEqual(await lifecycle.describe(record,job,record.customer.email),[]);
 source={invoice:{...source.invoice,paymentReviewCode:undefined}};code='firestore/unavailable';
 assert.deepEqual(await lifecycle.describe(record,job,record.customer.email),[]);
 code='INVOICE_DOCUMENT_INTEGRITY_MISMATCH';
 await assert.rejects(lifecycle.describe(record,job,record.customer.email),{code:'INVOICE_DOCUMENT_INTEGRITY_MISMATCH'});
 source={invoice:{...source.invoice,test:true}};
 await assert.rejects(lifecycle.describe(record,job,record.customer.email),{code:'INVOICE_EMAIL_AGREEMENT_MISMATCH'});
});

async function mailFixture(){
 const {createBookingService,BOOKING_TERMS_VERSION}=await import('../server/booking.ts');
 const {defaultSelection,calculatePrice,PRICING_VERSION}=await import('../src/booking/pricing.ts');
 const {notificationForBooking}=await import('../server/customer-notifications.ts');
 const now=Date.parse('2026-11-29T10:00:00Z'),records=new Map<string,any>(),mail=new Map<string,any>(),sent:any[]=[],suppressed=new Set<string>();
 const clone=<T>(value:T):T=>structuredClone(value);
 const store:any={
  get:async(id:string)=>clone(records.get(id)||null),
  create:async(_key:string,_fingerprint:string,record:any,job:any)=>{records.set(record.bookingId,clone(record));mail.set(job.id,clone(job));return clone(record);},
  mutate:async(id:string,transform:(value:any)=>any)=>{const next=transform(clone(records.get(id)));records.set(id,clone(next));return clone(next);},
  claimMail:async(id:string)=>{const job=mail.get(id);if(job?.status!=='queued')return null;job.status='sending';job.attempts=(job.attempts||0)+1;return clone(job);},
  prepareMail:async(id:string,message:any)=>{const job=mail.get(id);job.prepared??=clone(message);return clone(job.prepared);},
  finishMail:async(id:string,status:string,providerId:string)=>Object.assign(mail.get(id),{status,providerId}),
  isEmailSuppressed:async(email:string)=>suppressed.has(email),
 };
 const service=createBookingService({store,tokenSecret:'TEST-secret-more-than-thirty-two-characters',origin:'https://kraken.example.test',mode:'live',payment:{},
  sendEmail:async(message:any)=>{sent.push(clone(message));return{id:'TEST-provider-accepted'};},clock:()=>now});
 const selection={...defaultSelection('regular'),frequency:'once' as const};
 const created=await service.create({selection,customer:{name:'María TEST 王',email:'customer@example.test',phone:'+41770000000',address:'Teststrasse 1',postalCode:'8203',city:'Schaffhausen'},
  requestedDate:'2026-12-04',requestedTime:'10:00',notes:'',language:'es',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,
  acceptedTotalCents:calculatePrice(selection).totalCents,idempotencyKey:'TEST-unicode-confirmation-123456'});
 const record=records.get(created.bookingId);Object.assign(record,{status:'confirmed',revision:2,invoiceDocumentPending:true,
  scheduling:{status:'confirmed',date:'2026-12-04',time:'10:00',timeZone:'Europe/Zurich'},
  payment:{...record.payment,status:'awaiting_payment',totalDueCents:record.quote.totalCents,amountDueNowCents:record.quote.totalCents,
   amountPaidCents:0,refundedCents:0,paymentDueAt:'2026-12-02T09:00:00.000Z',checkoutAvailableUntil:'2026-12-04T09:00:00.000Z'}});
 const jobId=record.bookingId+':payment-ready:2';
 mail.set(jobId,{id:jobId,bookingId:record.bookingId,kind:'payment_ready',status:'queued',dueAt:now,notification:notificationForBooking(record,'payment_requested',jobId)});
 const source:any={invoice:{id:'R-2026-0001',test:false,totalCents:record.quote.totalCents,status:'open',receiptReady:false}};
 const lifecycle=createBookingInvoiceLifecycle({invoices:{captureConfirmedBooking:async()=>source.invoice,getInternalDocumentSource:async()=>source,lookupInternalForBooking:async()=>source},
  store:{markDocumentReady:async()=>true,listPending:async()=>[],markProcessed:async()=>false},documents:{getOrCreate:async()=>{throw Object.assign(new Error('Unsupported test glyph'),{code:'INVOICE_DOCUMENT_UNSUPPORTED_TEXT'});},
   hydrate:async()=>{throw Error('An omitted attachment must not be hydrated');}}});
 service.setInvoiceIntegration(lifecycle);
 return{service,records,mail,sent,record,jobId,suppressed};
}

test('runDue sends the unchanged Unicode confirmation once without PDF claims or persisted attachment bytes',async()=>{
 const {service,records,mail,sent,record,jobId}=await mailFixture();
 assert.deepEqual(await service.runDue({jobId,limit:1}),{sent:1,unknown:0});
 await service.runDue({jobId,limit:1});assert.equal(sent.length,1);
 assert.ok(sent[0].html.includes('王'));assert.equal(sent[0].attachments?.length||0,0);
 assert.doesNotMatch(sent[0].html,/PDF adjunto|factura adjunta|attached PDF/i);
 assert.match(sent[0].html,/Condiciones de su encargo/);
 assert.match(sent[0].text,/Condiciones de su encargo/);
 assert.ok(sent[0].html.includes('kraken.example.test'));
 assert.deepEqual(mail.get(jobId).prepared.invoiceAttachments,[]);
 assert.equal('attachments' in mail.get(jobId).prepared,false);assert.equal(JSON.stringify(mail.get(jobId).prepared).includes('%PDF'),false);
 assert.equal(records.get(record.bookingId).invoiceDocumentPending,true);assert.equal(mail.get(jobId).status,'sent');
});

test('legacy, extra and unconfigured historical attachments preserve base mail without auto-issuing invoices',async()=>{
 const f=fixture(),record={bookingId:'booking-one',revision:3,termsVersion:BOOKING_TERMS_VERSION,mode:'live',customer:{email:'customer@example.test'},payment:{model:'full_prepayment',totalDueCents:56000}};
 const job={bookingId:record.bookingId,kind:'payment_ready',notification:{languageSnapshot:snapshot,renderData:{pricing:{totalRappen:56000}}}};
 assert.deepEqual(await f.lifecycle.describe({...record,termsVersion:'kraken-agb-2026-11-26-v2'},job,record.customer.email),[]);
 assert.deepEqual(await f.lifecycle.describe({...record,payment:{...record.payment,model:'legacy_deposit'}},job,record.customer.email),[]);
 assert.equal(f.calls.length,0);
 assert.deepEqual(await f.lifecycle.describe(record,{...job,notification:{languageSnapshot:snapshot,renderData:{pricing:{totalRappen:60000}}}},record.customer.email),[]);
 assert.equal(f.calls.length,0);
 f.setLookups(false);
 assert.deepEqual(await f.lifecycle.describe(record,job,record.customer.email),[]);
 assert.equal(f.calls.length,0,'missing historical invoice is not an instruction to issue one');
 f.setLookups(true);f.setFail(true);
 assert.deepEqual(await f.lifecycle.describe(record,job,record.customer.email),[]);
 assert.deepEqual(f.calls,['archive:invoice']);
});

test('a failed pending-marker compare cannot report an invoice as completely processed',async()=>{
 const invoice:any={id:'R-2026-0001'};
 const lifecycle=createBookingInvoiceLifecycle({invoices:{captureConfirmedBooking:async()=>invoice,getInternalDocumentSource:async()=>({invoice} as any),lookupInternalForBooking:async()=>null},
  store:{markDocumentReady:async()=>true,listPending:async()=>[{bookingId:'booking-one',revision:3}],markProcessed:async()=>false},
  documents:{getOrCreate:async()=>({} as any),hydrate:async()=>{throw Error('unused');}}});
 await assert.rejects(lifecycle.capture('booking-one',3),{code:'INVOICE_PENDING_REVISION_CHANGED'});
 assert.deepEqual(await lifecycle.runPending(),{processed:0,deferred:1});
});

test('a payment, cancellation or suppression arriving during attachment hydration prevents the obsolete send',async()=>{
 for(const race of ['paid','cancelled','suppressed'] as const){
  const {service,records,mail,sent,record,jobId,suppressed}=await mailFixture();let hydrations=0;
  service.setInvoiceIntegration({capture:async()=>({} as any),runPending:async()=>({processed:0,deferred:0}),
   checkoutSource:async()=>null,checkoutSourceForInvoice:async()=>{throw Error('No checkout in attachment-race fixture');},invoiceSource:async()=>{throw Error('No invoice lookup in attachment-race fixture');},
   describe:async()=>[{documentId:'a'.repeat(64),sha256:'b'.repeat(64),filename:'R-2026-0001-invoice-es.pdf',test:false}],
   hydrate:async()=>{hydrations++;if(race==='suppressed')suppressed.add(record.customer.email);else if(race==='paid')records.get(record.bookingId).payment.status='paid';else records.get(record.bookingId).status='cancelled';return[{filename:'R-2026-0001-invoice-es.pdf',content:Buffer.from('%PDF-TEST\n%%EOF')}];}});
  assert.deepEqual(await service.runDue({jobId,limit:1}),{sent:0,unknown:0});
  assert.equal(hydrations,1);assert.equal(sent.length,0);assert.equal(mail.get(jobId).status,'cancelled',race);
  assert.equal('attachments' in mail.get(jobId).prepared,false);
 }
});

test('a new payment reminder can report proven instructions without updating the event or old envelopes', async () => {
 const {withIssuedInvoiceInstructions}=await import('../server/booking-invoice-lifecycle.ts');
 const {notificationForBooking, prepareCustomerEnvelope}=await import('../server/customer-notifications.ts');
 const {record: stored}=await mailFixture();
 const totalCents=stored.quote.totalCents, invoiceId='R-2026-0001', agreementHash='a'.repeat(64), paymentDueAt=stored.payment.paymentDueAt;
 const proof={invoiceId,agreementHash,documentVersion:1,mode:'live',totalCents,kind:'qr',issuedAt:'2026-11-29T10:02:00.000Z'};
 const lookup=async ()=>({invoice:{id:invoiceId,bookingId:stored.bookingId,bookingRevision:stored.revision,test:false,paymentInstructionsIssued:true,totalCents,dueAt:paymentDueAt},agreementHash,documentVersion:1} as any);
 for(const language of ['de','en','es','pt','it','fr']) {
  const record={...stored,language,languageSnapshot:{...snapshot,language},invoicePaymentInstructions:proof};
  const notification=notificationForBooking(record,'payment_requested','test-existing-reminder-event',{paymentReminder:true});
  const job={kind:'payment_reminder',bookingId:stored.bookingId,notification};
  const issued=await withIssuedInvoiceInstructions(record,job,lookup);
  assert.equal(issued.renderData.paymentInstructionsIssued,true);
  assert.equal(notification.renderData.paymentInstructionsIssued,undefined);
  assert.equal(issued.id,notification.id);
  const links={primary:'https://krakenpfm.ch/',secondary:'https://krakenpfm.ch/kontakt'};
  const message=prepareCustomerEnvelope(issued,links,'https://krakenpfm.ch');
  const {paymentInstructionsCopy}=await import('../integrations/email-collection/payment-instructions-copy.mjs');
  assert.ok(message.html.includes(paymentInstructionsCopy[language][0]));
  assert.ok(message.text.includes(paymentInstructionsCopy[language][1]));
  assert.equal(await withIssuedInvoiceInstructions(record,{...job,prepared:{text:'old prepared bytes'}},lookup),notification);
  assert.equal(await withIssuedInvoiceInstructions({...record,invoicePaymentInstructions:{...proof,agreementHash:'different'}},job,lookup),notification);
  assert.equal(await withIssuedInvoiceInstructions(record,job,async()=>{const current=await lookup();return {...current,invoice:{...current.invoice,paymentInstructionsIssued:undefined}};}),notification);
  assert.equal(await withIssuedInvoiceInstructions(record,job,async()=>{throw new Error('lookup unavailable');}),notification);
 }
});
