import test from 'node:test';
import assert from 'node:assert/strict';
import { createPayrexxAdapter } from '../server/booking-payrexx.ts';
import { PAYREXX_COMMERCIAL_POLICY, getPayrexxGatewayFilters, getPublicPayrexxPaymentPolicy } from '../server/payrexx-commercial-policy.ts';

const gatewayMethods = ['twint', 'visa', 'mastercard', 'post-finance-pay', 'apple-pay', 'google-pay', 'samsung-pay', 'american-express', 'klarna'];
const brands = ['twint', 'visa', 'mastercard', 'post-finance-pay', 'apple-pay', 'google-pay'];

test('owner-confirmed provider availability stays separate from the nine allowed Gateway methods', () => {
  assert.equal(PAYREXX_COMMERCIAL_POLICY.source, 'owner-confirmed');
  assert.equal(PAYREXX_COMMERCIAL_POLICY.liveInstance, 'krakenpfm');
  assert.deepEqual(PAYREXX_COMMERCIAL_POLICY.providers.map(provider => provider.id), [44, 36]);
  assert.deepEqual(PAYREXX_COMMERCIAL_POLICY.providers[0].availableMethods, [...gatewayMethods.slice(0, 7), 'invoice', 'pay-by-bank']);
  assert.deepEqual(PAYREXX_COMMERCIAL_POLICY.providers[1].availableMethods, ['american-express', 'klarna']);
  assert.deepEqual(getPayrexxGatewayFilters(), { psp: [44, 36], pm: gatewayMethods });
  assert.equal(new Set(getPayrexxGatewayFilters().pm).size, 9);
});

test('filter copies and nested public/private policy cannot widen later Gateway or public output', () => {
  const filters = getPayrexxGatewayFilters();
  filters.psp.push(15);
  filters.pm.push('invoice', 'pay-by-bank', 'prepayment');
  assert.deepEqual(getPayrexxGatewayFilters(), { psp: [44, 36], pm: gatewayMethods });
  assert.throws(() => (PAYREXX_COMMERCIAL_POLICY.providers[0].availableMethods as unknown as string[]).push('paypal'), TypeError);
  const projection = getPublicPayrexxPaymentPolicy();
  assert.deepEqual(Object.keys(projection).sort(), ['brands', 'onlineCheckoutOffered']);
  assert.equal(projection.onlineCheckoutOffered, true);
  assert.deepEqual(projection.brands.map(brand => brand.id), brands);
  assert.deepEqual(projection.brands.map(brand => brand.label), ['TWINT', 'Visa', 'Mastercard', 'PostFinance Pay', 'Apple Pay', 'Google Pay']);
  assert.throws(() => (projection.brands as unknown as object[]).push({ id: 'klarna', label: 'Klarna' }), TypeError);
  assert.doesNotMatch(JSON.stringify(projection), /american-express|klarna|samsung-pay|invoice|pay-by-bank|psp|providers|krakenpfm/);
});

