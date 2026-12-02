import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
registerHooks({ load(url, context, nextLoad) { return url.endsWith('.css') ? { format: 'module', source: 'export {};', shortCircuit: true } : nextLoad(url, context); } });
await import('./helpers/load-account-locales.mjs');
const { default: InvoiceTestPanel, visibleTestInvoices, invoiceIsPayable, invoiceMoney, restoreInvoiceFocus } = await import('../components/account/InvoiceTestPanel.tsx');
const { invoicePanelText } = await import('../components/account/invoice-test-copy.ts');
const { INVOICE_STATUS, LOCALES } = await import('../integrations/invoices-test/shared/invoice.ts');
const { fixture, booking, owner, customer, otherCustomer } = await import('../integrations/invoices-test/tests/invoice-fixtures.ts');
const { service } = fixture();
const invoice = await service.issueForConfirmedBooking(owner, booking());
const otherInvoice = await service.issueForConfirmedBooking(owner, booking({ id: 'TEST-private-order-b', customerId: otherCustomer.uid, customer: { ...booking().customer, name: 'PRIVATE OTHER CUSTOMER' } }));
const render = (props = {}) => renderToStaticMarkup(React.createElement(InvoiceTestPanel, { actor: customer, invoices: [invoice], locale: 'es', ...props }));
const forbiddenAction = async () => { throw Error('Rendering must never invoke an action adapter'); };

const settled = (status) => ({ ...invoice, status, payment: { id: 'TEST-receipt', amountCents: invoice.totalCents, method: 'bank_transfer', paidAt: '2026-11-29T10:00:00Z', source: 'owner_manual', recordedBy: owner.uid, recordedAt: '2026-11-29T10:00:00Z' }, refundedCents: status === 'refunded' ? invoice.totalCents : status === 'partially_refunded' ? 1000 : 0 });

test('invoice presentation uses authenticated actor ownership/capability and only TEST CHF documents', () => {
  const rows = [invoice, otherInvoice, { ...invoice, id: 'LIVE-private', number: 'LIVE-PRIVATE-NUMBER', test: false }, { ...invoice, id: 'foreign-currency', currency: 'USD' }];
  assert.deepEqual(visibleTestInvoices(customer, rows).map(row => row.id), [invoice.id]);
  assert.equal(visibleTestInvoices(null, rows).length, 0);
  assert.equal(visibleTestInvoices({ uid: '', role: 'owner' }, rows).length, 0);
  assert.deepEqual(visibleTestInvoices({ uid: 'real-guest', role: 'guest', invoiceIds: [otherInvoice.id] }, rows).map(row => row.id), [otherInvoice.id]);
  assert.equal(visibleTestInvoices(owner, rows).length, 2);
  const html = render({ invoices: rows, initialInvoiceId: otherInvoice.id });
  assert.doesNotMatch(html, /PRIVATE OTHER CUSTOMER|LIVE-PRIVATE-NUMBER|TEST-private-order-b/);
  assert.match(html, new RegExp(invoice.number));
});

test('six invoice states render in each customer language and keep CHF as the invoice currency', () => {
  for (const locale of LOCALES) for (const status of Object.keys(INVOICE_STATUS)) {
    const current = ['paid', 'partially_refunded', 'refunded'].includes(status) ? settled(status) : { ...invoice, status };
    const html = render({ invoices: [current], initialInvoiceId: current.id, locale, actions: { read: forbiddenAction, download: forbiddenAction, checkout: forbiddenAction, manualPayment: forbiddenAction } });
    assert.ok(html.includes(INVOICE_STATUS[status][locale]), locale + ':' + status);
    assert.ok(html.includes(invoicePanelText(locale, 'invoice')));
    assert.match(html, /alt="Kraken"/); assert.match(html, /CHF/); assert.doesNotMatch(html, /USD/);
    assert.ok(!html.includes('undefined'));
    assert.ok(!html.includes(invoicePanelText(locale, 'onlinePay')), 'No online payment button without explicit readiness');
  }
  assert.match(invoiceMoney(45000, 'es'), /CHF/); assert.equal(invoiceMoney(NaN), '—');
});

test('unverified bank configuration never renders IBAN, holder, reference or the supplied QR payload', () => {
  const details = { onlineAvailable: false, bankDetailsVerified: false, bank: { holder: 'PRIVATE BANK HOLDER', iban: 'PRIVATE-IBAN-NEVER-RENDER', reference: 'PRIVATE BANK REFERENCE' }, qr: { svg: '<svg><text>PRIVATE-QR-PAYLOAD</text></svg>', mode: 'preview', amountCents: 0 } };
  const html = render({ initialInvoiceId: invoice.id, paymentDetails: { [invoice.id]: details }, actions: { checkout: forbiddenAction } });
  assert.doesNotMatch(html, /PRIVATE BANK|PRIVATE-IBAN|PRIVATE-QR|data:image/);
  assert.ok(html.includes(invoicePanelText('es', 'notConfigured')));
  const verified = render({ initialInvoiceId: invoice.id, paymentDetails: { [invoice.id]: { ...details, bankDetailsVerified: true } } });
  assert.match(verified, /PRIVATE-IBAN-NEVER-RENDER/); assert.match(verified, /data:image\/svg\+xml/);
  assert.ok(verified.includes(invoicePanelText('es', 'qrTest')));
});

