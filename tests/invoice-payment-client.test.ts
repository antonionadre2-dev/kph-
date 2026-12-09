import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvoicePaymentClient,checkedInvoicePaymentData,checkedInvoicePaymentLink} from '../src/invoicing/payment-page-client.ts';
import {BookingInvoiceClientError} from '../src/invoicing/client.ts';
import {bookingCanOpenPaymentPage,invoiceCanOpenPaymentPage} from '../src/invoicing/payment-page-actions.ts';
import {paymentReturnHint,paymentReturnClock,paymentReturnDisplayState} from '../src/invoicing/payment-page-state.ts';

const locator='a1'.repeat(100),path='/es/zahlung/'+locator;
const identity={uid:'TEST-customer',getIdToken:async()=>'TEST-identity-token'};
const capabilities={paymentReady:true,onlineCheckoutOffered:true,paymentBrands:[{id:'twint',label:'TWINT'}],allowedCheckoutOrigins:['https://test-instance.payrexx.com']};
const names=Object.fromEntries(['de','en','es','pt','it','fr'].map(l=>[l,'TEST cleaning'])) as any;
const address={name:'TEST customer',street:'Testweg',houseNumber:'1',postalCode:'8004',city:'Zürich',country:'CH'};
const invoice:any={id:'TEST-R-2026-0001',number:'TEST-R-2026-0001',bookingId:'TEST-booking',customerId:identity.uid,locale:'es',customer:address,serviceAddress:address,serviceName:names,serviceDate:'2026-12-17T09:00:00Z',issuedAt:'2026-12-06T12:00:00Z',dueAt:'2026-12-15T09:00:00Z',currency:'CHF',lines:[{description:names,quantity:1,unitCents:99000,totalCents:99000}],totalCents:99000,status:'open',refundedCents:0,test:true,bookingRevision:3,canCheckout:true,documentReady:true};
const ready={state:'ready',invoice,capabilities};
const origin='https://kraken.example';

test('page reads and link requests use same-origin private transport and explicit identity, never an amount',async()=>{
 const calls:any[]=[];
 const client=createInvoicePaymentClient({origin,identity:()=>identity,fetcher:async(url,init)=>{calls.push({url:new URL(String(url)),init});return Response.json(String(url).endsWith('/config')?{}:String(url).endsWith('/link')?{data:{path}}:{data:ready});}});
 assert.equal((await client.read(locator)).invoice?.id,invoice.id);
 assert.equal(await client.link({invoiceId:invoice.id,language:'es'}),path);
 assert.equal(calls.length,3);assert.ok(calls[1].url.pathname.endsWith('/config'));
 assert.deepEqual(JSON.parse(calls[2].init.body),{invoiceId:invoice.id,language:'es'});
 for(const call of calls){assert.equal(call.url.origin,origin);assert.equal(call.init.credentials,'same-origin');assert.equal(call.init.cache,'no-store');assert.equal(call.init.redirect,'error');assert.equal(call.init.referrerPolicy,'no-referrer');assert.ok(!call.url.href.includes('TEST-identity-token'));}
 assert.equal(calls[0].init.headers.Authorization,'Bearer TEST-identity-token');
});

test('guest minting uses the existing booking access only in its header and no Firebase account is created',async()=>{
 const calls:any[]=[];
 const client=createInvoicePaymentClient({origin,identity:()=>null,fetcher:async(url,init)=>{calls.push({url:String(url),init});return Response.json(String(url).endsWith('/config')?{}:{data:{path}});}});
 assert.equal(await client.link({bookingId:'TEST-booking',language:'es'},{bookingAccess:'TEST-private-booking-access'}),path);
 const call=calls[1];assert.equal(call.init.headers['X-Kraken-Booking-Access'],'TEST-private-booking-access');assert.equal(call.init.headers.Authorization,undefined);
 assert.ok(calls.every(call=>!call.url.includes('TEST-private-booking-access')));
 assert.deepEqual(JSON.parse(call.init.body),{bookingId:'TEST-booking',language:'es'});
});

test('an identity error or identity change cannot downgrade to anonymous guest access',async()=>{
 let network=0;
 const broken=createInvoicePaymentClient({origin,identity:()=>({...identity,getIdToken:async()=>{throw Error('TEST token failed');}}),fetcher:async()=>{network++;throw Error('No request');}});
 await assert.rejects(broken.read(locator));assert.equal(network,0);
 let person:any=identity;
 const changed=createInvoicePaymentClient({origin,identity:()=>person,fetcher:async()=>({ok:true,json:async()=>{person=null;return {data:ready};}} as Response)});
 await assert.rejects(changed.read(locator),{code:'SESSION_CHANGED'});
});