for (const mode of ['live', 'test'] as const) {
  test(`new ${mode} Gateway uses only server policy despite attempted caller overrides`, async () => {
    const requests: { url: string; options: RequestInit; body: any }[] = [];
    const adapter = createPayrexxAdapter({ instance: 'isolated-fixture', secret: 'synthetic-not-a-key', mode, origin: 'https://example.test' }, async (url, options) => {
      requests.push({ url: String(url), options: options!, body: JSON.parse(String(options!.body)) });
      return Response.json({ status: 'success', data: [{ id: 42, link: 'https://isolated-fixture.payrexx.com/?payment=synthetic' }] });
    });
    const booking = { bookingId: 'synthetic-booking', reference: 'KTEST42', language: 'de',
      checkout: { reference: 'synthetic-booking-r1', psp: [15], pm: ['invoice'] },
      payment: { amountDueNowCents: 56000, psp: [15], pm: ['pay-by-bank'] },
      psp: [], pm: ['prepayment'], mode: mode === 'live' ? 'test' : 'live' };
    assert.deepEqual(await adapter.create(booking, 'synthetic-access', 30, 'fr'), { id: 42, link: 'https://isolated-fixture.payrexx.com/?payment=synthetic' });
    assert.equal(requests.length, 1);
    const { url, options, body } = requests[0];
    assert.equal(options.method, 'POST');
    assert.equal(new URL(url).pathname, '/v1.19/Gateway/');
    assert.equal(new URL(url).searchParams.get('instance'), 'isolated-fixture');
    assert.deepEqual(body.psp, [44, 36]);
    assert.deepEqual(body.pm, gatewayMethods);
    assert.equal(body.amount, 56000);
    assert.equal(body.currency, 'CHF');
    assert.equal(body.referenceId, booking.checkout.reference);
    assert.equal(body.language, 'fr');
    assert.equal(body.validity, 30);
    assert.equal(body.successRedirectUrl, 'https://example.test/quote?booking=synthetic-booking&lang=fr#access=synthetic-access');
    assert.equal(body.failedRedirectUrl, body.successRedirectUrl);
    assert.equal(body.cancelRedirectUrl, body.successRedirectUrl);
    assert.equal(Object.hasOwn(body, 'mode'), false, 'Do not invent a Gateway mode override');
    assert.equal(Object.hasOwn(body, 'test'), false);
  });
}

test('already-created Gateway reconciliation keeps its original mode and does not apply new method filters', async () => {
  const requests: { method: string; pathname: string; body: unknown }[] = [];
  let transactionMode = 'LIVE';
  const adapter = createPayrexxAdapter({ instance: 'isolated-fixture', secret: 'synthetic-not-a-key', mode: 'live', origin: 'https://example.test' }, async (url, options) => {
    requests.push({ method: options!.method!, pathname: new URL(String(url)).pathname, body: options!.body });
    return Response.json({ status: 'success', data: [{ id: 42, invoices: [{ currency: 'CHF', referenceId: 'old-booking-r1', transactions: [{
      id: 9, amount: 1500, status: 'confirmed', mode: transactionMode, pspId: 15,
      payment: { brand: 'invoice' }, instance: { name: 'isolated-fixture' },
    }] }] }] });
  });
  const booking = { checkout: { gatewayId: 42, reference: 'old-booking-r1' }, payment: { amountDueNowCents: 1500 } };
  assert.deepEqual(await adapter.verify(booking), { status: 'paid', transactionId: '9' });
  transactionMode = 'TEST';
  await assert.rejects(adapter.verify(booking), { code: 'PAYMENT_MISMATCH' });
  assert.deepEqual(requests, Array.from({ length: 2 }, () => ({ method: 'GET', pathname: '/v1.19/Gateway/42/', body: undefined })));
});

test('refund of an existing verified transaction keeps the original transaction endpoint and amount', async () => {
  const requests: { method: string; pathname: string; body: unknown }[] = [];
  const adapter = createPayrexxAdapter({ instance: 'isolated-fixture', secret: 'synthetic-not-a-key', mode: 'live', origin: 'https://example.test' }, async (url, options) => {
    const pathname = new URL(String(url)).pathname;
    requests.push({ method: options!.method!, pathname, body: options!.body ? JSON.parse(String(options!.body)) : undefined });
    return Response.json({ status: 'success', data: pathname.endsWith('/refund') ? [{ id: 9 }] : [{
      id: 9, referenceId: 'old-booking-r1', mode: 'LIVE', instance: { name: 'isolated-fixture' }, status: 'confirmed',
      invoice: { currency: 'CHF', originalAmount: 1500, refundedAmount: 0 }, partiallyRefundable: true,
    }] });
  });
  await adapter.refund({ checkout: { gatewayId: 42, reference: 'old-booking-r1' }, payment: { transactionId: '9', amountDueNowCents: 1500, refundedCents: 0 } }, 500);
  assert.deepEqual(requests, [
    { method: 'GET', pathname: '/v1.19/Transaction/9/', body: undefined },
    { method: 'POST', pathname: '/v1.19/Transaction/9/refund', body: { amount: 500 } },
  ]);
});
