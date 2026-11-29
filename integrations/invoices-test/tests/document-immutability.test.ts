import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { TestInvoiceDocuments, type ArchivedInvoiceDocument, type ImmutableInvoiceDocumentStore } from '../server/documents.js';
import { createInvoiceApp } from '../server/app.js';
import type { InvoiceRecord } from '../server/model.js';
import { captureBillingSnapshot, createInvoiceQr, derivePaymentReference, readBillingEnvironment, resolveBillingEnvironment } from '../server/qr.js';
import { testInvoice, scenarioInvoice } from './document-fixtures.js';
import { booking, customer, fixture, otherCustomer, owner } from './invoice-fixtures.js';

const env = parseEnv(readFileSync(new URL('../.env.test.example', import.meta.url), 'utf8'));
const billing = readBillingEnvironment(env);
const original = () => ({ ...testInvoice(), billingSnapshot: captureBillingSnapshot(billing),
  ...derivePaymentReference(testInvoice().number, billing.bank.iban) });
const cloneDocument = (value: ArchivedInvoiceDocument) => ({ ...value, bytes: Buffer.from(value.bytes) });
function store(): ImmutableInvoiceDocumentStore & { data: Map<string, ArchivedInvoiceDocument> } {
  const data = new Map<string, ArchivedInvoiceDocument>();
  return { data, get: async key => data.has(key) ? cloneDocument(data.get(key)!) : undefined,
    putIfAbsent: async value => {
      if (!data.has(value.key)) data.set(value.key, cloneDocument(value));
      return cloneDocument(data.get(value.key)!);
    } };
}

test('issuer, bank and reference are frozen at issuance and are not taken from later environment values', async () => {
  const configured = captureBillingSnapshot(billing);
  const context = fixture({ billingSnapshot: configured, referenceForNumber: number => derivePaymentReference(number, billing.bank.iban) });
  configured.biller.name = 'MUTATED CONFIG';
  configured.bank.iban = env.KRAKEN_TEST_QR_IBAN!;
  const issued = await context.service.issueForConfirmedBooking(owner, booking());
  assert.equal('billingSnapshot' in issued, false);
  const invoice = await context.service.getDocumentSource(owner, issued.id);
  assert.equal(invoice.billingSnapshot?.biller.name, billing.biller.name);
  assert.equal(invoice.billingSnapshot?.bank.iban, billing.bank.iban);
  const changed = { ...billing, biller: { ...billing.biller, name: 'NEW TEST ISSUER' },
    bank: { ...billing.bank, name: 'NEW TEST BANK HOLDER', iban: env.KRAKEN_TEST_QR_IBAN! } };
  const resolved = resolveBillingEnvironment(invoice, changed);
  assert.equal(resolved.biller.name, billing.biller.name);
  assert.equal(resolved.bank.iban, billing.bank.iban);
  const qr = createInvoiceQr(invoice, changed);
  assert.equal(qr.data.creditor.account, billing.bank.iban);
  assert.equal(qr.reference, invoice.paymentReference);
  invoice.billingSnapshot!.biller.name = 'MUTATED RESPONSE';
  assert.equal((await context.service.getDocumentSource(owner, invoice.id)).billingSnapshot?.biller.name, billing.biller.name);
});

