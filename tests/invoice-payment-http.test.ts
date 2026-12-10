import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import {createInvoicePaymentAccess} from '../server/invoice-payment-access.ts';
import {createInvoicePaymentService,createInvoicePaymentHandler,invoicePaymentSummary} from '../server/invoice-payment.ts';

const initial=Date.parse('2026-12-06T12:00:00Z');
const email='recipient@example.test',invoiceId='TEST-R-2026-0003';
async function fixture(ownerUid:string|null=null,mode:'test'|'live'='test'){
 let now=initial,capture=true,rateAllowed=true,sendCount=0,checkoutCount=0,reconcileCount=0,authReads=0,lastCode:any,deleted=false,currentEmail=email,afterCheckout:(()=>void)|undefined,bankDetails:any=null;
 const challenges=new Map<string,any>();let tail=Promise.resolve();
 const accessStore={consumeRate:async()=>true,createChallenge:async(value:any)=>{challenges.set(value.id,structuredClone(value));},transactChallenge<T>(id:string,fn:any):Promise<T>{
   const task=tail.then(()=>{const result=fn(structuredClone(challenges.get(id)||null));if(result.next)challenges.set(id,structuredClone(result.next));return result.result;});tail=task.then(()=>{},()=>{});return task;
 }};
 const invoice:any={id:invoiceId,number:invoiceId,bookingId:'TEST-booking',customerId:ownerUid||'guest:synthetic',test:mode==='test',status:'open',totalCents:99000,dueAt:'2026-12-15T09:00:00Z',bookingRevision:3,receiptReady:false,documentReady:true,canCheckout:true};
 const source:any={invoice,agreementHash:'a'.repeat(64),documentVersion:1,communicationLocale:'es'};
 const record:any={bookingId:invoice.bookingId,mode,ownerUid,customer:{email},payment:{status:'awaiting_payment'}};
 const invoices={getInternalDocumentSource:async(id:string)=>{if(id!==invoiceId)throw Object.assign(Error(),{code:'INVOICE_NOT_FOUND',status:404});return structuredClone(source);},
   lookupInternalForBooking:async(id:string)=>id===record.bookingId?structuredClone(source):null,
   getDocumentSource:async(actor:any,id:string)=>{if(!actor.admin&&actor.uid!==record.ownerUid)throw Object.assign(Error(),{code:'INVOICE_NOT_FOUND',status:404});return invoices.getInternalDocumentSource(id);},
   getInternalPaymentDetails:async()=>{if(!bankDetails)throw Error('No fictitious bank account');return structuredClone(bankDetails);}};
 let rateCalls=0;
 const store={get:async()=>structuredClone(record),mutate:async(_id:string,fn:any)=>{const next=fn(structuredClone(record));Object.assign(record,next);return structuredClone(record);},consumeRate:async()=>{rateCalls++;return rateAllowed;}};
 (invoices as any).getInternalPaymentAccessSource=async(id:string)=>({source:await invoices.getInternalDocumentSource(id),record:structuredClone(record)});
 const access=createInvoicePaymentAccess({secret:'TEST-only-invoice-secret-longer-than32-characters',store:accessStore,clock:()=>now,sendCode:async(message:any)=>{sendCount++;lastCode=message;}});
 const bookingService={authenticated:async(id:string,token:string)=>{if(id!==record.bookingId||token!=='existing-booking-proof')throw Object.assign(Error(),{code:'BOOKING_NOT_FOUND',status:404});return record;},
   checkoutInvoice:async(_id:string,context:any)=>{checkoutCount++;assert.equal(context.invoiceId,invoiceId);afterCheckout?.();return{link:'https://isolated.payrexx.com/pay'};},
   reconcileInvoice:async()=>{reconcileCount++;record.payment.status='test_paid';Object.assign(invoice,{status:'paid',receiptReady:true,canCheckout:false,paymentProof:{transactionId:'42',amountCents:99000,verifiedAt:new Date(now).toISOString()}});}};
 const documents={getForCommunication:async(_source:any,kind:string,locale:string)=>({filename:`${invoiceId}-${kind}-${locale}.pdf`,bytes:Buffer.from('%PDF-1.4\nTEST fixture\n%%EOF')})};
 const service=createInvoicePaymentService({access,invoices,documents,bookingService,store,origin:'https://kraken.example',mode,paymentReady:true,allowedCheckoutOrigins:['https://isolated.payrexx.com'],clock:()=>now});
 const binding=()=>({invoiceId,agreementHash:source.agreementHash,version:1,mode,ownerUid:record.ownerUid,email,status:invoice.status});
 const locator=access.issueLocator(binding());
 const runtime={origin:'https://kraken.example',store,invoicePayment:service,accountDeletionState:{get:async()=>deleted?{status:'deleted'}:null}};
 const app=express();app.use(express.json());app.use(createInvoicePaymentHandler({getRuntime:async()=>runtime,clock:()=>now,validCapture:()=>capture,getAuth:async()=>({
   verifyIdToken:async(token:string,checkRevoked:boolean)=>{authReads++;assert.equal(checkRevoked,true);if(token.startsWith('invalid'))throw Error();const uid=token.startsWith('other')?'other':'owner';return{uid,email:uid==='other'?'other@example.test':email,email_verified:true};},
   getUser:async(uid:string)=>({uid,email:uid==='other'?'other@example.test':currentEmail,emailVerified:true,disabled:false}),
 })}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert.ok(address&&typeof address!=='string');const base=`http://127.0.0.1:${address.port}/api/booking/invoice-payment`;
 const get=(path='/' +locator,headers:any={})=>fetch(base+path,{headers});
 const post=(path:string,body:any={},headers:any={})=>fetch(base+path,{method:'POST',headers:{Origin:runtime.origin,'Content-Type':'application/json','Idempotency-Key':'TEST-idempotency-invoice-1',...headers},body:JSON.stringify(body)});
 const headers=(who='owner')=>({Authorization:`Bearer ${who}-synthetic-token-0000001`});
 const close=async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));};
 async function guestCookie(){const request=await post('/'+locator+'/request-code',{language:'fr'});assert.equal(request.status,202);const response=await request.json();assert.equal(lastCode.email,email);
   const verified=await post('/'+locator+'/verify-code',{challengeId:response.data.challengeId,code:lastCode.code});assert.equal(verified.status,200);
   const cookie=verified.headers.get('set-cookie')!;assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Strict/);return cookie.split(';')[0];}
 return{get,post,headers,close,guestCookie,locator,invoice,record,source,binding,access,service,authReads:()=>authReads,rateCalls:()=>rateCalls,counts:()=>({sendCount,checkoutCount,reconcileCount}),setCapture:(v:boolean)=>{capture=v;},setRate:(v:boolean)=>{rateAllowed=v;},setDeleted:(v:boolean)=>{deleted=v;},setTime:(v:number)=>{now=v;},setBank:(v:any)=>{bankDetails=v;},setCurrentEmail:(v:string)=>{currentEmail=v;},afterCheckout:(callback:()=>void)=>{afterCheckout=callback;}};
}

