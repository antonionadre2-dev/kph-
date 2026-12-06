import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import {createInvoicePaymentAccess} from '../server/invoice-payment-access.ts';
import {createInvoicePaymentService,createInvoicePaymentHandler} from '../server/invoice-payment.ts';

const initial=Date.parse('2026-12-06T12:00:00Z');
const email='recipient@example.test',invoiceId='TEST-R-2026-0003';
async function fixture(ownerUid:string|null=null){
 let now=initial,capture=true,rateAllowed=true,sendCount=0,checkoutCount=0,reconcileCount=0,authReads=0,lastCode:any,deleted=false,currentEmail=email,afterCheckout:(()=>void)|undefined;
 const challenges=new Map<string,any>();let tail=Promise.resolve();
 const accessStore={consumeRate:async()=>true,createChallenge:async(value:any)=>{challenges.set(value.id,structuredClone(value));},transactChallenge<T>(id:string,fn:any):Promise<T>{
   const task=tail.then(()=>{const result=fn(structuredClone(challenges.get(id)||null));if(result.next)challenges.set(id,structuredClone(result.next));return result.result;});tail=task.then(()=>{},()=>{});return task;
 }};
 const invoice:any={id:invoiceId,number:invoiceId,bookingId:'TEST-booking',customerId:ownerUid||'guest:synthetic',test:true,status:'open',totalCents:99000,dueAt:'2026-12-15T09:00:00Z',bookingRevision:3,receiptReady:false,documentReady:true,canCheckout:true};
 const source:any={invoice,agreementHash:'a'.repeat(64),documentVersion:1,communicationLocale:'es'};
 const record:any={bookingId:invoice.bookingId,mode:'test',ownerUid,customer:{email},payment:{status:'awaiting_payment'}};
 const invoices={getInternalDocumentSource:async(id:string)=>{if(id!==invoiceId)throw Object.assign(Error(),{code:'INVOICE_NOT_FOUND',status:404});return structuredClone(source);},
   lookupInternalForBooking:async(id:string)=>id===record.bookingId?structuredClone(source):null,
   getDocumentSource:async(actor:any,id:string)=>{if(!actor.admin&&actor.uid!==record.ownerUid)throw Object.assign(Error(),{code:'INVOICE_NOT_FOUND',status:404});return invoices.getInternalDocumentSource(id);},
   getInternalPaymentDetails:async()=>{throw Error('No fictitious bank account');}};
 let rateCalls=0;
 const store={get:async()=>structuredClone(record),consumeRate:async()=>{rateCalls++;return rateAllowed;}};
 (invoices as any).getInternalPaymentAccessSource=async(id:string)=>({source:await invoices.getInternalDocumentSource(id),record:structuredClone(record)});
 const access=createInvoicePaymentAccess({secret:'TEST-only-invoice-secret-longer-than32-characters',store:accessStore,clock:()=>now,sendCode:async(message:any)=>{sendCount++;lastCode=message;}});
 const bookingService={authenticated:async(id:string,token:string)=>{if(id!==record.bookingId||token!=='existing-booking-proof')throw Object.assign(Error(),{code:'BOOKING_NOT_FOUND',status:404});return record;},
   checkoutInvoice:async(_id:string,context:any)=>{checkoutCount++;assert.equal(context.invoiceId,invoiceId);afterCheckout?.();return{link:'https://isolated.payrexx.com/pay'};},
   reconcileInvoice:async()=>{reconcileCount++;record.payment.status='test_paid';Object.assign(invoice,{status:'paid',receiptReady:true,canCheckout:false,paymentProof:{transactionId:'42',amountCents:99000,verifiedAt:new Date(now).toISOString()}});}};
 const documents={getForCommunication:async(_source:any,kind:string,locale:string)=>({filename:`${invoiceId}-${kind}-${locale}.pdf`,bytes:Buffer.from('%PDF-1.4\nTEST fixture\n%%EOF')})};
 const service=createInvoicePaymentService({access,invoices,documents,bookingService,store,origin:'https://kraken.example',mode:'test',paymentReady:true,allowedCheckoutOrigins:['https://isolated.payrexx.com'],clock:()=>now});
 const binding=()=>({invoiceId,agreementHash:source.agreementHash,version:1,mode:'test' as const,ownerUid:record.ownerUid,email,status:invoice.status});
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
 return{get,post,headers,close,guestCookie,locator,invoice,record,source,binding,access,service,authReads:()=>authReads,rateCalls:()=>rateCalls,counts:()=>({sendCount,checkoutCount,reconcileCount}),setCapture:(v:boolean)=>{capture=v;},setRate:(v:boolean)=>{rateAllowed=v;},setDeleted:(v:boolean)=>{deleted=v;},setTime:(v:number)=>{now=v;},setCurrentEmail:(v:string)=>{currentEmail=v;},afterCheckout:(callback:()=>void)=>{afterCheckout=callback;}};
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
   const beforeRateCalls=f.rateCalls();
   assert.equal((await f.get('/'+f.locator.slice(0,-2)+'00')).status,404);
   assert.equal(f.rateCalls(),beforeRateCalls,'Invalid locators must not create any Firestore rate counters');
   const beforeAuth=f.authReads();assert.equal((await f.get('/'+f.locator.slice(0,-2)+'ff',f.headers())).status,404);assert.equal(f.authReads(),beforeAuth,'Invalid locator must not read Auth/deletion data');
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
