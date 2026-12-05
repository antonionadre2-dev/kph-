import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { checkedBookingInvoicePaymentDetails, createBookingInvoiceClient } from '../src/invoicing/client.ts';
import { invoicePaymentFingerprint, invoicePaymentPresentation } from '../src/invoicing/presentation.ts';
import { captureBookingInvoiceBankSnapshot } from '../server/booking-bank-config.ts';
import { bookingInvoicePaymentDetails } from '../server/booking-invoice-documents.ts';
import { syntheticBookingBankConfiguration } from './helpers/booking-bank-fixture.ts';

registerHooks({ load(url, context, nextLoad) { return url.endsWith('.css') ? { format: 'module', source: 'export {};', shortCircuit: true } : nextLoad(url, context); } });
await import('./helpers/load-account-locales.mjs');
const { default: InvoicePanel, ManualPaymentDialog } = await import('../components/account/InvoicePanel.tsx');
const { invoicePanelText } = await import('../components/account/invoice-test-copy.ts');
const locales = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const translations = Object.fromEntries(locales.map(locale => [locale, 'LOCAL SYNTHETIC INVOICE']));
const address = { name: 'LOCAL TEST CUSTOMER', street: 'Teststrasse', houseNumber: '1', postalCode: '8203', city: 'Schaffhausen', country: 'CH' };
const invoice = { id: 'local-bank-invoice', number: 'R-2026-0001', bookingId: 'local-bank-order', customerId: 'local-customer', locale: 'es', customer: address, serviceAddress: address, serviceName: translations, serviceDate: '2026-12-04T09:00:00+01:00', issuedAt: '2026-11-30T10:00:00Z', dueAt: '2026-12-02T09:00:00+01:00', currency: 'CHF', lines: [{ description: translations, quantity: 1, unitCents: 45000, totalCents: 45000 }], totalCents: 45000, status: 'open', refundedCents: 0, test: false, bookingRevision: 3, canCheckout: true, documentReady: true };
const bankSnapshot = captureBookingInvoiceBankSnapshot(syntheticBookingBankConfiguration(), 'live', invoice.number);
const details = { invoiceId: invoice.id, number: invoice.number, test: invoice.test, currency: 'CHF', totalCents: invoice.totalCents, dueAt: invoice.dueAt, bank: { holderName: bankSnapshot.bank.name, bankName: bankSnapshot.bank.bankName, iban: bankSnapshot.bank.iban }, paymentReference: bankSnapshot.paymentReference, paymentReferenceType: 'SCOR', source: 'owner_supplied', ibanChecksumValid: true, ownershipVerified: false, canRecordBankPayment: true };
const identity = { uid: 'local-customer', async getIdToken() { return 'LOCAL-TEST-TOKEN'; } };
const base = { uid: identity.uid, identity: () => identity, origin: 'https://krakenpfm.ch' };
const noop = async () => { throw Error('No payment is created by rendering'); };
const render = (props = {}) => renderToStaticMarkup(React.createElement(InvoicePanel, { environment: 'account', actor: { uid: invoice.customerId, role: 'customer' }, invoices: [invoice], initialInvoiceId: invoice.id, locale: 'es', ...props }));

test('private bank facts are bound to the current invoice, checksum and real mode without claiming account ownership', () => {
  assert.equal(checkedBookingInvoicePaymentDetails(details, invoice), details);
  for (const changed of [
    { ...details, invoiceId: 'another-invoice' }, { ...details, number: 'R-2026-0002' }, { ...details, totalCents: 1 },
    { ...details, test: true }, { ...details, source: 'test_fixture' }, { ...details, ownershipVerified: true },
    { ...details, bank: { ...details.bank, iban: details.bank.iban.slice(0, -1) + (details.bank.iban.endsWith('0') ? '1' : '0') } },
    { ...details, paymentReference: details.paymentReference + 'X' }, { ...details, canRecordBankPayment: 'true' },
  ]) assert.throws(() => checkedBookingInvoicePaymentDetails(changed, invoice), { code: 'INVALID_PAYMENT_DETAILS' });
  assert.throws(() => checkedBookingInvoicePaymentDetails(details, { ...invoice, status: 'paid' }), { code: 'INVALID_PAYMENT_DETAILS' });
});