test('guest invoice HTTP flow hides data until mailbox proof, verifies canonical payment and provides the localized receipt',async()=>{
 const f=await fixture();try{
   const first=await f.get();assert.equal(first.status,200);const initialBody=await first.json();assert.equal(initialBody.data.state,'verify_email');
   assert.doesNotMatch(JSON.stringify(initialBody),/TEST-R-2026-0003|99000|recipient@example|agreementHash|bookingId/);
   assert.equal(first.headers.get('cache-control'),'private, no-store');assert.equal(first.headers.get('x-robots-tag'),'noindex, nofollow');assert.equal(first.headers.get('referrer-policy'),'no-referrer');
   const cookie=await f.guestCookie();const viewer={Cookie:cookie};
   const opened=await f.get('/'+f.locator,viewer);assert.equal(opened.status,200);assert.equal((await opened.json()).data.invoice.id,invoiceId);
   assert.equal((await f.get('/'+f.locator+'/receipt',viewer)).status,409);
   const checkout=await f.post('/'+f.locator+'/checkout',{language:'es',expectedRevision:3},viewer);assert.equal(checkout.status,200);assert.equal((await checkout.json()).data.url,'https://isolated.payrexx.com/pay');
   assert.deepEqual(f.counts(),{sendCount:1,checkoutCount:1,reconcileCount:0});
   const forgedReturn=await f.get('/'+f.locator+'?payment=success',viewer);assert.equal((await forgedReturn.json()).data.invoice.status,'open');
   f.record.checkout={gatewayId:42};const confirmed=await f.post('/'+f.locator+'/reconcile',{},viewer);assert.equal(confirmed.status,200);assert.equal((await confirmed.json()).data.state,'paid');
   const receipt=await f.get('/'+f.locator+'/receipt?lang=de',viewer);assert.equal(receipt.status,200);assert.match(receipt.headers.get('content-disposition')!,/-receipt-es.pdf/);assert.match(await receipt.text(),/^%PDF-/);
   assert.equal((await f.post('/'+f.locator+'/checkout',{language:'es',expectedRevision:3},viewer)).status,409);assert.equal(f.counts().checkoutCount,1);
 }finally{await f.close();}
});

