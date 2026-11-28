import test from 'node:test';import assert from 'node:assert/strict';
import {createPayrexxAdapter} from '../server/booking-payrexx.ts';
const record={bookingId:'synthetic-booking',reference:'SYNTHETIC',language:'es',checkout:{reference:'synthetic-booking-r1'},payment:{model:'full_prepayment',amountDueNowCents:56000}};
test('provider-created checkout requires exact existing HTTPS origins without userinfo or a nonstandard port',async()=>{
 for(const link of ['https://synthetic.payrexx.com/en/pay','https://synthetic.payrexx.ch/en/pay','https://user:password@synthetic.payrexx.com/pay','https://synthetic.payrexx.com:8443/pay','https://synthetic.payrexx.com.evil.example/pay','http://synthetic.payrexx.com/pay','not a URL']){
  const adapter=createPayrexxAdapter({instance:'synthetic',secret:'synthetic-not-real',mode:'test',origin:'https://kraken.example'},async()=>Response.json({status:'success',data:[{id:42,link}]}));
  if(['https://synthetic.payrexx.com/en/pay','https://synthetic.payrexx.ch/en/pay'].includes(link))assert.equal((await adapter.create(record,'synthetic-access',30)).link,link);else await assert.rejects(adapter.create(record,'synthetic-access',30),{code:'INVALID_CHECKOUT_URL'});
 }
});
test('an accepted provider response without a positive gateway ID remains unknown, never a payable success',async()=>{for(const id of [0,-1,1.5,null]){const adapter=createPayrexxAdapter({instance:'synthetic',secret:'synthetic-not-real',mode:'test',origin:'https://kraken.example'},async()=>Response.json({status:'success',data:[{id,link:'https://synthetic.payrexx.com/pay'}]}));await assert.rejects(adapter.create(record,'synthetic-access',30),{code:'PAYMENT_OUTCOME_UNKNOWN'});}});
