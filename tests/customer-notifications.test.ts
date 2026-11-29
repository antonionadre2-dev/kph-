import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePrice,defaultSelection } from '../src/booking/pricing.ts';
import { selectedEmailSnapshot,notificationForBooking,prepareCustomerEnvelope,bookingEmailLinks } from '../server/customer-notifications.ts';

test('a provider TEST payment remains visibly labelled in the new persisted receipt',()=>{
  const selection=defaultSelection('regular'),quote=calculatePrice(selection);
  const record={bookingId:'synthetic-booking',reference:'K-SYNTHETIC',mode:'test',selection,quote,language:'es',languageSnapshot:selectedEmailSnapshot('es'),
    customer:{name:'Cliente de prueba',email:'synthetic@example.test',city:'Schaffhausen',postalCode:'8203',address:'Dirección sintética 1'},
    scheduling:{status:'confirmed',date:'2026-12-01',time:'10:00'},payment:{amountDueNowCents:1500,amountPaidCents:1500,remainingBalanceCents:8500,status:'test_paid'}};
  const notification=notificationForBooking(record,'deposit_received','synthetic-settled-event');
  const envelope=prepareCustomerEnvelope(notification,{primary:'https://kraken.example/quote?lang=es',secondary:'https://kraken.example/kontakt?lang=es'},'https://kraken.example');
  assert.match(envelope.subject,/^\[TEST\]/);assert.match(envelope.text,/PRUEBA · Sin pago real/);assert.match(envelope.html,/PRUEBA · Sin pago real/);
  assert.equal(envelope.language,'es');assert.equal(envelope.to,'synthetic@example.test');
});

test('owned dashboard emails open the actual localized bookings tab without a bearer capability',()=>{
  for(const language of ['de','en','es','pt','it','fr']){
    const links=bookingEmailLinks({bookingId:'synthetic-booking',ownerUid:'synthetic-customer',dashboard:{version:1}},{languageSnapshot:selectedEmailSnapshot(language)},'https://kraken.example','synthetic-private-capability');
    const primary=new URL(links.primary),secondary=new URL(links.secondary),prefix=language==='de'?'':`/${language}`;
    assert.equal(primary.pathname,`${prefix}/dashboard`);assert.equal(primary.searchParams.get('tab'),'bookings');assert.equal(primary.hash,'');assert.equal(secondary.pathname,`${prefix}/kontakt`);assert.doesNotMatch(JSON.stringify(links),/synthetic-private-capability/);
  }
});

test('guest requests retain their existing authorized link even after staff added dashboard metadata',()=>{
  for(const dashboard of [undefined,{version:1}]){
    const links=bookingEmailLinks({bookingId:'synthetic-guest',dashboard},{languageSnapshot:selectedEmailSnapshot('es')},'https://kraken.example','synthetic-private-capability'),primary=new URL(links.primary);
    assert.equal(primary.pathname,'/quote');assert.equal(primary.searchParams.get('booking'),'synthetic-guest');assert.equal(primary.searchParams.get('lang'),'es');assert.equal(primary.hash,'#access=synthetic-private-capability');
  }
});