test('HTTP recipient isolation rejects invalid, wrong, stale-email and deleted sessions even with a valid borrowed guest cookie',async()=>{
 const f=await fixture();try{
   const cookie=await f.guestCookie();
   for(const who of ['invalid','other'])assert.equal((await f.get('/'+f.locator,{Cookie:cookie,...f.headers(who)})).status,who==='invalid'?401:404);
   assert.equal((await f.get('/'+f.locator,{Authorization:''})).status,401);
   f.setCurrentEmail('changed@example.test');assert.equal((await f.get('/'+f.locator,f.headers())).status,401);f.setCurrentEmail(email);
   f.setDeleted(true);assert.equal((await f.get('/'+f.locator,f.headers())).status,401);
 }finally{await f.close();}
});

test('owned payment links require the account and reject guest OTP without sending, forged browser money, CSRF and untrusted origins',async()=>{
 const f=await fixture('owner');try{
   assert.equal((await(await f.get()).json()).data.requiresAccount,true);
   assert.equal((await f.post('/'+f.locator+'/request-code',{language:'es'})).status,404);assert.equal(f.counts().sendCount,0);
   assert.equal((await f.get('/'+f.locator,f.headers('other'))).status,404);
   assert.equal((await f.get('/'+f.locator,f.headers())).status,200);
   assert.equal((await f.post('/'+f.locator+'/checkout',{language:'es',expectedRevision:3,totalCents:1},f.headers())).status,400);
   assert.equal((await f.post('/'+f.locator+'/checkout',{language:'es',expectedRevision:2},f.headers())).status,409);
   assert.equal((await f.post('/'+f.locator+'/checkout',{language:'es',expectedRevision:3},{...f.headers(),Origin:'https://foreign.invalid'})).status,403);
   f.setCapture(false);assert.equal((await f.post('/link',{invoiceId,language:'de'},f.headers())).status,403);
   f.setCapture(true);const link=await f.post('/link',{invoiceId,language:'de'},f.headers());assert.equal(link.status,200);assert.match((await link.json()).data.path,/^\/de\/zahlung\/[a-f0-9]+$/);
   assert.equal(f.counts().checkoutCount,0);
 }finally{await f.close();}
});

test('guest link minting requires the existing booking proof; revocation, tampering and rate limits never expose the invoice',async()=>{
 const f=await fixture();try{
   assert.equal((await f.post('/link',{bookingId:'TEST-booking',language:'es'})).status,404);
   const link=await f.post('/link',{bookingId:'TEST-booking',language:'es'},{'X-Kraken-Booking-Access':'existing-booking-proof'});assert.equal(link.status,200);assert.match((await link.json()).data.path,/^\/es\/zahlung\/[a-f0-9]+$/);
   const locatorPrefix=f.locator.slice(0,-2);
   const lastByte=Number.parseInt(f.locator.slice(-2),16);
   const changedLocator=(mask: number)=>'/'+locatorPrefix+(lastByte^mask).toString(16).padStart(2,'0');
   const beforeRateCalls=f.rateCalls();
   assert.equal((await f.get(changedLocator(1))).status,404);
   assert.equal(f.rateCalls(),beforeRateCalls,'Invalid locators must not create any Firestore rate counters');
   const beforeAuth=f.authReads();assert.equal((await f.get(changedLocator(2),f.headers())).status,404);assert.equal(f.authReads(),beforeAuth,'Invalid locator must not read Auth/deletion data');
   f.setRate(false);const limited=await f.get();assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'60');f.setRate(true);
   f.record.tokenRevoked=true;assert.equal((await f.get()).status,404);
 }finally{await f.close();}
});

