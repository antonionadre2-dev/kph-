import test from 'node:test';
import assert from 'node:assert/strict';
import {onlineCheckoutOffered,paymentMethodsSentence} from '../src/config/payment-methods.ts';
test('checkout requires an explicit runtime offer and technical readiness, with no browser provider catalog',()=>{
 assert.equal(onlineCheckoutOffered({onlineCheckoutOffered:true,paymentReady:true}),true);
 for(const policy of [undefined,{}, {onlineCheckoutOffered:false,paymentReady:true},{onlineCheckoutOffered:true,paymentReady:false},{paymentReady:true},{onlineCheckoutOffered:true}])assert.equal(onlineCheckoutOffered(policy),false);
});
test('payment wording preserves bank/QR alternatives and only claims online access from a current capability',()=>{
 for(const language of ['de','en','es','pt','it','fr']){
  const sentence=paymentMethodsSentence(language);assert.ok(sentence.length>40);assert.match(sentence,/QR/);
  assert.doesNotMatch(sentence,/TWINT|Visa|Mastercard|Apple Pay|Google Pay|Klarna|American Express/);
  assert.notEqual(paymentMethodsSentence(language,{onlineCheckoutOffered:true,paymentReady:true}),sentence);
  assert.equal(paymentMethodsSentence(language,{onlineCheckoutOffered:true,paymentReady:false}),sentence);
 }
 assert.equal(paymentMethodsSentence('unknown'),paymentMethodsSentence('de'));
 assert.equal(paymentMethodsSentence('de-CH'),paymentMethodsSentence('de'));
});
