import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createInvoiceRouter } from '../server/app.js';
import { booking, fixture, owner } from './invoice-fixtures.js';

test('signed frozen discount lines preserve a positive server total without accepting invalid or overflowing money', async () => {
  const context = fixture();
  const original = booking();
  const snapshot = booking({ totalCents: 40000, lines: [original.lines[0], {
    ...original.lines[0], quantity: 1, unitCents: -5000, totalCents: -5000,
  }] });
  const issued = await context.service.issueForConfirmedBooking(owner, snapshot);
  assert.equal(issued.totalCents, 40000);
  assert.equal(issued.lines[1].unitCents, -5000);
  assert.equal(issued.lines[1].totalCents, -5000);
  snapshot.lines[1].totalCents = -1;
  assert.equal((await context.service.get(owner, issued.id)).lines[1].totalCents, -5000);
  const invalid = [
    booking({ id: 'TEST-negative', totalCents: -5000, lines: [{ ...original.lines[0], unitCents: -5000, totalCents: -5000 }] }),
    booking({ id: 'TEST-sign-mismatch', totalCents: 40000, lines: [original.lines[0], { ...original.lines[0], unitCents: 5000, totalCents: -5000 }] }),
    booking({ id: 'TEST-overflow', totalCents: 45000, lines: [{ ...original.lines[0], quantity: Number.MAX_SAFE_INTEGER, unitCents: Number.MAX_SAFE_INTEGER, totalCents: 45000 }] }),
    booking({ id: 'TEST-large-cancellation', totalCents: 45000, lines: [
      { ...original.lines[0], unitCents: Number.MAX_SAFE_INTEGER, totalCents: Number.MAX_SAFE_INTEGER },
      { ...original.lines[0], unitCents: -Number.MAX_SAFE_INTEGER, totalCents: -Number.MAX_SAFE_INTEGER }, original.lines[0],
    ] }),
  ];
  for (const candidate of invalid) await assert.rejects(() => context.service.issueForConfirmedBooking(owner, candidate));
  assert.equal((await context.service.list(owner)).length, 1);
});

test('invoice router leaves unrelated host APIs, JSON bodies and authentication untouched', async () => {
  const context = fixture();
  let actorChecks = 0;
  const app = express();
  app.use('/api', createInvoiceRouter({ service: context.service,
    verifyActor: async () => { actorChecks++; return owner; }, authorizeMutation: async () => {},
    loadConfirmedBooking: async () => booking(),
    renderInvoicePdf: async () => Buffer.from('%PDF-TEST'), renderReceiptPdf: async () => Buffer.from('%PDF-TEST'),
    invoiceAccessUrl: async () => 'https://test.example.invalid/',
  }));
  app.use(express.json());
  app.post('/api/booking/request', (request, response) => response.json({ untouched: true, body: request.body }));
  app.get('/api/admin/profile', (_request, response) => response.json({ host: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const request = await fetch(`${origin}/api/booking/request`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentinel: 'preserved' }) });
    assert.equal(request.status, 200);
    assert.deepEqual(await request.json(), { untouched: true, body: { sentinel: 'preserved' } });
    assert.equal((await fetch(`${origin}/api/admin/profile`)).status, 200);
    assert.equal(actorChecks, 0);
    const invoices = await fetch(`${origin}/api/invoices`);
    assert.equal(invoices.status, 200);
    assert.equal(actorChecks, 1);
    assert.equal((await fetch(`${origin}/api/invoices/missing/unknown-action`)).status, 404);
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});
