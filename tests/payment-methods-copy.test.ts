import test from 'node:test';
import assert from 'node:assert/strict';
import {onlineCheckoutOffered,paymentMethodsSentence,paymentMethodsVerifiedAt,verifiedPayrexxMethods} from '../src/config/payment-methods.ts';

test('new customer checkout stays closed for the verified empty LIVE catalog while isolated TEST remains available',()=>{
 assert.equal(paymentMethodsVerifiedAt,'2026-12-02');
 assert.deepEqual(verifiedPayrexxMethods,[]);
 assert.equal(onlineCheckoutOffered('live'),false);
 assert.equal(onlineCheckoutOffered('test'),true);
 for(const mode of [undefined,'unconfigured','unknown','LIVE'])assert.equal(onlineCheckoutOffered(mode),false);
});

test('payment wording uses only the verified catalog and preserves bank/QR alternatives in six languages',()=>{
 for(const language of ['de','en','es','pt','it','fr']){
  const sentence=paymentMethodsSentence(language);assert.ok(sentence.length>40);assert.match(sentence,/QR/);
  for(const method of verifiedPayrexxMethods)if(paymentMethodsVerifiedAt)assert.ok(sentence.includes(method));
  if(!verifiedPayrexxMethods.length)assert.doesNotMatch(sentence,/TWINT|Visa|Mastercard|Apple Pay|Google Pay/);
 }
 assert.equal(paymentMethodsSentence('unknown'),paymentMethodsSentence('de'));
 assert.equal(paymentMethodsSentence('de-CH'),paymentMethodsSentence('de'));
});
