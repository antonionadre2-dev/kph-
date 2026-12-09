import test from 'node:test';
import assert from 'node:assert/strict';
import type { BookingInvoice } from '../src/invoicing/types.ts';
import { BookingInvoiceClientError, checkedBookingInvoice, createBookingInvoiceClient } from '../src/invoicing/client.ts';
import { checkedInvoiceCheckoutUrl, invoiceCanUseBookingCheckout } from '../src/invoicing/presentation.ts';
import type { Booking } from '../src/dashboard/types.ts';

const translations=Object.fromEntries(['de','en','es','pt','it','fr'].map(locale=>[locale,'Local fixture'])) as any;
const address={name:'Local customer',street:'Local street',houseNumber:'1',postalCode:'8203',city:'Schaffhausen',country:'CH'};
const invoice:BookingInvoice={id:'invoice-1',number:'R-2026-0001',bookingId:'booking-1',customerId:'customer-1',locale:'es',customer:address,serviceAddress:address,serviceName:translations,serviceDate:'2026-12-04T09:00:00+01:00',issuedAt:'2026-11-29T10:00:00Z',dueAt:'2026-12-02T09:00:00+01:00',currency:'CHF',lines:[{description:translations,quantity:1,unitCents:45000,totalCents:45000}],totalCents:45000,status:'open',refundedCents:0,test:false,bookingRevision:3,canCheckout:true,documentReady:true,receiptReady:false};
const booking={id:invoice.bookingId,customerId:invoice.customerId,revision:3,isTest:false,status:'confirmed',paymentStatus:'awaiting_payment',refundStatus:'none',confirmedPrice:{totalCents:45000,currency:'CHF'},price:{totalCents:45000,currency:'CHF'},confirmedStart:'2026-12-04T09:00:00+01:00',requiresCustomerAcceptance:false,paidCents:0,refundedCents:0} as Booking;
const capabilities={payments:true,paymentReady:true,onlineCheckoutOffered:true,allowedCheckoutOrigins:['https://krakenpfm.payrexx.com']};
const identity={uid:'customer-1',async getIdToken(){return 'fixture-token-only';}};
const base={uid:identity.uid,identity:()=>identity,origin:'https://krakenpfm.ch'};

