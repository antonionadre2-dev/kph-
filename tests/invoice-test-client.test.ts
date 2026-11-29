import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvoiceTestClient } from '../src/invoicing/test-client';

const person = { uid: 'TEST-a', getIdToken: async () => 'synthetic-test-identity' };
const translated = Object.fromEntries(['de', 'en', 'es', 'pt', 'it', 'fr'].map(locale => [locale, 'TEST service']));
const address = { name: 'TEST', street: 'Testweg', houseNumber: '1', postalCode: '8203', city: 'Schaffhausen', country: 'CH' };
const row = { id: 'TEST-invoice', number: 'R-2026-0001', bookingId: 'TEST-booking', customerId: person.uid, locale: 'es', currency: 'CHF', test: true,
  customer: address, serviceAddress: address, serviceName: translated, issuedAt: '2026-11-29T10:00:00Z', dueAt: '2026-12-01T10:00:00Z', serviceDate: '2026-12-04T10:00:00Z',
  lines: [{ quantity: 1, unitCents: 10000, totalCents: 10000, description: translated }], totalCents: 10000, refundedCents: 0, status: 'open' };
test('invoice transport is scoped to the TEST namespace and never sends a browser role', async () => {
  const calls: any[] = [];
  const client = createInvoiceTestClient({ uid: person.uid, identity: () => person, origin: 'https://krakenpfm.ch', fetcher: async (url, options) => {
    calls.push({ url: String(url), options }); return Response.json({ invoices: [row] });
  } });
  assert.equal((await client.list())[0].id, row.id);
  assert.equal(calls[0].url, 'https://krakenpfm.ch/api/kraken-invoices-test/invoices');
  assert.equal(calls[0].options.redirect, 'error'); assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[0].options.headers['X-Role'], undefined);
});
test('invoice transport rejects insecure origins, invalid IDs and LIVE document data', async () => {
  assert.throws(() => createInvoiceTestClient({ uid: person.uid, identity: () => person, origin: 'http://example.com' }));
  let calls = 0;
  const client = createInvoiceTestClient({ uid: person.uid, identity: () => person, origin: 'http://127.0.0.1:4319', fetcher: async () => { calls++; return Response.json({ ...row, test: false }); } });
  await assert.rejects(client.get('../other'), /INVALID_INVOICE_ID/); assert.equal(calls, 0);
  await assert.rejects(client.get(row.id), /INVALID_TEST_INVOICE/);
});
test('mutations require the host protection and preserve the manual-payment idempotency key', async () => {
  let protectedCalls = 0; let request: any;
  const fetcher: typeof fetch = async (_url, options) => { request = options; return Response.json(row); };
  const unsafe = createInvoiceTestClient({ uid: person.uid, identity: () => person, origin: 'https://krakenpfm.ch', fetcher });
  await assert.rejects(unsafe.checkout(row.id), /MUTATION_POLICY_REQUIRED/);
  const client = createInvoiceTestClient({ uid: person.uid, identity: () => person, origin: 'https://krakenpfm.ch', fetcher, prepareMutation: async () => { protectedCalls++; } });
  await client.manualPayment(row.id, { amountCents: 10000, date: '2026-11-29', method: 'bank_transfer', note: 'TEST', idempotencyKey: 'TEST-operation-1' });
  assert.equal(protectedCalls, 1); assert.equal(request.headers['Idempotency-Key'], 'TEST-operation-1');
  assert.equal(JSON.parse(request.body).idempotencyKey, undefined);
});
test('late JSON and PDF responses cannot cross a session change', async () => {
  let current: typeof person | null = person;
  let complete!: (value: Response) => void;
  const client = createInvoiceTestClient({ uid: person.uid, identity: () => current, origin: 'https://krakenpfm.ch', fetcher: () => new Promise<Response>(resolve => { complete = resolve; }) });
  const pending = client.list(); await new Promise(resolve => setImmediate(resolve)); current = null;
  complete(Response.json({ invoices: [row] })); await assert.rejects(pending, /SESSION_CHANGED/);
  current = person;
  const document = client.download(row.id, 'invoice'); await new Promise(resolve => setImmediate(resolve)); current = null;
  complete(new Response('%PDF-TEST', { headers: { 'Content-Type': 'application/pdf' } }));
  await assert.rejects(document, /SESSION_CHANGED/);
});
test('an HTML response cannot be downloaded as an invoice PDF', async () => {
  const client = createInvoiceTestClient({ uid: person.uid, identity: () => person, origin: 'https://krakenpfm.ch', fetcher: async () => new Response('<html>error</html>', { headers: { 'Content-Type': 'text/html' } }) });
  await assert.rejects(client.download(row.id, 'invoice'), /INVALID_DOCUMENT/);
});

test('malformed financial JSON is rejected before the view can render it', async () => {
  for (const malformed of [{ ...row, status: 'invented' }, { ...row, dueAt: 'invalid' }, { ...row, lines: [] }, { ...row, totalCents: 1 }, { ...row, customer: null }]) {
    const client = createInvoiceTestClient({ uid: person.uid, identity: () => person, origin: 'https://krakenpfm.ch', fetcher: async () => Response.json(malformed) });
    await assert.rejects(client.get(row.id), /INVALID_TEST_INVOICE/);
  }
});
test('a stalled transport is bounded and a late token cannot start a mutation after timeout', async () => {
  const stalled = createInvoiceTestClient({ uid: person.uid, identity: () => person, origin: 'https://krakenpfm.ch', deadlineMs: 20, fetcher: async () => new Promise<Response>(() => {}) });
  await assert.rejects(stalled.list(), /REQUEST_TIMEOUT/);
  let resolveToken!: (value: string) => void, calls = 0;
  const delayed = createInvoiceTestClient({ uid: person.uid, identity: () => ({ uid: person.uid, getIdToken: () => new Promise(resolve => { resolveToken = resolve; }) }), origin: 'https://krakenpfm.ch', deadlineMs: 20,
    prepareMutation: async () => {}, fetcher: async () => { calls++; return Response.json(row); } });
  await assert.rejects(delayed.checkout(row.id), /REQUEST_TIMEOUT/); resolveToken('synthetic');
  await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 0);
});