test('actual Swiss QR output passes the client checks while script/external resources and payable TEST codes fail closed', () => {
  const source = { documentVersion: 1, agreementHash: 'a'.repeat(64), issuerSnapshot: { companyName: 'LOCAL TEST ISSUER', owner: 'LOCAL TEST OWNER', address: 'Teststrasse 1, 8203 Schaffhausen', uid: 'CHE-TEST', email: 'fixture@example.invalid', phone: '+41 00 000 00 00', updatedAt: '2026-11-30' }, invoice, bankSnapshot };
  const qr = bookingInvoicePaymentDetails(source, 'es');
  assert.equal(checkedBookingInvoicePaymentDetails(qr, invoice).qrAmountCents, invoice.totalCents);
  assert.equal(qr.slipLanguage, 'EN');
  for (const unsafe of ['<svg><script>alert(1)</script></svg>', '<svg onload="alert(1)"></svg>', '<svg><image href="https://example.invalid/private"/></svg>', '<svg><foreignObject/></svg>']) {
    assert.throws(() => checkedBookingInvoicePaymentDetails({ ...qr, qrSvg: unsafe }, invoice), { code: 'INVALID_PAYMENT_DETAILS' });
  }
  const testInvoice = { ...invoice, test: true, number: 'TEST-R-2026-0001' }, testBank = captureBookingInvoiceBankSnapshot(syntheticBookingBankConfiguration(), 'test', testInvoice.number);
  const testQr = bookingInvoicePaymentDetails({ ...source, invoice: testInvoice, bankSnapshot: testBank }, 'de');
  assert.equal(checkedBookingInvoicePaymentDetails(testQr, testInvoice).qrAmountCents, 0);
  assert.throws(() => checkedBookingInvoicePaymentDetails({ ...testQr, qrAmountCents: invoice.totalCents }, testInvoice), { code: 'INVALID_PAYMENT_DETAILS' });
});

test('bank endpoints retain native authentication, CSRF capture, exact payload and concurrency/idempotency headers', async () => {
  const calls = []; let capture = 0;
  const received = { ...invoice, status: 'paid', canCheckout: false, receiptReady: true, payment: { id: 'LOCAL-BANK-RECEIPT', amountCents: invoice.totalCents, method: 'bank_transfer', source: 'owner_manual', paidAt: '2026-11-30' } };
  const client = createBookingInvoiceClient({ ...base, prepareMutation: async () => { capture++; }, fetcher: async (input, init) => { calls.push({ url: new URL(String(input)), init }); return Response.json({ data: init.method === 'POST' ? received : details }); } });
  await client.paymentDetails(invoice); assert.equal(capture, 0); assert.equal(calls[0].url.pathname, `/api/kraken-dashboard/invoices/${invoice.id}/payment-details`); assert.equal(calls[0].init.method, 'GET');
  const payload = { expectedRevision: 3, amountCents: invoice.totalCents, reference: details.paymentReference, paidDate: '2026-11-30', bankReceiptConfirmed: true, note: 'LOCAL TEST RECEIPT CHECKED' };
  assert.equal((await client.bankPayment(invoice.id, payload, 'local-bank-uuid-0001')).status, 'paid');
  assert.equal(capture, 1); assert.equal(calls[1].url.pathname, `/api/kraken-dashboard/invoices/${invoice.id}/bank-payment`);
  assert.deepEqual(JSON.parse(calls[1].init.body), payload); assert.equal(calls[1].init.headers['If-Match'], '"3"'); assert.equal(calls[1].init.headers['Idempotency-Key'], 'local-bank-uuid-0001');
  for (const { init, url } of calls) { assert.equal(init.credentials, 'same-origin'); assert.equal(init.cache, 'no-store'); assert.equal(init.headers.Authorization, 'Bearer LOCAL-TEST-TOKEN'); assert.ok(!url.search); }
  for (const wrong of [{ ...payload, bankReceiptConfirmed: false }, { ...payload, note: 'a' }, { ...payload, paidDate: '2026-02-30' }, { ...payload, reference: 'RF00BROKEN' }]) await assert.rejects(client.bankPayment(invoice.id, wrong, 'local-bank-uuid-0001'), { code: 'INVALID_BANK_PAYMENT' });
  assert.equal(calls.length, 2);
});

test('customer view shows only authorized bank facts; admin receipt recording requires its own per-invoice capability', () => {
  const presentation = invoicePaymentPresentation(details);
  for (const locale of locales) {
    const html = render({ locale, paymentDetails: { [invoice.id]: presentation }, allowManualPayment: true, actions: { manualPayment: noop } });
    assert.ok(html.includes(bankSnapshot.bank.iban)); assert.ok(html.includes(bankSnapshot.bank.name)); assert.ok(html.includes(bankSnapshot.bank.bankName));
    assert.ok(html.includes(invoicePanelText(locale, 'bankProvided'))); assert.ok(!html.includes(invoicePanelText(locale, 'recordPayment')));
    assert.doesNotMatch(html, /ownershipVerified|titularidad verificada|SIX|cuenta verificada/);
  }
  const owner = { uid: 'local-owner', role: 'owner' };
  assert.ok(render({ actor: owner, paymentDetails: { [invoice.id]: presentation }, allowManualPayment: true, actions: { manualPayment: noop } }).includes(invoicePanelText('es', 'recordPayment')));
  assert.ok(!render({ actor: owner, paymentDetails: { [invoice.id]: { ...presentation, manualRecordingAllowed: false } }, allowManualPayment: true, actions: { manualPayment: noop } }).includes(invoicePanelText('es', 'recordPayment')));
  const legacyFlag = render({ paymentDetails: { [invoice.id]: { bankDetailsVerified: true, bank: presentation.bank } } });
  assert.ok(!legacyFlag.includes(bankSnapshot.bank.iban));
});