test('JSON never exposes private bank snapshots, including when payment details are blocked for review', async () => {
  const context = fixture({ billingSnapshot: captureBillingSnapshot(billing) });
  const issued = await context.service.issueForConfirmedBooking(owner, booking());
  await context.repository.runTransaction(async tx => {
    const record = await tx.get<InvoiceRecord>('invoices', issued.id); assert.ok(record);
    tx.set('invoices', issued.id, { ...record, paymentReviewCode: 'TEST_AMOUNT_MISMATCH' });
  });
  let bankCalls = 0;
  const app = createInvoiceApp({ service: context.service, verifyActor: async () => customer,
    authorizeMutation: async () => {}, loadConfirmedBooking: async () => booking(),
    renderInvoicePdf: async () => Buffer.from('%PDF-TEST'), renderReceiptPdf: async () => Buffer.from('%PDF-TEST'),
    invoiceAccessUrl: async () => 'https://test.example.invalid/',
    paymentDetails: async source => { bankCalls++; return source.billingSnapshot?.bank; },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    for (const route of [`/api/invoices/${issued.id}`, '/api/invoices']) {
      const response = await fetch(origin + route); assert.equal(response.status, 200);
      const json = await response.text();
      assert.equal(json.includes('billingSnapshot'), false);
      assert.equal(json.includes(billing.bank.iban), false);
      assert.equal(json.includes(billing.bank.name), false);
    }
    assert.equal((await fetch(`${origin}/api/invoices/${issued.id}/payment-details`)).status, 409);
    assert.equal((await fetch(`${origin}/api/invoices/${issued.id}/document-source`)).status, 404);
    assert.equal(bankCalls, 0);
    await assert.rejects(() => context.service.getDocumentSource(otherCustomer, issued.id), { code: 'INVOICE_NOT_FOUND' });
    assert.equal((await context.service.getDocumentSource(customer, issued.id)).billingSnapshot?.bank.iban, billing.bank.iban);
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});

test('original invoice bytes are immutable through payment, cancellation and concurrent requests', async () => {
  const repository = store();
  let renders = 0;
  const documents = new TestInvoiceDocuments(repository, { mode: 'TEST',
    invoice: async (_invoice, facts) => Buffer.from(`%PDF-TEST-${++renders}-${facts.biller.name}`),
    receipt: async () => { throw Error('No receipt expected'); } });
  const invoice = original();
  const versions = await Promise.all(Array.from({ length: 24 }, () => documents.getOrCreate(invoice, 'invoice')));
  for (const bytes of versions) assert.deepEqual(bytes, versions[0]);
  assert.equal(repository.data.size, 1);
  const paid = { ...scenarioInvoice('paid', 'de'), billingSnapshot: invoice.billingSnapshot,
    paymentReference: invoice.paymentReference, paymentReferenceType: invoice.paymentReferenceType };
  assert.deepEqual(await documents.getOrCreate(paid, 'invoice'), versions[0]);
  assert.deepEqual(await documents.getOrCreate({ ...invoice, status: 'void' }, 'invoice'), versions[0]);
  await assert.rejects(() => documents.getOrCreate({ ...invoice, dueAt: '2099-01-01' }, 'invoice'), /INTEGRITY_MISMATCH/);
  versions[0][0] = 0;
  assert.equal((await documents.getOrCreate(invoice, 'invoice')).subarray(0, 4).toString(), '%PDF');
});

test('missing originals and corrupt stored bytes fail closed rather than regenerating documents', async () => {
  const repository = store();
  let renders = 0;
  const documents = new TestInvoiceDocuments(repository, { mode: 'TEST',
    invoice: async () => { renders++; return Buffer.from('%PDF-TEST'); },
    receipt: async () => Buffer.from('%PDF-RECEIPT-TEST') });
  const invoice = original();
  await assert.rejects(() => documents.getOrCreate({ ...invoice, status: 'void' }, 'invoice'), /NOT_ARCHIVED/);
  await assert.rejects(() => documents.getOrCreate(testInvoice(), 'invoice'), /SNAPSHOT_REQUIRED/);
  await assert.rejects(() => documents.getOrCreate({ ...invoice, test: false }, 'invoice'), /LIVE_.*DISABLED/);
  assert.equal(renders, 0);
  await documents.getOrCreate(invoice, 'invoice');
  const stored = [...repository.data.values()][0];
  stored.bytes[stored.bytes.length - 1] ^= 1;
  await assert.rejects(() => documents.getOrCreate(invoice, 'invoice'), /INTEGRITY_MISMATCH/);
  assert.equal(renders, 1);
});

test('receipts require a server-recorded full payment and archive refund versions separately', async () => {
  const repository = store();
  let renders = 0;
  const documents = new TestInvoiceDocuments(repository, { mode: 'TEST',
    invoice: async () => Buffer.from('%PDF-TEST'),
    receipt: async value => Buffer.from(`%PDF-RECEIPT-${++renders}-${value.refundedCents}`) });
  const invoice = original();
  await assert.rejects(() => documents.getOrCreate(invoice, 'receipt'), /VERIFIED_PAYMENT/);
  const paid = { ...scenarioInvoice('paid', 'de'), billingSnapshot: invoice.billingSnapshot };
  const first = await documents.getOrCreate(paid, 'receipt');
  assert.deepEqual(await documents.getOrCreate(paid, 'receipt'), first);
  await assert.rejects(() => documents.getOrCreate({ ...paid, payment: { ...paid.payment!, source: 'browser_return' } } as never, 'receipt'), /VERIFIED_PAYMENT/);
  const refunded = { ...paid, status: 'partially_refunded' as const, refundedCents: 10000 };
  assert.notDeepEqual(await documents.getOrCreate(refunded, 'receipt'), first);
  assert.equal(repository.data.size, 2);
});