test('a stalled token or mutation-prime operation never starts a late POST after timeout',async()=>{
 let release:(value:string)=>void=()=>{},network=0;
 const slow={...identity,getIdToken:()=>new Promise<string>(resolve=>{release=resolve;})};
 const client=createInvoicePaymentClient({origin,identity:()=>slow,deadlineMs:10,fetcher:async()=>{network++;throw Error('No request');}});
 await assert.rejects(client.link({invoiceId:invoice.id,language:'es'}),{code:'REQUEST_TIMEOUT'});release('TEST-token');
 await new Promise(resolve=>setTimeout(resolve,10));assert.equal(network,0);
 let finish:(value:Response)=>void=()=>{};
 const prime=createInvoicePaymentClient({origin,identity:()=>null,deadlineMs:10,fetcher:async()=>{network++;return new Promise<Response>(resolve=>{finish=resolve;});}});
 await assert.rejects(prime.requestCode(locator,'es'),{code:'REQUEST_TIMEOUT'});finish(Response.json({}));
 await new Promise(resolve=>setTimeout(resolve,10));assert.equal(network,1,'Only the initial config GET was made');
});

test('before-proof payloads reject private data and paid state requires canonical proof',()=>{
 assert.equal(checkedInvoicePaymentData({state:'verify_email',requiresAccount:true,capabilities}).requiresAccount,true);
 for(const state of ['verify_email','expired','void','error'])assert.throws(()=>checkedInvoicePaymentData({state,invoice,capabilities}),BookingInvoiceClientError);
 assert.throws(()=>checkedInvoicePaymentData({...ready,state:'paid'}),BookingInvoiceClientError);
 const paid={...invoice,status:'paid',canCheckout:false,receiptReady:true,paymentProof:{transactionId:'42',amountCents:99000,verifiedAt:null}};
 assert.equal(checkedInvoicePaymentData({state:'paid',invoice:paid,capabilities}).invoice?.receiptReady,true);
 assert.throws(()=>checkedInvoicePaymentData({state:'paid',invoice:{...paid,paymentProof:{...paid.paymentProof,amountCents:1}},capabilities}),BookingInvoiceClientError);
});

test('invalid bank details are omitted without disabling the independent verified online action',()=>{
 const result=checkedInvoicePaymentData({...ready,paymentDetails:{invoiceId:invoice.id,number:invoice.number,bank:{iban:'invalid'}}});
 assert.equal(result.paymentDetails,undefined);assert.equal(result.invoice?.canCheckout,true);assert.equal(result.capabilities.paymentReady,true);
});

test('code requests and redemption retain private POST transport and verify exact success shapes',async()=>{
 const calls:any[]=[],challengeId='ab'.repeat(24),expiresAt=Date.now()+600000;
 const client=createInvoicePaymentClient({origin,identity:()=>null,fetcher:async(url,init)=>{calls.push({url:String(url),init});return Response.json(String(url).endsWith('/config')?{}:String(url).endsWith('/request-code')?{data:{status:'accepted',challengeId,expiresAt}}:{data:{verified:true}});}});
 assert.deepEqual(await client.requestCode(locator,'de'),{challengeId,expiresAt});
 await client.verifyCode(locator,challengeId,'012345');
 assert.deepEqual(JSON.parse(calls[3].init.body),{challengeId,code:'012345'});
 await assert.rejects(client.verifyCode(locator,challengeId,'invalid'),{code:'INVALID_VERIFICATION_REQUEST'});assert.equal(calls.length,4);
});

test('checkout accepts only current mode and configured HTTPS provider origin; return query is never payment proof',async()=>{
 let result:any={url:'https://test-instance.payrexx.com/pay',isTest:true};
 const client=createInvoicePaymentClient({origin,identity:()=>identity,fetcher:async(url)=>Response.json(String(url).endsWith('/config')?{}:{data:result})});
 assert.equal(await client.checkout(locator,invoice,'es','TEST-checkout-key',capabilities.allowedCheckoutOrigins),result.url);
 for(const value of [{url:'https://attacker.invalid/pay',isTest:true},{url:'https://user:secret@test-instance.payrexx.com/pay',isTest:true},{url:'javascript:alert(1)',isTest:true},{url:'https://test-instance.payrexx.com/pay',isTest:false}]){
  result=value;await assert.rejects(client.checkout(locator,invoice,'es','TEST-checkout-key',capabilities.allowedCheckoutOrigins),BookingInvoiceClientError);
 }
});

test('PDF reads require PDF bytes, preserve guest cookies and never accept an HTML login page',async()=>{
 let response=()=>new Response('%PDF-TEST',{headers:{'Content-Type':'application/pdf'}});
 const client=createInvoicePaymentClient({origin,identity:()=>null,fetcher:async()=>response()});
 assert.equal((await client.download(locator,'invoice','fr')).type,'application/pdf');
 response=()=>new Response('<html>Sign in</html>',{headers:{'Content-Type':'application/pdf'}});
 await assert.rejects(client.download(locator,'receipt','es'),{code:'INVALID_DOCUMENT'});
});