test('an authorized checking view remains readable while review blocks checkout and contradictory receipt evidence fails closed',async()=>{
 const f=await fixture('owner');try{
   f.invoice.paymentReviewCode='PAYMENT_CHECKOUT_REVIEW_REQUIRED';f.record.checkout={status:'unknown',gatewayId:42};
   const response=await f.get('/'+f.locator,f.headers());assert.equal(response.status,200);assert.equal((await response.json()).data.state,'checking');
   assert.equal((await f.post('/'+f.locator+'/checkout',{language:'de',expectedRevision:3},f.headers())).status,409);assert.equal(f.counts().checkoutCount,0);
   Object.assign(f.invoice,{status:'paid',receiptReady:true,canCheckout:false,paymentProof:{transactionId:'42',amountCents:99000,verifiedAt:null}});
   assert.equal((await f.get('/'+f.locator+'/receipt',f.headers())).status,404,'An access grant cannot override a canonical review flag');
 }finally{await f.close();}
});


test('ownership revocation while checkout awaits its provider prevents disclosing the resulting payment URL',async()=>{
 const f=await fixture();try{
   const cookie=await f.guestCookie();f.afterCheckout(()=>{f.record.ownerUid='new-owner';});
   const response=await f.post('/'+f.locator+'/checkout',{language:'es',expectedRevision:3},{Cookie:cookie});
   assert.equal(response.status,404);assert.doesNotMatch(JSON.stringify(await response.json()),/isolated.payrexx|url|customer/);
 }finally{await f.close();}
});

test('a concurrent verified settlement prevents redirecting into another payment',async()=>{
 const f=await fixture('owner');try{
   f.afterCheckout(()=>Object.assign(f.invoice,{status:'paid',receiptReady:true,canCheckout:false,paymentProof:{transactionId:'42',amountCents:99000,verifiedAt:null}}));
   const response=await f.post('/'+f.locator+'/checkout',{language:'es',expectedRevision:3},f.headers());
   assert.equal(response.status,409);assert.equal((await response.json()).code,'PAYMENT_ALREADY_SETTLED');
   assert.equal((await(await f.get('/'+f.locator,f.headers())).json()).data.state,'paid');
 }finally{await f.close();}
});

test('a replaced agreement expires its locator instead of offering an unusable mailbox code',async()=>{
 const f=await fixture();try{
   f.source.agreementHash='b'.repeat(64);
   assert.equal((await f.get()).status,404);
   assert.equal((await f.post('/'+f.locator+'/request-code',{language:'es'})).status,404);
   assert.equal(f.counts().sendCount,0);
 }finally{await f.close();}
});