test('inactive LIVE online methods hide the Payrexx action while authorized bank transfer and payable QR remain usable', () => {
  const source = { documentVersion: 1, agreementHash: 'a'.repeat(64), issuerSnapshot: { companyName: 'LOCAL TEST ISSUER', owner: 'LOCAL TEST OWNER', address: 'Teststrasse 1, 8203 Schaffhausen', uid: 'CHE-TEST', email: 'fixture@example.invalid', phone: '+41 00 000 00 00', updatedAt: '2026-11-30' }, invoice, bankSnapshot };
  const checked = checkedBookingInvoicePaymentDetails(bookingInvoicePaymentDetails(source, 'es'), invoice);
  const presentation = { ...invoicePaymentPresentation(checked), onlineAvailable: true };
  for (const locale of locales) {
    const html = render({ locale, paymentDetails: { [invoice.id]: presentation }, actions: { checkout: noop } });
    assert.ok(html.includes(bankSnapshot.bank.iban));
    assert.ok(html.includes(bankSnapshot.bank.name));
    assert.ok(html.includes(invoicePanelText(locale, 'bank')));
    assert.ok(html.includes(invoicePanelText(locale, 'qr')));
    assert.match(html, /class="iv-qr"/);
    assert.match(html, /data:image\/svg\+xml/);
    assert.ok(!html.includes(invoicePanelText(locale, 'onlinePayLive')));
    assert.doesNotMatch(html, /iv-button-primary|Payrexx TEST/);
  }
});

test('manual confirmation starts unchecked, explains no money movement and fixes amount/reference with bounded evidence notes', () => {
  for (const locale of locales) {
    const html = renderToStaticMarkup(React.createElement(ManualPaymentDialog, { invoice, environment: 'account', reference: details.paymentReference, locale, busy: false, error: false, onClose() {}, onFallbackFocus() {}, onSubmit: noop }));
    assert.ok(html.includes(invoicePanelText(locale, 'bankNoMovement'))); assert.ok(html.includes(invoicePanelText(locale, 'bankReceiptChecked')));
    assert.match(html, /type="checkbox" required=""/); assert.doesNotMatch(html, /type="checkbox"[^>]+checked=/);
    assert.match(html, /minLength="3" maxLength="1000"/); assert.match(html, /readOnly="" value="RF/);
    assert.match(html, /type="submit"[^>]+disabled=""/); assert.doesNotMatch(html, /<select|<option/);
  }
  assert.notEqual(invoicePaymentFingerprint(invoice), invoicePaymentFingerprint({ ...invoice, bookingRevision: 4 }));
  assert.notEqual(invoicePaymentFingerprint(invoice), invoicePaymentFingerprint({ ...invoice, status: 'paid' }));
  assert.equal(invoice.status, 'open'); assert.equal(invoice.payment, undefined);
});


test('manual cash and direct TWINT choices require an unchecked confirmation and retain the exact amount without bank details',()=>{
 for(const locale of locales){
  const html=renderToStaticMarkup(React.createElement(ManualPaymentDialog,{invoice,environment:'account',methods:['cash','twint_direct'],locale,busy:false,error:false,onClose(){},onFallbackFocus(){},onSubmit:noop}));
  assert.match(html,/<option value="cash" selected="">/);assert.match(html,/<option value="twint_direct">/);assert.match(html,/type="checkbox" required=""/);assert.doesNotMatch(html,/type="checkbox"[^>]+checked=/);assert.doesNotMatch(html,/readOnly="" value="RF/);assert.match(html,/readOnly=""[^>]+value="450.00"/);assert.match(html,/type="submit"[^>]+disabled=""/);
 }
});

test('manual payment transport preserves method, exact cents, CAS and UUID and rejects unsupported methods before requesting',async()=>{
 const calls=[];const received={...invoice,status:'paid',canCheckout:false,receiptReady:true,payment:{id:'manual-cash-receipt',method:'cash',source:'owner_manual',amountCents:invoice.totalCents,paidAt:'2026-11-30',recordedBy:'Antonio'}};
 const client=createBookingInvoiceClient({...base,prepareMutation:async()=>{},fetcher:async(url,init)=>{calls.push({url:String(url),init});return Response.json({data:received});}});
 const payload={expectedRevision:invoice.bookingRevision,amountCents:invoice.totalCents,method:'cash',paidDate:'2026-11-30',receiptConfirmed:true,note:'TEST received cash verified'};const key='71be4b32-b315-40ed-9eef-59381b81b195';
 assert.equal((await client.manualPayment(invoice.id,payload,key)).payment.method,'cash');assert.match(calls[0].url,/\/manual-payment$/);assert.deepEqual(JSON.parse(calls[0].init.body),payload);assert.equal(calls[0].init.headers['If-Match'],'"3"');assert.equal(calls[0].init.headers['Idempotency-Key'],key);
 for(const bad of [{...payload,receiptConfirmed:false},{...payload,method:'card'},{...payload,paidDate:'2026-02-30'}])await assert.rejects(client.manualPayment(invoice.id,bad,key));assert.equal(calls.length,1);
});