test('link projection accepts only the exact private local payment route',()=>{
 assert.equal(checkedInvoicePaymentLink({path}),path);
 for(const value of ['https://attacker.invalid'+path,'//attacker.invalid'+path,path+'?token=secret',path+'#x','/es/dashboard','/es/zahlung/'+locator.toUpperCase()])assert.throws(()=>checkedInvoicePaymentLink({path:value}),BookingInvoiceClientError);
});

test('page entry remains available for overdue/completed TEST invoices without authorizing a charge',()=>{
 const caps={invoicePaymentPage:true,allowedCheckoutOrigins:[]};
 assert.equal(invoiceCanOpenPaymentPage({...invoice,status:'overdue',canCheckout:false},caps),true);
 const booking:any={id:'TEST-booking',status:'completed',paymentStatus:'awaiting_payment',refundStatus:'none',paidCents:0,refundedCents:0,isTest:true,requiresCustomerAcceptance:false,confirmedPrice:{currency:'CHF',totalCents:99000}};
 assert.equal(bookingCanOpenPaymentPage(booking,caps),true);
 for(const change of [{status:'cancelled'},{legacy:true},{paidCents:99000},{requiresCustomerAcceptance:true},{paymentStatus:'paid'}])assert.equal(bookingCanOpenPaymentPage({...booking,...change},caps),false);
 assert.equal(bookingCanOpenPaymentPage(booking,{...caps,invoicePaymentPage:false}),false);
});

test('provider return hints never prove settlement or override a canonical checking/paid result',()=>{
 assert.equal(paymentReturnHint('?payment=success'),'success');assert.equal(paymentReturnHint('?payment=paid'),null);
 assert.equal(paymentReturnDisplayState('ready','success',false),'checking');
 assert.equal(paymentReturnDisplayState('ready','failed',false),'checking');assert.equal(paymentReturnDisplayState('ready','cancelled',false),'checking');
 for(const state of ['paid','checking','verify_email','void','error'] as const)for(const hint of ['success','failed','cancelled'] as const)assert.equal(paymentReturnDisplayState(state,hint,false),state);
 assert.equal(paymentReturnDisplayState('ready','failed',true),'checking','An awaiting response cannot prove a provider failure');
 assert.equal(paymentReturnDisplayState('failed','success',true),'failed','A verified rejection can be retried');
 for(const state of ['awaiting_payment','instructions_issued','failed'] as const)for(const hint of ['success','failed','cancelled'] as const)assert.equal(paymentReturnDisplayState(state,hint,false),'checking');
});

test('ten-minute return clock is stable on re-render and resets for a different invoice or return query',()=>{
 const first=paymentReturnClock(null,'invoice-A|?payment=success','success',1000);
 assert.equal(first.at,1000);assert.equal(paymentReturnClock(first,first.key,'success',9000),first);
 const second=paymentReturnClock(first,'invoice-B|?payment=success','success',9000);assert.equal(second.at,9000);
 assert.equal(paymentReturnClock(second,'invoice-B|?payment=failed','failed',15000).at,15000);
 assert.equal(paymentReturnClock(second,'invoice-B|',null,15000).at,null);
});

test('issuing instructions uses explicit private POST and a stable invoice-bound key without sending browser money',async()=>{
 const calls:any[]=[];
 const client=createInvoicePaymentClient({origin,identity:()=>identity,fetcher:async(url,init)=>{calls.push({url:String(url),init});return Response.json(String(url).endsWith('/config')?{}:{data:{...ready,state:'instructions_issued'}});}});
 for(let i=0;i<2;i++)assert.equal((await client.instructions(locator,invoice,'bank')).state,'instructions_issued');
 const actions=calls.filter(call=>call.url.endsWith('/instructions'));assert.equal(actions.length,2);
 assert.equal(actions[0].init.method,'POST');assert.deepEqual(JSON.parse(actions[0].init.body),{kind:'bank',expectedRevision:3});
 assert.equal(actions[0].init.headers['Idempotency-Key'],actions[1].init.headers['Idempotency-Key']);
 assert.equal(checkedInvoicePaymentData({...ready,state:'awaiting_payment'}).state,'awaiting_payment');
});

test('unverified or malformed summary fields cannot fabricate private facts or a guarantee',()=>{
 for(const summary of [{version:1,firstVisit:false},{version:1,currentTerms:true,handover:{at:'2026-12-25T10:00:00Z',cleaningEndsAt:'2026-12-17T10:00:00Z',withinGuaranteeWindow:true}},{version:1,cancellation:{freeUntil:'2026-12-15T09:00:00Z',freeWindowEnded:false}},{version:1,customerEmail:'private@example.test'}])assert.throws(()=>checkedInvoicePaymentData({...ready,summary}),BookingInvoiceClientError);
 assert.throws(()=>checkedInvoicePaymentData({state:'verify_email',summary:{version:1,currentTerms:true},capabilities}),BookingInvoiceClientError);
});
