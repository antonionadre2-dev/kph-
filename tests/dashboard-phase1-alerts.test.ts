import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDashboardAlerts} from '../server/dashboard-alerts.ts';
import {auditActorName,isMailIncident} from '../components/account/admin-presentation.ts';
import {serviceName} from '../src/config/service-names.mjs';
import {adminCopy,adminServices} from '../components/account/adminCopy.ts';
import {customerServiceLabels} from '../components/account/customerCopy.ts';
import type {Booking} from '../src/dashboard/types.ts';

const now=Date.parse('2026-12-05T12:00:00Z'),hour=3_600_000;
const stamp=(hours:number)=>new Date(now+hours*hour).toISOString();
function booking(extra:Partial<Booking>={}):Booking{return{id:'synthetic-order',reference:'TEST-PHASE1',isTest:true,status:'confirmed',confirmedStart:stamp(24),requestedStart:stamp(24),proposedStart:null,requiresCustomerAcceptance:false,price:{totalCents:10000,currency:'CHF',pricingVersion:'fixture'},confirmedPrice:{totalCents:10000,currency:'CHF',pricingVersion:'fixture'},paidCents:0,paymentStatus:'awaiting_payment',refundStatus:'none',...extra} as Booking;}
const alerts=(rows:Booking[],mode:'test'|'live'='test')=>buildDashboardAlerts(rows,{now,mode});

test('server urgency uses strict future 48/72-hour windows and separates TEST from live',()=>{
 assert.equal(alerts([booking()])[0].kind,'unpaid_service_48h');
 for(const hours of [0,-1,48,49])assert.deepEqual(alerts([booking({confirmedStart:stamp(hours)})]),[]);
 assert.deepEqual(alerts([booking()],'live'),[]);
 assert.equal(alerts([booking({isTest:false})],'live').length,1);
 for(const hours of [0,-1,72,73])assert.deepEqual(alerts([booking({status:'requested',requestedStart:stamp(hours)})]),[]);
 assert.equal(alerts([booking({status:'requested',requestedStart:stamp(71)})])[0].kind,'unconfirmed_request_72h');
 assert.deepEqual(buildDashboardAlerts([booking()],{now:NaN,mode:'test'}),[]);
});
test('paid, cancelled, completed, invalid prices and accepted-date-pending records never claim an unpaid confirmed service',()=>{
 for(const extra of [{paidCents:10000},{paymentStatus:'paid'},{status:'cancelled'},{status:'completed'},{confirmedStart:'bad'},{requiresCustomerAcceptance:true},{confirmedPrice:null,price:{totalCents:null}},{confirmedPrice:{totalCents:0}}])assert.deepEqual(alerts([booking(extra as Partial<Booking>)]),[]);
 const partial=alerts([booking({paidCents:3000,paymentStatus:'processing'})]);assert.equal(partial.length,1);assert.equal(partial[0].canResendPaymentLink,false);
 assert.equal(alerts([booking({legacy:true})])[0].canResendPaymentLink,false);
 assert.equal(alerts([booking({refundStatus:'processing'})])[0].canResendPaymentLink,false);
});
test('unconfirmed proposals use their proposed instant, sort by appointment and never offer payment resend',()=>{
 const rows=alerts([booking({id:'later',status:'requested',requestedStart:stamp(70)}),booking({id:'earlier',status:'date_proposed',proposedStart:stamp(3),requestedStart:stamp(-24),requiresCustomerAcceptance:true})]);
 assert.deepEqual(rows.map(row=>row.bookingId),['earlier','later']);assert.ok(rows.every(row=>!row.canResendPaymentLink));
});
test('activity names never expose an actor UID and bounced messages count as mail incidents',()=>{
 const data={session:{uid:'synthetic-uid-owner',name:'Antonio'},customers:[{id:'synthetic-uid-customer',name:'Cliente de prueba'}]} as any;
 const event={actor:'synthetic-uid-owner'} as any;
 assert.equal(auditActorName(event,data),'Antonio');
 assert.equal(auditActorName({...event,actor:'unknown-private-uid'},data),'');
 assert.equal(auditActorName({...event,actorName:'synthetic-uid-owner'},data),'');
 assert.equal(auditActorName({...event,actor:'synthetic-uid-customer'},data),'Cliente de prueba');
 assert.equal(isMailIncident('bounced'),true);assert.equal(isMailIncident('delivered'),false);
});
test('the six dashboard service labels and invoice/public service aliases use the same canonical names',async()=>{
 await import('./helpers/load-account-locales.mjs');
 for(const language of ['de','en','es','pt','it','fr']){
  const admin=adminServices(adminCopy(language)),customer=customerServiceLabels(language);
  for(const service of ['windows','regular','deep','moveout','moving','construction'] as const){
   assert.equal(admin[service],serviceName(language,service));assert.equal(customer[service],serviceName(language,service));
  }
  assert.equal(serviceName(language,'moveout'),serviceName(language,'endOfTenancy'));
 }
 assert.equal(adminServices(adminCopy('es')).moveout,'Limpieza de fin de alquiler');
 assert.equal(adminServices(adminCopy('de')).moveout,'Umzugsreinigung');
});
