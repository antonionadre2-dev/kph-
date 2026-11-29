import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { testInvoice, scenarioInvoice } from './document-fixtures.js';
import { createInvoiceQr, derivePaymentReference, qrLanguage, readBillingEnvironment } from '../server/qr.js';
import { renderInvoicePdf, renderPaymentReceiptPdf } from '../server/pdf.js';

// The public sample account values live only in the explicit TEST environment file.
const env = parseEnv(readFileSync(new URL('../.env.test.example', import.meta.url), 'utf8'));
const billing = readBillingEnvironment(env);

test('billing configuration has no implicit bank-account or holder fallback', () => {
  assert.throws(() => readBillingEnvironment({}), /Missing billing/);
  assert.throws(() => readBillingEnvironment({ ...env, KRAKEN_BANK_HOLDER_NAME:'' }), /KRAKEN_BANK_HOLDER_NAME/);
  assert.throws(() => readBillingEnvironment({ ...env, KRAKEN_BANK_IBAN:'INVALID' }), /IBAN/);
});

test('SCOR is tied to the immutable invoice number and survives different rendering locales', () => {
  const a = derivePaymentReference('R-2026-0042', billing.bank.iban);
  assert.equal(a.paymentReferenceType, 'SCOR');
  assert.match(a.paymentReference, /^RF\d{2}R20260042$/);
  assert.notEqual(a.paymentReference, derivePaymentReference('R-2027-0042', billing.bank.iban).paymentReference);
  assert.notEqual(a.paymentReference, derivePaymentReference('R-2026-0043', billing.bank.iban).paymentReference);
  const qrDe = createInvoiceQr({ ...testInvoice('de'), ...a }, billing);
  const qrEs = createInvoiceQr({ ...testInvoice('es'), ...a }, billing);
  assert.equal(qrDe.reference, qrEs.reference);
  assert.equal(qrEs.language, 'DE');
  for (const bad of ['R-2026-0000','R-2026-00042','R-2026-42','R-2026-X042','INV-42']) {
    assert.throws(() => derivePaymentReference(bad, billing.bank.iban));
  }
});

test('QR-IBAN gives a 27-digit QRR, including check digit', () => {
  assert.ok(env.KRAKEN_TEST_QR_IBAN);
  const config = { ...billing, bank:{ ...billing.bank, iban:env.KRAKEN_TEST_QR_IBAN } };
  const ref = derivePaymentReference('R-2026-0042', config.bank.iban);
  assert.equal(ref.paymentReferenceType, 'QRR');
  assert.match(ref.paymentReference, /^\d{27}$/);
  const qr = createInvoiceQr({ ...testInvoice(), ...ref }, config);
  assert.equal(qr.payload.split('\n')[27], 'QRR');
  assert.equal(qr.validation.referenceValid, true);
});

test('preview QR is the explicit zero-amount SIX notification, never a payable QR', () => {
  const qr = createInvoiceQr(testInvoice(), billing);
  const lines = qr.payload.split('\n');
  assert.equal(lines.length, 31);
  assert.deepEqual(lines.slice(0, 3), ['SPC','0200','1']);
  assert.equal(lines[4], 'S'); assert.equal(lines[20], 'S');
  assert.equal(lines[18], '0.00'); assert.equal(lines[19], 'CHF');
  assert.equal(lines[29], 'NICHT ZUR ZAHLUNG VERWENDEN');
  assert.equal(lines[30], 'EPD');
  assert.equal(qr.validation.sixPortalChecked, false);
  assert.match(qr.svg, /<svg/);
  assert.throws(() => createInvoiceQr(testInvoice(), billing, { mode:'payment' }), /disabled/);
  assert.throws(() => createInvoiceQr({ ...testInvoice(), test:false }, billing), /TEST invoice/);
});

test('no wrong currency, invalid amount, unstructured address or altered reference can be encoded', () => {
  const original = testInvoice();
  assert.throws(() => createInvoiceQr({ ...original, currency:'EUR' } as never, billing), /currency/);
  for (const totalCents of [0, -1, NaN, Infinity, 123.5, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => createInvoiceQr({ ...original, totalCents }, billing), /amount/);
  }
  assert.throws(() => createInvoiceQr({ ...original, customer:{ ...original.customer, city:'' } }, billing), /field/);
  assert.throws(() => createInvoiceQr({ ...original, customer:{ ...original.customer, street:'Fake\nSPC' } }, billing), /field/);
  assert.throws(() => createInvoiceQr({ ...original, paymentReference:'RF00INVALID', paymentReferenceType:'SCOR' }, billing), /Persisted reference/);
  assert.throws(() => createInvoiceQr({ ...original, customer:{ ...original.customer, name:'TEST 🐙' } }, billing), /field/);
});

test('six invoice locales map only to approved QR-slip languages', () => {
  assert.deepEqual(['de','es','en','fr','it','pt'].map(v => qrLanguage(v as never)), ['DE','DE','EN','FR','IT','DE']);
});

test('PDF is generated for the same TEST invoice; invalid server line totals are rejected', async () => {
  const pdf = await renderInvoicePdf(testInvoice('es'), billing);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  assert.ok(pdf.length > 5000);
  await assert.rejects(() => renderInvoicePdf({ ...testInvoice(), totalCents:56001 }, billing), /sum mismatch/);
});

test('receipt requires a full, server-recorded payment and rejects unpaid invoices', async () => {
  await assert.rejects(() => renderPaymentReceiptPdf(testInvoice(), billing), /No verified/);
  const paid = scenarioInvoice('paid', 'de');
  const receipt = await renderPaymentReceiptPdf(paid, billing);
  assert.equal(receipt.subarray(0, 4).toString(), '%PDF');
  await assert.rejects(() => renderPaymentReceiptPdf({ ...paid, payment:{ ...paid.payment!, amountCents:1 } }, billing), /mismatch/);
  await assert.rejects(() => renderPaymentReceiptPdf({ ...paid, payment:{ ...paid.payment!, source:'browser_return' } } as never, billing), /Unverified/);
});