test('bank instructions require an explicit authorized POST, stay idempotent and never settle money or extend due dates',async()=>{
 const f=await fixture('owner');try{
  f.setBank({invoiceId,number:invoiceId,test:true,currency:'CHF',totalCents:99000,dueAt:f.invoice.dueAt,bank:{holderName:'Synthetic holder',iban:'synthetic-iban'},paymentReference:'synthetic-reference',paymentReferenceType:'SCOR'});
  const due=f.invoice.dueAt;
  assert.equal((await(await f.get('/'+f.locator,f.headers())).json()).data.state,'awaiting_payment');
  assert.equal(f.record.invoicePaymentInstructions,undefined,'A GET cannot issue instructions');
  assert.equal((await f.post('/'+f.locator+'/instructions',{kind:'bank',expectedRevision:3})).status,404);
  assert.equal((await f.post('/'+f.locator+'/instructions',{kind:'bank',expectedRevision:2},f.headers())).status,409);
  const first=await f.post('/'+f.locator+'/instructions',{kind:'bank',expectedRevision:3},f.headers());assert.equal(first.status,200);
  const result=await first.json();assert.equal(result.data.state,'instructions_issued');assert.equal(result.data.invoice.status,'open');
  const marker=structuredClone(f.record.invoicePaymentInstructions);assert.equal(marker.invoiceId,invoiceId);assert.equal(marker.kind,'bank');
  f.setTime(initial+86_400_000);
  const again=await f.post('/'+f.locator+'/instructions',{kind:'bank',expectedRevision:3},f.headers());assert.equal(again.status,200);
  assert.deepEqual(f.record.invoicePaymentInstructions,marker);assert.equal(f.invoice.dueAt,due);assert.equal(f.record.payment.status,'awaiting_payment');
  assert.equal((await f.get('/'+f.locator+'/receipt',f.headers())).status,409);assert.equal(f.counts().checkoutCount,0);
  assert.equal((await f.post('/'+f.locator+'/instructions',{kind:'bank',expectedRevision:3,totalCents:1},f.headers())).status,400);
  f.record.invoicePaymentInstructions.agreementHash='wrong';
  assert.equal((await(await f.get('/'+f.locator,f.headers())).json()).data.state,'awaiting_payment','A stale issue marker is not proof');
 }finally{await f.close();}
});

test('instructions cannot be issued without real bank/QR data or during an unresolved online attempt',async()=>{
 const f=await fixture('owner');try{
  assert.equal((await f.post('/'+f.locator+'/instructions',{kind:'bank',expectedRevision:3},f.headers())).status,409);
  f.setBank({bank:{iban:'synthetic'},invoiceId});
  assert.equal((await f.post('/'+f.locator+'/instructions',{kind:'qr',expectedRevision:3},f.headers())).status,409);
  f.record.checkout={status:'unknown',gatewayId:42};
  assert.equal((await f.post('/'+f.locator+'/instructions',{kind:'bank',expectedRevision:3},f.headers())).status,409);
  assert.equal(f.record.invoicePaymentInstructions,undefined);
 }finally{await f.close();}
});

test('only an authorized provider return still checking persists the first check time without changing money',async()=>{
 const f=await fixture('owner');try{
  f.record.checkout={status:'unknown'};
  const normal=await f.post('/'+f.locator+'/reconcile',{},f.headers());assert.equal(normal.status,200);assert.equal(f.record.invoicePaymentChecking,undefined);
  assert.equal((await f.post('/'+f.locator+'/reconcile',{providerReturn:true})).status,404);
  const returned=await f.post('/'+f.locator+'/reconcile',{providerReturn:true},f.headers());assert.equal(returned.status,200);assert.equal((await returned.json()).data.state,'checking');
  const first=f.record.invoicePaymentChecking.firstReturnedAt;assert.equal(first,new Date(initial).toISOString());
  f.setTime(initial+16*60_000);await f.post('/'+f.locator+'/reconcile',{providerReturn:true},f.headers());
  assert.equal(f.record.invoicePaymentChecking.firstReturnedAt,first);assert.equal(f.record.invoicePaymentChecking.lastCheckedAt,new Date(initial+16*60_000).toISOString());
  assert.equal(f.record.payment.status,'awaiting_payment');assert.equal(f.invoice.status,'open');assert.equal(f.counts().checkoutCount,0);
  assert.equal(f.record.invoicePaymentCheckingAlertDueAt,undefined,'TEST must never schedule a Make alert');
  assert.equal((await f.post('/'+f.locator+'/reconcile',{providerReturn:false},f.headers())).status,400);
 }finally{await f.close();}
});

