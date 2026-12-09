import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerCheckingAlertSender,deliverOwnerCheckingAlert,type CheckingAlertSource,type OwnerCheckingAlert} from '../server/invoice-payment-checking-alert.ts';
const now=Date.parse('2026-12-20T10:00:00Z');
function fixture(){
 const invoice={id:'R-SYNTHETIC-1',bookingId:'booking-synthetic',test:false,status:'open',serviceDate:new Date(now+6*3_600_000).toISOString()};
 let record:any={bookingId:invoice.bookingId,reference:'KABCD2345EFGH',mode:'live',revision:7,customer:{email:'PRIVATE_CUSTOMER_CANARY@example.test'},payment:{status:'pending',amountPaidCents:0},invoicePaymentChecking:{invoiceId:invoice.id,agreementHash:'a'.repeat(64),documentVersion:1,mode:'live',firstReturnedAt:new Date(now-16*60_000).toISOString(),lastCheckedAt:new Date(now).toISOString()}};
 let state='checking',reads=0,mutations=0;
 const readCurrent=async():Promise<CheckingAlertSource>=>{reads++;return structuredClone({record,invoice,agreementHash:'a'.repeat(64),documentVersion:1,state});};
 const mutateBooking=async(_id:string,fn:any)=>{mutations++;record=fn(structuredClone(record));return structuredClone(record);};
 return{invoice,get record(){return record;},set state(value:string){state=value;},get reads(){return reads;},get mutations(){return mutations;},readCurrent,mutateBooking};
}
test('urgent checking is claimed once, re-read canonically and sent without customer facts',async()=>{
 const f=fixture(),sent:OwnerCheckingAlert[]=[];
 const input={invoiceId:f.invoice.id,readCurrent:f.readCurrent,mutateBooking:f.mutateBooking,clock:()=>now,sender:async event=>{sent.push(event);return 'sent' as const;}};
 const results=await Promise.all([deliverOwnerCheckingAlert(input),deliverOwnerCheckingAlert(input)]);
 assert.deepEqual(results.sort(),['already_claimed','sent']);assert.equal(sent.length,1);assert.equal(f.record.invoicePaymentChecking.ownerAlert.status,'sent');
 assert.equal(sent[0].elapsedMinutes,16);assert.equal(sent[0].bookingReference,'KABCD2345EFGH');
 assert.doesNotMatch(JSON.stringify(sent),/CANARY|@|email|customer|amount|iban/i);
 assert.equal(f.record.payment.status,'pending');assert.ok(f.reads>=3);
});
test('TEST, non-checking, settled, stale-agreement and non-urgent sources never claim or send',async()=>{
 for(const change of [f=>{f.record.mode='test';f.invoice.test=true;},f=>{f.state='paid';},f=>{f.invoice.status='paid';},f=>{f.record.payment.amountPaidCents=1;},f=>{f.record.invoicePaymentChecking.agreementHash='wrong';},f=>{f.invoice.serviceDate=new Date(now+12*3_600_000).toISOString();},f=>{f.invoice.serviceDate=new Date(now).toISOString();},f=>{f.record.invoicePaymentChecking.firstReturnedAt=new Date(now-15*60_000).toISOString();}]){
  const f=fixture();change(f);let sent=0;
  assert.equal(await deliverOwnerCheckingAlert({invoiceId:f.invoice.id,readCurrent:f.readCurrent,mutateBooking:f.mutateBooking,clock:()=>now,sender:async()=>{sent++;return 'sent';}}),'not_due');
  assert.equal(sent,0);assert.equal(f.mutations,0);
 }
});
test('missing owner configuration does not create a durable claim',async()=>{
 const f=fixture();assert.equal(await deliverOwnerCheckingAlert({invoiceId:f.invoice.id,readCurrent:f.readCurrent,mutateBooking:f.mutateBooking,clock:()=>now,sender:null}),'not_configured');assert.equal(f.mutations,0);
});
test('canonical settlement after a claim cancels delivery; ambiguous delivery never retries automatically',async()=>{
 const f=fixture();let reads=0,sent=0;
 const read=async()=>{if(++reads===2)f.state='paid';return f.readCurrent();};
 assert.equal(await deliverOwnerCheckingAlert({invoiceId:f.invoice.id,readCurrent:read,mutateBooking:f.mutateBooking,clock:()=>now,sender:async()=>{sent++;return 'sent';}}),'cancelled');assert.equal(sent,0);
 const g=fixture(),input={invoiceId:g.invoice.id,readCurrent:g.readCurrent,mutateBooking:g.mutateBooking,clock:()=>now,sender:async()=>{sent++;throw Error('SECRET_PROVIDER_CANARY');}};
 assert.equal(await deliverOwnerCheckingAlert(input),'unknown');assert.equal(g.record.invoicePaymentChecking.ownerAlert.status,'unknown');
 assert.equal(await deliverOwnerCheckingAlert(input),'already_claimed');assert.equal(sent,1);
});
test('dedicated Make sender rejects unrelated URLs and sanitizes a timed-out delivery',async()=>{
 const secret='synthetic-owner-secret-with-more-than-32-characters';
 assert.equal(createOwnerCheckingAlertSender({}),null);
 for(const url of ['https://attacker.example/hook','https://hook.eu1.make.com/abc?token=private','http://hook.eu1.make.com/abc','https://user:secret@hook.eu1.make.com/abc'])assert.throws(()=>createOwnerCheckingAlertSender({PAYMENT_CHECKING_OWNER_WEBHOOK_URL:url,PAYMENT_CHECKING_OWNER_WEBHOOK_SECRET:secret}),{code:'OWNER_CHECKING_ALERT_CONFIG_INVALID'});
 let calls=0,aborted=false;
 const sender=createOwnerCheckingAlertSender({PAYMENT_CHECKING_OWNER_WEBHOOK_URL:'https://hook.eu1.make.com/synthetic-not-real',PAYMENT_CHECKING_OWNER_WEBHOOK_SECRET:secret},{deadlineMs:5,fetcher:async(_url,init)=>{calls++;init.signal.addEventListener('abort',()=>{aborted=true;});return new Promise<Response>(()=>{});}})!;
 const event:OwnerCheckingAlert={event:'invoice_payment_checking_owner',version:1,mode:'test',id:'a'.repeat(64),invoiceId:'R-SYNTHETIC-1',bookingReference:null,appointmentAt:new Date(now).toISOString(),checkingSince:new Date(now-16*60_000).toISOString(),elapsedMinutes:16};
 assert.equal(await sender(event),'skipped_test');assert.equal(calls,0);
 await assert.rejects(sender({...event,mode:'live'}),error=>{assert.equal((error as any).code,'OWNER_CHECKING_ALERT_UNAVAILABLE');assert.doesNotMatch(String(error),/secret|synthetic|make\.com/);return true;});assert.equal(calls,1);assert.equal(aborted,true);
});
test('dedicated owner sender signs a single request and rejects redirects',async()=>{
 const f=fixture(),source=await f.readCurrent();let calls=0;
 const sender=createOwnerCheckingAlertSender({PAYMENT_CHECKING_OWNER_WEBHOOK_URL:'https://hook.eu1.make.com/synthetic-not-real',PAYMENT_CHECKING_OWNER_WEBHOOK_SECRET:'synthetic-owner-secret-with-more-than-32-characters'},{fetcher:async(_url,init)=>{
  calls++;assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.match(String((init.headers as any)['X-Kraken-Owner-Signature']),/^sha256=[a-f0-9]{64}$/);assert.match(String((init.headers as any)['Idempotency-Key']),/^[a-f0-9]{64}$/);return new Response('',{status:200});
 }})!;
 assert.equal(await deliverOwnerCheckingAlert({invoiceId:f.invoice.id,readCurrent:async()=>source,mutateBooking:f.mutateBooking,sender,clock:()=>now}),'sent');assert.equal(calls,1);
});
