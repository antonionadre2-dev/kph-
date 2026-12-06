import test from 'node:test';
import assert from 'node:assert/strict';
import {createBookingService} from '../server/booking.ts';
import {createBookingInvoicesService} from '../server/booking-invoices.ts';
import {createBookingInvoiceLifecycle} from '../server/booking-invoice-lifecycle.ts';
import {createConfirmedTestBookingFixture} from '../reference/invoices-test-review/booking-fixture.ts';
import {canCheckoutInvoice} from '../server/booking-invoice-checkout.ts';
const clone=<T>(value:T):T=>structuredClone(value);
async function fixture(overrides:any={}) {
  let now=Date.parse('2026-11-29T10:00:00Z'),tail=Promise.resolve();
  const {record}=await createConfirmedTestBookingFixture({now,locale:'es'}),records=new Map([[record.bookingId,record]]),mail=new Map<string,any>(),ledger=new Map<string,any>();
  const provider=new Map<number,any>(),calls:any[]=[];
  const mutate=(id:string,fn:any,jobs?:any)=>{const p=tail.then(()=>{const next=fn(clone(records.get(id)));records.set(id,clone(next));const made=jobs?.(next);for(const job of(Array.isArray(made)?made:[made]).filter(Boolean))if(!mail.has(job.id))mail.set(job.id,clone(job));return clone(next);});tail=p.catch(()=>{});return p;};
  const store:any={get:async(id:string)=>clone(records.get(id)),mutate:(id:string,fn:any)=>mutate(id,fn),mutateWithMail:mutate};
  const payment={async create(booking:any,_token:string,minutes:number,language:string,context:any){const id=calls.length+1;calls.push({booking:clone(booking),minutes,language,context});provider.set(id,{status:'pending',transactionId:null,attemptState:'none'});return{id,link:`https://isolated.payrexx.com/${id}`};},async verify(booking:any){const {attemptState:_,...proof}=provider.get(booking.checkout.gatewayId);return proof;},async inspectAttempt(booking:any){return provider.get(booking.checkout.gatewayId);},...overrides};
  const service=createBookingService({store,mode:'test',payment,clock:()=>now,origin:'https://kraken.example',tokenSecret:'synthetic-invoice-checkout-secret-32-plus'});
  const invoiceStore:any={getBooking:async(id:string)=>clone(records.get(id)),get:async(mode:string,id:string)=>clone(ledger.get(mode+'/invoices/'+id)),transact:async(work:any)=>work({booking:async(id:string)=>clone(records.get(id)),get:async(mode:string,kind:string,id:string)=>clone(ledger.get(mode+'/'+kind+'/'+id)||null),set:(mode:string,kind:string,id:string,value:any)=>ledger.set(mode+'/'+kind+'/'+id,clone(value)),create:(mode:string,kind:string,id:string,value:any)=>ledger.set(mode+'/'+kind+'/'+id,clone(value))})};
  const invoices=createBookingInvoicesService({store:invoiceStore,bookingService:service,mode:'test',clock:()=>now});
  const invoice=await invoices.captureConfirmedBooking(record.bookingId,record.revision),source=await invoices.getInternalDocumentSource(invoice.id);
  service.setInvoiceIntegration(createBookingInvoiceLifecycle({invoices,store:{markDocumentReady:async()=>true,markProcessed:async()=>true,listPending:async()=>[]},documents:{getOrCreate:async()=>{throw Error('No document rendering in checkout');},hydrate:async()=>{throw Error('No document hydration in checkout');}}}));
  const input={invoiceId:invoice.id,agreementHash:source.agreementHash,documentVersion:source.documentVersion,returnPath:'/es/zahlung/'+'a'.repeat(120),language:'es'};
  return{service,invoices,invoice,source,input,records,provider,calls,mail,get:()=>records.get(record.bookingId),setTime:(value:number)=>{now=value;},checkout:(extra:any={})=>service.checkoutInvoice(record.bookingId,{...input,...extra})};
}
test('canonical invoice checkout uses the invoice number, persisted cents and context and reuses a valid Gateway',async()=>{
  const f=await fixture(),before=clone(f.get());
  const first=await f.checkout(),again=await f.checkout();
  assert.equal(first.link,again.link);assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].booking.checkout.reference,f.invoice.number);assert.equal(f.calls[0].booking.payment.amountDueNowCents,f.invoice.totalCents);
  assert.equal(f.calls[0].context.invoiceNumber,f.invoice.number);assert.equal(f.calls[0].context.customer.email,before.customer.email);
  assert.equal(f.calls[0].context.customer.surname,before.customer.name);assert.equal(f.calls[0].context.returnPath,f.input.returnPath);
  assert.equal(f.get().termsVersion,before.termsVersion);assert.deepEqual(f.get().termsAcceptance,before.termsAcceptance);assert.equal(f.get().payment.paymentDueAt,before.payment.paymentDueAt);
  assert.equal(f.mail.size,0,'opening or reusing checkout cannot create a second payment-request email');
});
test('open invoice remains payable after its due date and completed service without repricing or changing the deadline',async()=>{
  const f=await fixture(),record=f.get(),deadline=record.payment.paymentDueAt;
  record.status='completed';record.scheduling.status='completed';f.setTime(Date.parse('2026-12-20T12:00:00Z'));
  const invoice=await f.invoices.getInternalDocumentSource(f.invoice.id);assert.equal(invoice.invoice.status,'overdue');assert.equal(invoice.invoice.canCheckout,true);
  await f.checkout();assert.equal(f.get().payment.paymentDueAt,deadline);assert.equal(f.get().status,'completed');assert.equal(f.calls[0].booking.payment.amountDueNowCents,f.invoice.totalCents);
});
test('expired no-attempt Gateway renews once and retains all old provider references',async()=>{
  const f=await fixture();await f.checkout();f.setTime(Date.parse('2026-11-29T10:31:00Z'));
  await f.checkout();assert.equal(f.calls.length,2);assert.equal(f.get().checkout.gatewayId,2);assert.equal(f.get().checkoutHistory[0].gatewayId,1);
  assert.equal(f.get().checkout.reference,f.invoice.number);assert.equal(f.get().checkoutHistory[0].reference,f.invoice.number);
});
test('an in-flight or unknown provider attempt never starts another Gateway',async()=>{
  const f=await fixture();await f.checkout();f.setTime(Date.parse('2026-11-29T10:31:00Z'));
  f.provider.set(1,{status:'pending',transactionId:'81',attemptState:'active'});
  await assert.rejects(f.checkout(),{code:'PAYMENT_RECONCILIATION_REQUIRED'});assert.equal(f.calls.length,1);
  const uncertain=await fixture({create:async()=>{throw Error('Network outcome unknown');}});
  await assert.rejects(uncertain.checkout(),{code:'PAYMENT_RECONCILIATION_REQUIRED'});assert.equal(uncertain.get().checkout.status,'unknown');
  await assert.rejects(uncertain.checkout());assert.equal(uncertain.get().checkoutHistory?.length||0,0);
});
test('a late settlement on a retained Gateway pays once and a second distinct settlement enters review',async()=>{
  const f=await fixture();await f.checkout();f.setTime(Date.parse('2026-11-29T10:31:00Z'));await f.checkout();
  f.provider.set(1,{status:'test_paid',transactionId:'81',paymentMethod:'twint',attemptState:'settled'});
  const paid=await f.service.reconcileInvoice(f.invoice.id);assert.equal(paid.payment.status,'test_paid');assert.equal(paid.payment.amountPaidCents,f.invoice.totalCents);assert.equal(paid.payment.paymentMethod,'twint');assert.equal(paid.checkout.gatewayId,1);
  await f.service.reconcileInvoice(f.invoice.id);assert.equal([...f.mail.values()].filter(job=>job.kind==='receipt').length,1);
  f.provider.set(2,{status:'test_paid',transactionId:'82',paymentMethod:'visa',attemptState:'settled'});
  await assert.rejects(f.service.reconcileInvoice(f.invoice.id),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
  assert.equal(f.get().payment.status,'reconciliation_required');assert.equal(f.get().payment.amountPaidCents,f.invoice.totalCents);assert.equal([...f.mail.values()].filter(job=>job.kind==='receipt').length,1);
});
test('canonical changes, invalid return paths and concurrent clicks cannot manufacture a second payable Gateway',async()=>{
  const f=await fixture();await assert.rejects(f.checkout({returnPath:'https://attacker.invalid/es/zahlung/'+'a'.repeat(120)}),{code:'INVALID_INVOICE_RETURN'});assert.equal(f.calls.length,0);assert.equal(f.get().checkout,undefined);
  await assert.rejects(f.checkout({agreementHash:'different'}),{code:'INVOICE_CHANGED'});
  const results=await Promise.allSettled([f.checkout(),f.checkout()]);assert.equal(results.filter(row=>row.status==='fulfilled').length,1);assert.equal(f.calls.length,1);
  for(const patch of [{status:'cancelled'},{tokenRevoked:true},{payment:{...f.get().payment,status:'paid'}},{dashboard:{requiresCustomerAcceptance:true,confirmedPrice:{totalCents:f.invoice.totalCents}}}])assert.equal(canCheckoutInvoice({...f.get(),...patch}),false);
});

test('a valid legacy Gateway is not silently reused with the wrong reference or return page; after expiry its late payment remains tracked',async()=>{
 const f=await fixture(),old={gatewayId:701,reference:f.get().bookingId+'-r1',status:'created',link:'https://isolated.payrexx.com/legacy',expiresAt:Date.parse('2026-11-29T10:10:00Z'),createdAt:Date.parse('2026-11-29T09:40:00Z')};
 f.get().checkout=old;f.provider.set(701,{status:'pending',transactionId:null,attemptState:'none'});
 await assert.rejects(f.checkout(),{code:'LEGACY_CHECKOUT_REVIEW_REQUIRED'});assert.equal(f.calls.length,0);
 f.setTime(Date.parse('2026-11-29T10:10:30Z'));await assert.rejects(f.checkout(),{code:'PAYMENT_RECONCILIATION_REQUIRED'});assert.equal(f.calls.length,0);
 f.setTime(Date.parse('2026-11-29T10:12:00Z'));await f.checkout();assert.equal(f.calls.length,1);assert.equal(f.get().checkoutHistory[0].reference,old.reference);
 f.provider.set(701,{status:'test_paid',transactionId:'81',paymentMethod:'twint',attemptState:'settled'});
 await f.service.reconcile(f.get().bookingId);
 assert.equal(f.get().checkout.gatewayId,701);assert.equal(f.get().checkout.invoiceId,f.invoice.id);assert.equal(f.get().payment.status,'test_paid');
 f.provider.set(1,{status:'test_paid',transactionId:'82',paymentMethod:'visa',attemptState:'settled'});
 await assert.rejects(f.service.reconcileInvoice(f.invoice.id),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
});

test('a stale provider verification cannot overwrite a concurrently created invoice attempt',async()=>{
 let release!:(value:any)=>void,started!:()=>void;
 const ready=new Promise<void>(resolve=>{started=resolve;}),proof=new Promise(resolve=>{release=resolve;});
 const f=await fixture({verify:async()=>{started();return proof;}});await f.checkout();
 const pending=f.service.reconcileInvoice(f.invoice.id);await ready;
 const previous=clone(f.get().checkout);f.get().checkoutHistory=[previous];f.get().checkout={...previous,gatewayId:2,link:'https://isolated.payrexx.com/2'};f.get().revision++;
 release({status:'test_paid',transactionId:'81',paymentMethod:'twint'});
 await assert.rejects(pending,{code:'PAYMENT_MISMATCH'});assert.equal(f.get().checkout.gatewayId,2);assert.equal(f.get().checkoutHistory[0].gatewayId,1);assert.equal(f.get().payment.amountPaidCents,0);assert.equal(f.mail.size,0);
});

test('a changed agreement during checkout creation retains the known provider attempt for review',async()=>{
 let f:any;f=await fixture({create:async()=>{f.get().status='cancelled';return{id:999,link:'https://isolated.payrexx.com/999'};}});
 await assert.rejects(f.checkout(),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
 assert.equal(f.get().checkout.gatewayId,999);assert.equal(f.get().checkout.status,'review_required');assert.equal(f.get().payment.status,'reconciliation_required');assert.equal(f.get().payment.amountPaidCents,0);
});

test('verified money arriving after an agreement changed is retained for review, not labeled paid or emailed',async()=>{
 const f=await fixture();await f.checkout();f.get().customer.address='Changedweg 2';
 f.provider.set(1,{status:'test_paid',transactionId:'81',paymentMethod:'twint',attemptState:'settled'});
 const result=await f.service.reconcileInvoice(f.invoice.id);assert.equal(result.payment.status,'reconciliation_required');assert.equal(result.payment.amountPaidCents,f.invoice.totalCents);assert.equal(result.payment.verifiedPaymentStatus,'test_paid');assert.equal(f.mail.size,0);
});

test('a revoked guest or recipient binding cannot create checkout after ownership or email changes',async()=>{
 const f=await fixture(),email=f.get().customer.email;
 f.get().ownerUid='new-owner';
 await assert.rejects(f.checkout({ownerUid:null,recipientEmail:email}),{code:'INVOICE_CHANGED'});assert.equal(f.calls.length,0);
 delete f.get().ownerUid;f.get().customer.email='changed@example.test';
 await assert.rejects(f.checkout({ownerUid:null,recipientEmail:email}),{code:'INVOICE_CHANGED'});assert.equal(f.calls.length,0);
});