test('production invoice reads are private same-origin GETs; only explicit issue posts server snapshot identifiers',async()=>{
 const calls:Array<{url:URL;init:RequestInit}>=[];let primed=0;
 const client=createBookingInvoiceClient({...base,prepareMutation:async()=>{primed++;},fetcher:async(input,init)=>{const url=new URL(String(input));calls.push({url,init:init!});return Response.json({data:url.pathname.endsWith('/invoices')?[invoice]:invoice});}});
 assert.equal((await client.list())[0].id,invoice.id);await client.get(invoice.id);
 assert.equal(primed,0);assert.ok(calls.every(row=>row.init.method==='GET'));
 await client.issue(invoice.bookingId,3,'local-issue-fixture-0001');assert.equal(primed,1);
 const last=calls[2];assert.equal(last.url.pathname,'/api/kraken-dashboard/invoices/issue');
 assert.deepEqual(JSON.parse(String(last.init.body)),{bookingId:invoice.bookingId,expectedRevision:3});
 assert.equal((last.init.headers as any)['If-Match'],'"3"');assert.equal((last.init.headers as any)['Idempotency-Key'],'local-issue-fixture-0001');
 for(const {url,init} of calls){assert.equal(url.origin,'https://krakenpfm.ch');assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');assert.equal((init.headers as any).Authorization,'Bearer fixture-token-only');assert.ok(!url.href.includes('fixture-token'));}
});

test('identity changes after JSON or PDF body reads discard private data',async()=>{
 let current=identity;
 const client=createBookingInvoiceClient({...base,identity:()=>current,fetcher:async()=>({ok:true,json:async()=>{current={...identity,uid:'other-user'};return {data:[invoice]};}} as Response)});
 await assert.rejects(client.list(),{code:'SESSION_CHANGED'});
 current=identity;
 const pdf=createBookingInvoiceClient({...base,identity:()=>current,fetcher:async()=>({ok:true,headers:new Headers({'content-type':'application/pdf'}),blob:async()=>{current={...identity,uid:'other-user'};return new Blob(['%PDF-local']);}} as Response)});
 await assert.rejects(pdf.download(invoice.id,'invoice'),{code:'SESSION_CHANGED'});
});

test('whole operation timeout prevents an issue POST after a stalled identity or capture step',async()=>{
 let network=0,release:(()=>void)|undefined;
 const client=createBookingInvoiceClient({...base,deadlineMs:10,prepareMutation:()=>new Promise<void>(resolve=>{release=resolve;}),fetcher:async()=>{network++;return Response.json({data:invoice});}});
 await assert.rejects(client.issue(invoice.bookingId,3,'local-timeout-key'),{code:'REQUEST_TIMEOUT'});release?.();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(network,0);
});

test('PDF transport validates document bytes instead of downloading an HTML/error response',async()=>{
 const client=createBookingInvoiceClient({...base,fetcher:async()=>new Response('%PDF-local-fixture',{headers:{'content-type':'application/pdf'}})});
 assert.equal((await client.download(invoice.id,'invoice')).type,'application/pdf');
 for(const response of [()=>new Response('<html>no document</html>',{headers:{'content-type':'text/html'}}),()=>new Response('<html>bad bytes</html>',{headers:{'content-type':'application/pdf'}})]){
  const bad=createBookingInvoiceClient({...base,fetcher:async()=>response()});await assert.rejects(bad.download(invoice.id,'invoice'),{code:'INVALID_DOCUMENT'});
 }
});

test('DTO validation distinguishes TEST and LIVE without inventing method/date and rejects inconsistent money',()=>{
 assert.equal(checkedBookingInvoice(invoice).test,false);
 assert.equal(checkedBookingInvoice({...invoice,test:true,number:'TEST-R-2026-0001'}).test,true);
 const paid={...invoice,status:'paid',canCheckout:false,receiptReady:true,paymentProof:{transactionId:'real-field-fixture',amountCents:45000,verifiedAt:null}};
 assert.equal(checkedBookingInvoice(paid).payment,undefined);
 for(const invalid of [{...invoice,totalCents:1},{...invoice,test:false,number:'TEST-R-2026-0001'},{...invoice,bookingRevision:0},{...invoice,status:'paid',canCheckout:false},{...paid,canCheckout:true},{...invoice,currency:'USD'}])assert.throws(()=>checkedBookingInvoice(invalid),{code:'INVALID_INVOICE_DATA'});
});

test('checkout is bound to current booking revision, mode, amount and the existing provider allowlist',()=>{
 assert.equal(invoiceCanUseBookingCheckout(invoice,booking,capabilities),true,'Current server capability offers LIVE checkout');
 const testInvoice={...invoice,test:true,number:'TEST-R-2026-0001'},testBooking={...booking,isTest:true};
 assert.equal(invoiceCanUseBookingCheckout(testInvoice,testBooking,capabilities),true);
 for(const changed of [{...testBooking,revision:4},{...testBooking,isTest:false},{...testBooking,paidCents:45000,paymentStatus:'paid'},{...testBooking,confirmedPrice:{...testBooking.confirmedPrice,totalCents:1}},{...testBooking,requiresCustomerAcceptance:true}] as Booking[])assert.equal(invoiceCanUseBookingCheckout(testInvoice,changed,capabilities),false);
 assert.equal(invoiceCanUseBookingCheckout(testInvoice,testBooking,{...capabilities,paymentReady:false}),false);
 assert.equal(invoiceCanUseBookingCheckout(testInvoice,testBooking,{...capabilities,onlineCheckoutOffered:false}),false);
 assert.equal(invoiceCanUseBookingCheckout(testInvoice,testBooking,{...capabilities,onlineCheckoutOffered:undefined}),false);
 assert.equal(invoiceCanUseBookingCheckout(testInvoice,testBooking,{...capabilities,payments:false}),false);
 assert.equal(invoiceCanUseBookingCheckout(invoice,booking,{...capabilities,payments:false}),false);
 const result={url:'https://krakenpfm.payrexx.com/?payment=fixture',isTest:false,message:'ready'};
 assert.equal(checkedInvoiceCheckoutUrl(invoice,result,capabilities.allowedCheckoutOrigins),result.url);
 for(const changed of [{...result,isTest:true},{...result,url:'https://attacker.invalid/'},{...result,url:'https://user:secret@krakenpfm.payrexx.com/'},{...result,url:'javascript:alert(1)'}])assert.throws(()=>checkedInvoiceCheckoutUrl(invoice,changed,capabilities.allowedCheckoutOrigins),BookingInvoiceClientError);
});

test('verified provider method is optional for historical invoices and rejects unknown DTO values',()=>{
 const proof={transactionId:'42',amountCents:invoice.totalCents,verifiedAt:null};
 const paid={...invoice,status:'paid',canCheckout:false,paymentProof:proof};
 assert.equal(checkedBookingInvoice(paid).paymentProof?.method,undefined);
 assert.equal(checkedBookingInvoice({...paid,paymentProof:{...proof,method:'twint'}}).paymentProof?.method,'twint');
 assert.throws(()=>checkedBookingInvoice({...paid,paymentProof:{...proof,method:'invoice'}}),{code:'INVALID_INVOICE_DATA'});
});

test('authenticated invoice instructions state cannot masquerade as settled or reviewed payment', () => {
  const issued = { ...invoice, paymentInstructionsIssued: true };
  assert.equal(checkedBookingInvoice(issued).paymentInstructionsIssued, true);
  for (const changed of [
    { paymentInstructionsIssued: 'true' }, { status: 'void' }, { receiptReady: true },
    { paymentReviewCode: 'PAYMENT_CHECKOUT_REVIEW_REQUIRED', canCheckout: false }, { refundedCents: 100 },
    { replacementInvoiceId: 'replacement' },
  ]) assert.throws(() => checkedBookingInvoice({ ...issued, ...changed }), { code: 'INVALID_INVOICE_DATA' });
});
