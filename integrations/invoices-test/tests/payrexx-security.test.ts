import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { booking, customer, owner, fixture, webhook } from './invoice-fixtures.js';
import { buildGatewayPayload, PayrexxHttpGatewayClient, verifyPayrexxSignature } from '../server/payrexx.js';
import type { Invoice } from '../shared/invoice.js';

function sign(payload: unknown, key: string) {
  const raw=Buffer.from(JSON.stringify(payload));
  return {raw,signature:createHmac('sha256',key).update(raw).digest('hex')};
}
async function ready() {
  const context=fixture(); const invoice=await context.service.issueForConfirmedBooking(owner,booking());
  await context.service.checkout(customer,invoice.id);
  return {...context,invoice:await context.service.get(customer,invoice.id)};
}
test('Payrexx signature authenticates raw bytes with UTF-8 key and lowercase hex', () => {
  const key='TEST-utf8-key-ñ-é-2026'; const raw=Buffer.from('{ "transaction": {"id":1} }');
  const signature=createHmac('sha256',Buffer.from(key,'utf8')).update(raw).digest('hex');
  assert.equal(verifyPayrexxSignature(raw,signature,key),true);
  assert.equal(verifyPayrexxSignature(Buffer.from(JSON.stringify(JSON.parse(raw.toString()))),signature,key),false);
  assert.equal(verifyPayrexxSignature(raw,signature.toUpperCase(),key),false);
  assert.equal(verifyPayrexxSignature(raw,Buffer.from(signature,'hex').toString('base64'),key),false);
  assert.equal(verifyPayrexxSignature(raw,undefined,key),false);
});
test('a signed confirmed TEST webhook marks paid once, including concurrent duplicate deliveries', async () => {
  const {service,repository,invoice,signingKey}=await ready();
  const {raw,signature}=sign(webhook(invoice),signingKey);
  const outcomes=await Promise.all(Array.from({length:20},()=>service.processPayrexxWebhook(raw,signature)));
  assert.equal(outcomes.filter(o=>!o.duplicate).length,1);
  const paid=await service.get(customer,invoice.id);
  assert.equal(paid.status,'paid'); assert.equal(paid.payment?.method,'twint');
  assert.equal(paid.payment?.source,'payrexx_signed');
  assert.equal((await repository.list('paymentEvents')).length,1);
  assert.equal((await repository.list('outbox')).length,2);
  assert.equal((await service.auditTrail(owner,invoice.id)).filter(a=>a.action==='online_payment_verified').length,1);
});
test('missing/invalid signature never changes invoice state', async () => {
  const {service,invoice,signingKey}=await ready();
  const {raw,signature}=sign(webhook(invoice),signingKey);
  await assert.rejects(service.processPayrexxWebhook(raw,undefined),{code:'INVALID_WEBHOOK_SIGNATURE'});
  await assert.rejects(service.processPayrexxWebhook(Buffer.concat([raw,Buffer.from(' ')]),signature),{code:'INVALID_WEBHOOK_SIGNATURE'});
  assert.equal((await service.get(customer,invoice.id)).status,'open');
});
test('signed amount, currency, reference, instance and LIVE mismatches never count as paid', async () => {
  for(const change of ['amount','currency','reference','gateway','mode','invoiceTest','instance']) {
    const {service,invoice,signingKey}=await ready(); const payload=webhook(invoice);
    switch(change){
      case 'amount':payload.transaction.amount=1;break;
      case 'currency':payload.transaction.invoice.currency='EUR';break;
      case 'reference':payload.transaction.invoice.referenceId='R-2026-9999';break;
      case 'gateway':payload.transaction.invoice.paymentRequestId=99999;break;
      case 'mode':payload.transaction.mode='LIVE';break;
      case 'invoiceTest':payload.transaction.invoice.test=0;break;
      case 'instance':payload.transaction.instance.name='other-instance';break;
    }
    const signed=sign(payload,signingKey); const result=await service.processPayrexxWebhook(signed.raw,signed.signature);
    assert.equal(result.accepted,false,change); assert.equal((await service.get(customer,invoice.id)).status,'open',change);
    assert.equal((await service.alerts(owner)).length,1,change);
    // Repeated authentic mismatches don't create repeated alerts.
    assert.equal((await service.processPayrexxWebhook(signed.raw,signed.signature)).duplicate,true);
    assert.equal((await service.alerts(owner)).length,1);
  }
});
test('a second distinct payment transaction is an alert, not an idempotent success', async () => {
  const {service,invoice,signingKey}=await ready();
  let signed=sign(webhook(invoice),signingKey); await service.processPayrexxWebhook(signed.raw,signed.signature);
  signed=sign(webhook(invoice,{id:123457}),signingKey);
  const result=await service.processPayrexxWebhook(signed.raw,signed.signature);
  assert.equal(result.code,'POSSIBLE_DOUBLE_PAYMENT');
  assert.equal((await service.get(customer,invoice.id)).payment?.id,'123456');
});
test('confirmed partial amount freezes payment paths and amendments until owner reconciliation', async () => {
  const {service,invoice,signingKey,created}=await ready();
  const payload=webhook(invoice,{amount:20000});
  payload.transaction.invoice.originalAmount=20000;
  const signed=sign(payload,signingKey);
  assert.equal((await service.processPayrexxWebhook(signed.raw,signed.signature)).code,'PAYREXX_AMOUNT_MISMATCH');
  const held=await service.get(customer,invoice.id);
  assert.equal(held.status,'open'); assert.equal(held.payment,undefined);
  assert.equal(held.paymentReviewCode,'PAYREXX_AMOUNT_MISMATCH');
  await assert.rejects(service.checkout(customer,invoice.id),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
  await assert.rejects(service.checkout(customer,invoice.id,{renew:true}),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
  assert.equal(created.length,1);
  await assert.rejects(service.recordManualPayment(owner,invoice.id,{idempotencyKey:'TEST-held-manual',date:'2026-11-29',amountCents:45000,method:'bank_transfer',note:'TEST unresolved discrepancy'}),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
  await assert.rejects(service.issueForConfirmedBooking(owner,booking({revision:2,serviceDate:'2026-12-06'})),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
  await assert.rejects(service.reminderPreview(owner,invoice.id,'https://kraken-test.example.invalid/invoices/TEST'),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
  await assert.rejects(service.queueReminder(owner,invoice.id,'TEST-held-reminder'),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
  assert.equal((await service.repository.list('outbox')).length,1); // Only the original invoice, no payment reminder.
  const later=sign(webhook(invoice,{id:123457}),signingKey);
  assert.equal((await service.processPayrexxWebhook(later.raw,later.signature)).code,'PAYMENT_RECONCILIATION_REQUIRED');
  assert.equal((await service.get(customer,invoice.id)).payment,undefined);
  assert.equal((await service.list(owner)).length,1);
});
test('pending, redirected, reserved, failed and expired flows never mark an invoice paid', async () => {
  const {service,invoice,signingKey}=await ready();
  for(const status of ['waiting','authorized','reserved','declined','expired','refund_pending']) {
    const signed=sign(webhook(invoice,{status}),signingKey);
    await service.processPayrexxWebhook(signed.raw,signed.signature);
    assert.equal((await service.get(customer,invoice.id)).status,'open');
  }
  // A browser can only GET state, and cannot invoke a markPaid operation.
  assert.equal('markPaid' in service,false);
});
test('signed partial/full refunds preserve original payment and use cumulative totals idempotently', async () => {
  const {service,invoice,signingKey}=await ready();
  let signed=sign(webhook(invoice),signingKey); await service.processPayrexxWebhook(signed.raw,signed.signature);
  const partial=webhook(invoice,{id:200001,status:'partially-refunded',amount:10000,originalTransactionId:123456});
  partial.transaction.invoice.refundedAmount=10000;
  signed=sign(partial,signingKey);
  await service.processPayrexxWebhook(signed.raw,signed.signature); await service.processPayrexxWebhook(signed.raw,signed.signature);
  let current=await service.get(customer,invoice.id);
  assert.equal(current.status,'partially_refunded'); assert.equal(current.refundedCents,10000);
  const full=webhook(invoice,{id:200002,status:'refunded',amount:-35000,originalTransactionId:123456});
  full.transaction.invoice.refundedAmount=45000;
  signed=sign(full,signingKey); await service.processPayrexxWebhook(signed.raw,signed.signature);
  // An older, distinct refund notice cannot reduce the accumulated refund.
  const old=webhook(invoice,{id:200000,status:'partially-refunded',amount:5000,originalTransactionId:123456});
  old.transaction.invoice.refundedAmount=5000;
  signed=sign(old,signingKey); await service.processPayrexxWebhook(signed.raw,signed.signature);
  current=await service.get(customer,invoice.id);
  assert.equal(current.status,'refunded'); assert.equal(current.refundedCents,45000);
  assert.equal(current.payment?.id,'123456');
  signed=sign(webhook(invoice),signingKey); await service.processPayrexxWebhook(signed.raw,signed.signature);
  assert.equal((await service.get(customer,invoice.id)).status,'refunded');
});
test('refund with the wrong original transaction or excessive total stays unchanged', async () => {
  const {service,invoice,signingKey}=await ready();
  let signed=sign(webhook(invoice),signingKey); await service.processPayrexxWebhook(signed.raw,signed.signature);
  const refund=webhook(invoice,{id:200001,status:'refunded',amount:45000,originalTransactionId:999999});
  refund.transaction.invoice.refundedAmount=45000;
  signed=sign(refund,signingKey);
  assert.equal((await service.processPayrexxWebhook(signed.raw,signed.signature)).code,'REFUND_ORIGIN_MISMATCH');
  assert.equal((await service.get(customer,invoice.id)).status,'paid');
});
test('concurrent checkout requests create a single Gateway, then reuse it', async () => {
  const {service,created}=fixture(); const invoice=await service.issueForConfirmedBooking(owner,booking());
  await Promise.allSettled(Array.from({length:10},()=>service.checkout(customer,invoice.id)));
  assert.equal(created.length,1);
  const one=await service.checkout(customer,invoice.id); const two=await service.checkout(customer,invoice.id);
  assert.deepEqual(one,two); assert.equal(created.length,1);
});
test('ambiguous create timeout stays blocked; unsafe renewal and partial manual payment cannot create a second charge', async () => {
  let requests=0;
  const {service}=fixture({checkout:{create:async()=>{requests++;throw new Error('network timeout after provider accepted');}}});
  const invoice=await service.issueForConfirmedBooking(owner,booking());
  await assert.rejects(service.checkout(customer,invoice.id),{code:'CHECKOUT_RESULT_UNCERTAIN'});
  await assert.rejects(service.checkout(customer,invoice.id,{renew:true}),{code:'CHECKOUT_RESULT_UNCERTAIN'});
  assert.equal(requests,1);
  const active=await ready();
  await assert.rejects(active.service.checkout(customer,active.invoice.id,{renew:true}),{code:'PAYMENT_RECONCILIATION_REQUIRED'});
  assert.equal(active.created.length,1);
  await assert.rejects(active.service.recordManualPayment(owner,active.invoice.id,{idempotencyKey:'TEST-while-active',date:'2026-11-29',amountCents:45000,method:'bank_transfer',note:'TEST matching transfer'}),{code:'MANUAL_PAYMENT_CHECKOUT_REVIEW'});
});
test('webhook racing Gateway persistence returns retryable error and can then succeed', async () => {
  let onCreate:()=>Promise<void>=async()=>{};
  const context=fixture({checkout:{create:async()=>{await onCreate();return {id:123,link:'https://kraken-test.payrexx.com/?payment=TEST-123'};}}});
  const invoice=await context.service.issueForConfirmedBooking(owner,booking());
  const signed=sign(webhook({...invoice,gatewayId:123}),context.signingKey);
  onCreate=async()=>{await assert.rejects(context.service.processPayrexxWebhook(signed.raw,signed.signature),{code:'PAYREXX_BINDING_PENDING',httpStatus:503});};
  await context.service.checkout(customer,invoice.id);
  assert.equal((await context.service.processPayrexxWebhook(signed.raw,signed.signature)).code,'paid');
});
test('Gateway body uses server invoice values and explicit manual-method opt-in', async () => {
  const {service,config}=fixture(); const invoice=await service.issueForConfirmedBooking(owner,booking());
  const payload=buildGatewayPayload(invoice,config);
  assert.equal(payload.amount,45000); assert.equal(payload.referenceId,invoice.number); assert.equal(payload.currency,'CHF');
  assert.deepEqual(payload.pm,['twint','visa','mastercard']);
  assert.equal('test' in payload,false); assert.equal('isPriceExclusiveVat' in payload,false);
  assert.throws(()=>buildGatewayPayload(invoice,{...config,paymentMethods:['invoice']}),{code:'INVALID_PAYMENT_METHOD_ALLOWLIST'});
  assert.deepEqual(buildGatewayPayload(invoice,{...config,paymentMethods:['invoice'],allowPayrexxManualMethods:true}).pm,['invoice']);
  assert.throws(()=>buildGatewayPayload({...invoice,test:false},config),{code:'LIVE_CHECKOUT_DISABLED'});
});
test('HTTP adapter uses the documented X-API-KEY and does not retry a POST', async () => {
  let calls=0; let observed:RequestInit|undefined;
  const transport:typeof fetch=async(_url,init)=>{calls++;observed=init;return new Response(JSON.stringify({status:'success',data:[{id:1,link:'https://kraken-test.payrexx.com/?payment=TEST'}]}),{status:200,headers:{'content-type':'application/json'}});};
  const {service,config,signingKey}=fixture(); const invoice=await service.issueForConfirmedBooking(owner,booking());
  const client=new PayrexxHttpGatewayClient({instance:'kraken-test',apiSecret:signingKey,testConfigurationConfirmed:true},transport);
  assert.equal((await client.create(buildGatewayPayload(invoice,config))).id,1);
  assert.equal((observed?.headers as Record<string,string>)['X-API-KEY'],signingKey);
  assert.equal(calls,1); assert.equal(await client.retireIfDefinitelyUnpaid(1),false);
  const failing=new PayrexxHttpGatewayClient({instance:'kraken-test',apiSecret:signingKey,testConfigurationConfirmed:true},async()=>{calls++;throw new Error('timeout');});
  await assert.rejects(failing.create(buildGatewayPayload(invoice,config)));
  assert.equal(calls,2);
});