test('LIVE checking schedules the strict 15-minute / under-12-hour alert boundary and never revives a sealed job',async()=>{
 const f=await fixture('owner','live');try{
  f.record.checkout={status:'unknown'};f.invoice.serviceDate=new Date(initial+24*3_600_000).toISOString();
  const returned=await f.post('/'+f.locator+'/reconcile',{providerReturn:true},f.headers());assert.equal(returned.status,200);
  assert.equal(f.record.invoicePaymentCheckingAlertDueAt,initial+12*3_600_000+1);
  f.invoice.serviceDate=new Date(initial+6*3_600_000).toISOString();
  await f.post('/'+f.locator+'/reconcile',{providerReturn:true},f.headers());
  assert.equal(f.record.invoicePaymentCheckingAlertDueAt,initial+900001);
  f.record.invoicePaymentChecking.ownerAlert={id:'synthetic-sealed',status:'unknown'};f.setTime(initial+16*60_000);
  await f.post('/'+f.locator+'/reconcile',{providerReturn:true},f.headers());
  assert.equal(f.record.invoicePaymentCheckingAlertDueAt,null);assert.equal(f.record.invoicePaymentChecking.ownerAlert.status,'unknown');
 }finally{await f.close();}
});

test('payment summary preserves historical terms and shows only confirmed first-visit/handover/scope facts',()=>{
 const invoice={serviceDate:'2026-12-17T09:00:00Z'},current='kraken-agb-2026-12-05-v4',limit=Date.parse('2026-12-15T09:00:00Z');
 assert.equal(invoicePaymentSummary({termsVersion:'kraken-agb-2026-11-28-v3'},invoice,initial),undefined);
 const record={termsVersion:current,selection:{service:'endOfTenancy'},handover:{at:'2026-12-18T10:00:00Z',endsAt:'2026-12-17T15:00:00Z'}};
 const summary=invoicePaymentSummary(record,invoice,limit)!;assert.equal(summary.cancellation?.freeUntil,'2026-12-15T09:00:00.000Z');assert.equal(summary.cancellation?.freeWindowEnded,false);
 assert.equal(invoicePaymentSummary(record,invoice,limit+1)?.cancellation?.freeWindowEnded,true);
 assert.equal(summary.handover?.withinGuaranteeWindow,true);
 assert.equal(invoicePaymentSummary({...record,handover:{at:record.handover.at}},invoice,initial)?.handover,undefined);
 const recurring={termsVersion:current,selection:{service:'regular',frequency:'weekly'},dashboard:{recurringFirstVisit:true}};
 assert.equal(invoicePaymentSummary(recurring,invoice,initial)?.firstVisit,true);
 assert.equal(invoicePaymentSummary({...recurring,billingPeriod:{visits:4}},invoice,initial)?.firstVisit,undefined);
 assert.equal(invoicePaymentSummary({...recurring,payment:{billingPeriod:{visits:4}}},invoice,initial)?.firstVisit,undefined);
 assert.equal(invoicePaymentSummary({...recurring,dashboard:{}},invoice,initial)?.firstVisit,undefined);
});

test('authoritatively expired unpaid bookings have a distinct private state with no checkout or instructions',async()=>{
 const f=await fixture('owner');try{
  const due=new Date(initial-60_000).toISOString();f.invoice.dueAt=due;
  Object.assign(f.record,{termsVersion:'kraken-agb-2026-12-05-v4',status:'expired',expiredAt:new Date(initial).toISOString(),expirationReason:'payment_deadline',capacityRelease:{state:'released'},scheduling:{status:'needs_reschedule'},payment:{status:'expired',paymentDueAt:due,amountPaidCents:0,refundedCents:0}});
  const response=await f.get('/'+f.locator,f.headers());assert.equal(response.status,200);const data=(await response.json()).data;
  assert.equal(data.state,'expired');assert.equal(data.invoice,undefined);assert.equal(data.paymentDetails,undefined);
  assert.equal((await f.post('/'+f.locator+'/checkout',{language:'de',expectedRevision:3},f.headers())).status,409);
  assert.equal((await f.post('/'+f.locator+'/instructions',{kind:'bank',expectedRevision:3},f.headers())).status,409);
  assert.equal(f.counts().checkoutCount,0);
  f.record.checkout={status:'unknown',gatewayId:42};
  assert.equal((await(await f.get('/'+f.locator,f.headers())).json()).data.state,'checking','An unresolved provider path cannot be labelled expired');
  delete f.record.checkout;f.record.expirationReason=undefined;
  assert.equal((await(await f.get('/'+f.locator,f.headers())).json()).data.state,'checking','A timestamp or status alone is not authoritative expiry');
 }finally{await f.close();}
});
