import test from 'node:test';
import assert from 'node:assert/strict';
import {notificationForBooking, prepareCustomerEnvelope, selectedEmailSnapshot} from '../server/customer-notifications.ts';
import {defaultSelection, calculatePrice} from '../src/booking/pricing.ts';
import {CURRENT_TERMS_VERSION} from '../src/legal/terms-version.ts';
import {paymentExpiryMessages} from '../integrations/email-collection/payment-expiry-copy.mjs';

test('unpaid expiry uses its own six-language notice without promising a refund or changing the booking', () => {
  for(const language of ['de','en','es','fr','it','pt'] as const){
    const selection=defaultSelection('endOfTenancy'),quote=calculatePrice(selection);
    const record={bookingId:'synthetic-expired-request',reference:'K-TEST-EXPIRED',mode:'test',status:'expired',selection,quote,
      language,languageSnapshot:selectedEmailSnapshot(language),termsVersion:CURRENT_TERMS_VERSION,
      customer:{name:'TEST Expired',email:'expiry@example.test',address:'Testweg 1',postalCode:'8203',city:'Schaffhausen'},
      scheduling:{status:'expired',date:'2027-01-12',time:'10:00',timeZone:'Europe/Zurich'},
      payment:{model:'full_prepayment',status:'expired',amountPaidCents:0,totalDueCents:quote.totalCents,amountDueNowCents:quote.totalCents}};
    const original=structuredClone(record);
    const notification=notificationForBooking(record,'cancellation_confirmed','synthetic-expired-'+language,{paymentExpired:true});
    assert.equal(notification.renderData.paymentExpired,true);
    assert.equal(notification.renderData.appointment.status,'cancelled');
    assert.deepEqual(notification.renderData.termsSummary.rows,[]);
    assert.deepEqual(notification.renderData.termsSummary.sections,[]);
    const copy=paymentExpiryMessages[language],envelope=prepareCustomerEnvelope(notification,
      {primary:'https://kraken.example/quote',secondary:'https://kraken.example/kontakt'},'https://kraken.example');
    assert.equal(envelope.language,language);assert.ok(envelope.subject.includes(copy.title));
    for(const text of [copy.body,copy.next,copy.note])assert.ok(envelope.text.includes(text),language+': '+text);
    assert.ok(envelope.text.includes(copy.intro.replace('{{bookingReference}}',record.reference)));
    assert.doesNotMatch(envelope.text,/refund|reimburse|rückerstatt|erstatt|reembolso|rembours|rimbor/iu);
    assert.deepEqual(record,original);
  }
});
