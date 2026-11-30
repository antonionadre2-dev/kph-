import test from 'node:test';
import assert from 'node:assert/strict';
import {renderBookingEmail} from '../server/booking-email.ts';
import {notificationForBooking,prepareCustomerEnvelope,selectedEmailSnapshot} from '../server/customer-notifications.ts';
import {prepareCollectionEnvelope} from '../integrations/email-collection/index.mjs';
import {defaultSelection,calculatePrice} from '../src/booking/pricing.ts';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
import {publicHref} from '../src/routing/site-paths.ts';

const languages=['de','en','es','pt','it','fr'] as const;
const origin='https://kraken.example.test';
function record(language:string){
 const selection={...defaultSelection('regular'),frequency:'once' as const},quote=calculatePrice(selection);
 return{bookingId:'TEST-request-invitation',reference:'K-TEST-INVITE',mode:'live',termsVersion:BOOKING_TERMS_VERSION,selection,quote,language,languageSnapshot:selectedEmailSnapshot(language),
  customer:{name:'TEST Client',email:'fixture@example.test',address:'Teststrasse 1',postalCode:'8203',city:'Schaffhausen'},scheduling:{status:'requested',date:'2026-12-04',time:'10:00',timeZone:'Europe/Zurich'},
  payment:{model:'full_prepayment',totalDueCents:quote.totalCents,amountDueNowCents:quote.totalCents,amountPaidCents:0,refundedCents:0,status:'awaiting_confirmation'}};
}
const copy={de:'Konto erstellen',en:'Create an account',es:'Crear cuenta',pt:'Criar conta',it:'Creare un account',fr:'Créer un compte'};
test('new request acknowledgements offer optional localized registration without prefill, changed identity or changed idempotency',()=>{
 for(const language of languages){
  const value=record(language),notification=notificationForBooking(value,'request_received','TEST-request-'+language),saved=JSON.stringify(notification);
  const links={primary:origin+'/quote?booking=TEST',secondary:origin+'/kontakt'},before=prepareCollectionEnvelope(notification,links,origin);
  const email=prepareCustomerEnvelope(notification,links,origin),url=new URL(publicHref('/register',language),origin).href;
  assert.ok(email.text.includes(url));assert.ok(email.html.includes(`href="${url}"`));assert.ok(email.text.includes(copy[language]));
  assert.deepEqual(email.from,before.from);assert.equal(email.to,before.to);assert.equal(email.subject,before.subject);assert.equal(email.idempotencyKey,before.idempotencyKey);
  assert.equal(email.notificationId,before.notificationId);assert.equal(JSON.stringify(notification),saved);
  const target=new URL(url);assert.equal(target.search,'');assert.equal(target.hash,'');
  assert.doesNotMatch(email.text,/one.click|un solo clic|prefill|pre-filled|prerrellen/i);
  if(language==='es')assert.match(email.text,/Para su próxima solicitud, puede guardar sus datos en Mi Kraken: Crear cuenta\./);
 }
});
test('receipt notifications remain byte-for-byte unchanged and never acquire the request registration line',()=>{
 for(const language of languages){
  const value=record(language);value.payment={...value.payment,status:'paid',amountPaidCents:value.quote.totalCents};
  const notification=notificationForBooking(value,'payment_received','TEST-paid-'+language),links={primary:origin+'/quote?booking=TEST',secondary:origin+'/kontakt'};
  assert.deepEqual(prepareCustomerEnvelope(notification,links,origin),prepareCollectionEnvelope(notification,links,origin));
 }
});
test('legacy request renderer adds the same six-language invitation while receipts keep their existing content',()=>{
 for(const language of languages){
  const request=renderBookingEmail(record(language),'request',origin,'TEST-access-token');
  const receipt=renderBookingEmail(record(language),'receipt',origin,'TEST-access-token');
  const url=new URL(publicHref('/register',language),origin).href;
  assert.ok(request.text.includes(url));assert.ok(request.html.includes(url));assert.ok(request.text.includes(copy[language]));
  assert.equal(receipt.text.includes(url),false);assert.equal(receipt.html.includes(url),false);
 }
});
