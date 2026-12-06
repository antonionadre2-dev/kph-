import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboardService } from '../server/dashboard-service.ts';
import { getPublicPayrexxPaymentPolicy } from '../server/payrexx-commercial-policy.ts';
import { onlineCheckoutOffered } from '../src/config/payment-methods.ts';

/** This never calls storage or the provider: readiness is injected by the runtime. */
function service(paymentReady: boolean) {
  return createDashboardService({
    store: {} as any, bookingStore: {} as any, bookingService: {},
    origin: 'https://example.test', mode: 'test', paymentReady,
    emailReady: false, emailReplies: false, allowedCheckoutOrigins: [],
    validateAppointment: async () => undefined,
  });
}

test('dashboard runtime publishes exactly six public brands only while payment is technically ready', () => {
  const ready = service(true).capabilities;
  assert.equal(ready.paymentReady, true);
  assert.equal(ready.payments, true);
  assert.equal(onlineCheckoutOffered(ready), true);
  assert.deepEqual(ready.paymentBrands, getPublicPayrexxPaymentPolicy().brands);
  assert.equal(ready.paymentBrands.length, 6);
  assert.equal(ready.emailReady, false, 'Email readiness does not invent or hide provider readiness');
  assert.doesNotMatch(JSON.stringify(ready.paymentBrands), /klarna|american-express|samsung-pay|invoice|pay-by-bank|providers|psp|secret/);

  const unavailable = service(false).capabilities;
  assert.equal(unavailable.paymentReady, false);
  assert.equal(unavailable.payments, false);
  assert.equal(unavailable.onlineCheckoutOffered, false);
  assert.deepEqual(unavailable.paymentBrands, []);
  assert.equal(onlineCheckoutOffered(unavailable), false);
});

test('a dashboard projection cannot mutate the server policy or another visitor’s payment catalogue', () => {
  const first = service(true).capabilities;
  const attemptedWidening = first.paymentBrands as Array<{ id: string; label: string }>;
  attemptedWidening[0].id = 'invoice';
  attemptedWidening.push({ id: 'pay-by-bank', label: 'Unreviewed' });
  const second = service(true).capabilities;
  assert.deepEqual(second.paymentBrands, getPublicPayrexxPaymentPolicy().brands);
  assert.equal(second.paymentBrands.length, 6);
  assert.equal(second.paymentBrands[0].id, 'twint');
});