test('checkout needs both a connected callback and invoice-specific readiness; settled/review/void suppress all payment methods', () => {
  const details = { onlineAvailable: true, bankDetailsVerified: true, bank: { holder: 'HOLDER SENTINEL', iban: 'IBAN SENTINEL', reference: 'REFERENCE SENTINEL' }, qr: { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', mode: 'preview', amountCents: 0 } };
  assert.ok(!render({ initialInvoiceId: invoice.id, paymentDetails: { [invoice.id]: details } }).includes(invoicePanelText('es', 'onlinePay')));
  assert.ok(render({ initialInvoiceId: invoice.id, paymentDetails: { [invoice.id]: details }, actions: { checkout: forbiddenAction } }).includes(invoicePanelText('es', 'onlinePay')));
  for (const current of [settled('paid'), settled('partially_refunded'), settled('refunded'), { ...invoice, status: 'void' }, { ...invoice, paymentReviewCode: 'TEST_REVIEW' }, { ...invoice, payment: settled('paid').payment }]) {
    assert.equal(invoiceIsPayable(current), false);
    const html = render({ actor: owner, invoices: [current], initialInvoiceId: current.id, allowManualPayment: true, paymentDetails: { [current.id]: details }, actions: { checkout: forbiddenAction, manualPayment: forbiddenAction } });
    assert.ok(!html.includes(invoicePanelText('es', 'onlinePay'))); assert.ok(!html.includes(invoicePanelText('es', 'recordPayment')));
    assert.doesNotMatch(html, /IBAN SENTINEL|data:image/);
  }
});

test('manual recording and receipts are capability-gated without client-side status mutations', () => {
  assert.ok(!render({ actor: customer, initialInvoiceId: invoice.id, allowManualPayment: true, actions: { manualPayment: forbiddenAction } }).includes(invoicePanelText('es', 'recordPayment')));
  assert.ok(!render({ actor: owner, initialInvoiceId: invoice.id, allowManualPayment: true }).includes(invoicePanelText('es', 'recordPayment')));
  assert.ok(render({ actor: owner, initialInvoiceId: invoice.id, allowManualPayment: true, actions: { manualPayment: forbiddenAction } }).includes(invoicePanelText('es', 'recordPayment')));
  assert.ok(!render({ initialInvoiceId: invoice.id, actions: { download: forbiddenAction } }).includes(invoicePanelText('es', 'receipt')));
  assert.ok(render({ invoices: [settled('paid')], initialInvoiceId: invoice.id, actions: { download: forbiddenAction } }).includes(invoicePanelText('es', 'receipt')));
  assert.equal(invoice.status, 'open'); assert.equal(invoice.payment, undefined);
});

test('loading, errors and missing session do not expose stale invoice details or raw operational failures', () => {
  for (const extra of [{ loading: true }, { error: 'RAW-SERVER-SECRET' }, { actor: null }]) {
    const html = render({ initialInvoiceId: invoice.id, ...extra });
    assert.doesNotMatch(html, new RegExp(invoice.number + '|RAW-SERVER-SECRET|TEST Musterkunde|Teststrasse'));
  }
  assert.match(render({ loading: true }), /role="status"/);
  assert.match(render({ error: true }), /role="alert"/);
});

test('invoice text is escaped and replacement navigation never opens another customer document', () => {
  const current = { ...invoice, status: 'void', replacementInvoiceId: otherInvoice.id, customer: { ...invoice.customer, name: '<script>private()</script>' } };
  const html = render({ invoices: [current, otherInvoice], initialInvoiceId: current.id });
  assert.match(html, /&lt;script&gt;private\(\)&lt;\/script&gt;/); assert.doesNotMatch(html, /<script>private/);
  assert.ok(!html.includes(invoicePanelText('es', 'newInvoice')));
  assert.doesNotMatch(html, /PRIVATE OTHER CUSTOMER|TEST-private-order-b/);
});

test('TEST presentation never displays a payable QR or a positive-amount preview', () => {
  for (const qr of [
    { mode: 'payment', amountCents: invoice.totalCents },
    { mode: 'payment', amountCents: 0 },
    { mode: 'preview', amountCents: invoice.totalCents },
    { mode: 'preview', amountCents: -1 },
  ]) {
    const html = render({ initialInvoiceId: invoice.id, paymentDetails: { [invoice.id]: { bankDetailsVerified: true, qr: { ...qr, svg: '<svg><text>UNSAFE-QR-SENTINEL</text></svg>' } } } });
    assert.doesNotMatch(html, /data:image|UNSAFE-QR-SENTINEL/);
    assert.ok(html.includes(invoicePanelText('es', 'notConfigured')));
  }
});

test('dialog focus restoration avoids detached or disabled triggers and never scrolls the page', () => {
  let focused = 0, fallback = 0, seen;
  restoreInvoiceFocus({ isConnected: true, hasAttribute: () => false, focus(options) { focused++; seen = options; } }, () => { fallback++; });
  assert.equal(focused, 1); assert.equal(fallback, 0); assert.deepEqual(seen, { preventScroll: true });
  for (const previous of [null, { isConnected: false, hasAttribute: () => false, focus() { throw Error('Detached trigger'); } }, { isConnected: true, hasAttribute: name => name === 'disabled', focus() { throw Error('Disabled trigger'); } }]) {
    restoreInvoiceFocus(previous, () => { fallback++; });
  }
  assert.equal(fallback, 3);
});
