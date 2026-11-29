import test from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { createInvoiceReviewApplication, REVIEW_ORIGIN, REVIEW_SESSIONS } from '../reference/invoices-test-review/server';

test('local review joins real booking confirmation, invoice ledger, authorization and immutable PDF without providers', async () => {
  const { app } = await createInvoiceReviewApplication();
  const server: Server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}/api/kraken-invoices-test`;
    const auth = (who: keyof typeof REVIEW_SESSIONS) => ({ Authorization: 'Bearer ' + REVIEW_SESSIONS[who].token });
    const list = async (who: keyof typeof REVIEW_SESSIONS) => (await (await fetch(base + '/invoices', { headers: auth(who) })).json()).invoices;
    const mine = await list('customer'), others = await list('other'), all = await list('owner');
    assert.equal(mine.length, 7); assert.equal(others.length, 1); assert.equal(all.length, 8);
    assert.deepEqual(new Set(mine.map((invoice: any) => invoice.status)), new Set(['open', 'overdue', 'paid', 'void', 'refunded', 'partially_refunded']));
    assert.ok(mine.every((invoice: any) => invoice.test && invoice.currency === 'CHF' && !invoice.billingSnapshot));
    const original = mine.find((invoice: any) => invoice.number === 'R-2026-0001'); assert.ok(original);
    const pdf = await fetch(base + `/invoices/${original.id}/pdf`, { headers: auth('customer') });
    assert.equal(pdf.status, 200); assert.match(pdf.headers.get('cache-control')!, /no-store/);
    const originalBytes = Buffer.from(await pdf.arrayBuffer()); assert.equal(originalBytes.subarray(0, 4).toString(), '%PDF');
    for (const suffix of ['', '/pdf', '/receipt', '/payment-details']) {
      assert.equal((await fetch(base + `/invoices/${original.id}${suffix}`, { headers: auth('other') })).status, 404);
    }
    assert.equal((await fetch(base + '/invoices')).status, 401);
    const manual = { amountCents: original.totalCents, date: '2026-11-29', method: 'bank_transfer', note: 'Internal TEST owner-only note.' };
    const post = (who: keyof typeof REVIEW_SESSIONS, origin: string) => fetch(base + `/admin/invoices/${original.id}/manual-payment`, {
      method: 'POST', headers: { ...auth(who), Origin: origin, 'Content-Type': 'application/json', 'Idempotency-Key': 'TEST-integrated-manual-1' }, body: JSON.stringify(manual),
    });
    assert.equal((await post('owner', 'https://foreign.invalid')).status, 403);
    assert.equal((await post('customer', REVIEW_ORIGIN)).status, 403);
    const paid = await post('owner', REVIEW_ORIGIN); assert.equal(paid.status, 200);
    const retry = await post('owner', REVIEW_ORIGIN); assert.equal(retry.status, 200);
    const minePaid = await (await fetch(base + `/invoices/${original.id}`, { headers: auth('customer') })).json();
    assert.equal(minePaid.status, 'paid'); assert.equal(minePaid.payment.note, undefined);
    const archived = await fetch(base + `/invoices/${original.id}/pdf`, { headers: auth('customer') });
    assert.deepEqual(Buffer.from(await archived.arrayBuffer()), originalBytes);
    const receipt = await fetch(base + `/invoices/${original.id}/receipt`, { headers: auth('customer') });
    assert.equal(receipt.status, 200); assert.equal(Buffer.from(await receipt.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
    assert.equal((await fetch(base + '/invoices/' + original.id + '/payment-details', { headers: auth('customer') })).status, 409);
    assert.equal((await fetch(base.replace('/kraken-invoices-test', '') + '/booking/config')).status, 404);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});
