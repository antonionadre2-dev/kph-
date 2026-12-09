import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
registerHooks({ load(url, context, next) { return url.endsWith('.css') ? { format: 'module', source: 'export {};', shortCircuit: true } : next(url, context); } });
const { default: InvoicePaymentPage } = await import('../components/InvoicePaymentPage.tsx');
const { paymentPageText } = await import('../src/invoicing/payment-page-copy.ts');
const locales = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const address = { name: 'Private Customer', street: 'Hidden Street', houseNumber: '15', postalCode: '8004', city: 'Zürich', country: 'CH' };
const invoice = { id: 'invoice-A', number: 'R-2026-0042', bookingId: 'booking-A', customerId: 'customer-A', locale: 'de', customer: address, serviceAddress: address,
  serviceName: Object.fromEntries(locales.map(locale => [locale, 'Service ' + locale])), serviceDate: '2026-12-17T09:00:00Z', issuedAt: '2026-12-06T12:00:00Z', dueAt: '2026-12-15T09:00:00Z', currency: 'CHF',
  lines: [], totalCents: 99000, status: 'open', refundedCents: 0, test: false, bookingRevision: 3, canCheckout: true, documentReady: true, receiptReady: false };
const policy = { paymentReady: true, onlineCheckoutOffered: true, paymentBrands: ['twint', 'visa', 'mastercard', 'post-finance-pay', 'apple-pay', 'google-pay'].map(id => ({ id, label: id })) };
const details = { invoiceId: invoice.id, number: invoice.number, test: false, currency: 'CHF', totalCents: invoice.totalCents, dueAt: invoice.dueAt,
  bank: { holderName: 'Private Bank Holder', iban: 'CH0000000000000000000' }, paymentReference: 'RF0012345678', paymentReferenceType: 'SCOR',
  source: 'owner_supplied', ibanChecksumValid: true, ownershipVerified: false, qrAmountCents: invoice.totalCents, qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M1 1h98v98H1z"/></svg>' };
const actions = { onCheckout() {}, onDownload() {}, onRequestCode() {}, onVerifyCode() {}, onRetry() {},onInstructions(){} };
const render = props => renderToStaticMarkup(React.createElement(InvoicePaymentPage, { invoice, state: 'ready', locale: 'de', policy, paymentDetails: details, ...actions, ...props }));

test('an invoice locator alone never renders invoice, address or bank facts before email proof', () => {
  for (const state of ['loading', 'verify_email', 'expired', 'void', 'error']) {
    const html = render({ state, maskedEmail: 'a***@example.test' });
    assert.doesNotMatch(html, /R-2026-0042|990|Hidden Street|8004|Private Customer|Private Bank Holder|CH000|RF001|data:image/);
    assert.doesNotMatch(html, /TWINT|Payrexx|Jetzt bezahlen/);
    assert.match(html, /tel:\+41774505705/);
    assert.match(html, /https:\/\/wa.me\/41774505705/);
  }
  const challenge = render({ state: 'verify_email', codeSent: true, maskedEmail: 'a***@example.test' });
  assert.doesNotMatch(challenge, /a\*\*\*@example.test/);
  assert.doesNotMatch(render({ state: 'verify_email', maskedEmail: 'full-private-address@example.test' }), /full-private-address@example.test/);
  assert.match(challenge, /autocomplete="one-time-code"/i);
  assert.match(challenge, /inputMode="numeric"/);
  assert.match(challenge, /pattern="\[0-9\]\{6\}"/);
  assert.match(challenge, /<button[^>]+type="submit"[^>]+disabled/);
});

test('an account-owned invoice offers sign-in without a guest-code path in all six languages',()=>{
 for(const locale of locales){
  const html=render({locale,state:'verify_email',requiresAccount:true,codeSent:true,signInHref:`/${locale}/login?returnTo=${encodeURIComponent('/'+locale+'/zahlung/'+'a1'.repeat(100))}`,maskedEmail:'private@example.test'});
  assert.ok(html.includes(paymentPageText(locale,'accountVerify')));assert.ok(html.includes(paymentPageText(locale,'signIn')));
  assert.doesNotMatch(html,/one-time-code|private@example.test|R-2026-0042|Hidden Street|name="code"/);
  assert.ok(!html.includes(paymentPageText(locale,'sendCode')));
 }
});

test('authorized invoice shows exact server facts and all six runtime brands in all languages', () => {
  for (const locale of locales) {
    const html = render({ locale });
    assert.match(html, new RegExp('lang="' + locale + '"'));
    assert.ok(html.includes(paymentPageText(locale, 'pay')));
    assert.ok(html.includes(paymentPageText(locale, 'due')));
    assert.ok(html.includes(paymentPageText(locale, 'download')));
    assert.ok(html.includes('Service ' + locale));
    assert.equal((html.match(/\/payment-brands\//g) || []).length, 6);
    assert.match(html, /R-2026-0042/);
    assert.match(html, /Hidden Street 15, 8004 Zürich/);
    assert.match(html, /15[./]12[./]2026(?:,|\s|<!-- -->)*\s*10:00/);
    assert.ok(html.includes(paymentPageText(locale,'instructionsOpen')));
    assert.doesNotMatch(html,/Private Bank Holder|CH0000000000000000000|RF0012345678/);
    const issued=render({locale,state:'instructions_issued'});
    assert.match(issued, /Private Bank Holder/);
    assert.match(issued, /CH0000000000000000000/);
    assert.match(issued, /RF0012345678/);
    assert.equal((issued.match(/class="ip-copy"/g) || []).length, 3);
    assert.ok(issued.includes(paymentPageText(locale,'instructionsHint')));
    assert.doesNotMatch(issued,/ip-primary ip-pay/);
    assert.doesNotMatch(html, /TEST|vivid-kite|firebaseapp/);
  }
});

test('checkout uses current authoritative readiness; missing bank facts do not hide an eligible online payment', () => {
  assert.match(render({ paymentDetails: null }), /class="ip-button ip-primary ip-pay"/);
  for (const props of [{ policy: undefined }, { policy: { ...policy, paymentReady: false } }, { policy: { ...policy, onlineCheckoutOffered: false } }, { invoice: { ...invoice, canCheckout: false } }, { onCheckout: undefined }]) {
    const html = render(props);
    assert.doesNotMatch(html, /ip-primary ip-pay/);
    assert.match(html, /Online-Zahlung ist gerade nicht verfügbar/);
  }
  assert.match(render({ invoice: { ...invoice, status: 'overdue', serviceDate: '2026-01-01T09:00:00Z' } }), /ip-primary ip-pay/);
});

test('paid return alone cannot display a successful payment or a receipt', () => {
  for (const props of [{ state: 'paid' }, { state: 'paid', invoice: { ...invoice, status: 'paid', receiptReady: true } }, { state: 'paid', invoice: { ...invoice, status: 'paid', receiptReady: true, paymentProof: { transactionId: 'verified-A', amountCents: 1 } } }]) {
    const html = render(props);
    assert.ok(html.includes(paymentPageText('de','checking')));
    assert.doesNotMatch(html, /Danke!|Quittung herunterladen|ip-primary ip-pay|Private Bank Holder|data:image/);
  }
  const paid = { ...invoice, status: 'paid', receiptReady: true, canCheckout: false, paymentProof: { transactionId: 'verified-A', amountCents: invoice.totalCents, verifiedAt: '2026-12-06T18:00:00Z' } };
  const html = render({ state: 'paid', invoice: paid });
  assert.match(html, /Danke! Ihre Zahlung ist eingegangen/);
  assert.match(html, /Quittung herunterladen/);
  assert.doesNotMatch(html, /ip-primary ip-pay|Private Bank Holder|data:image/);
});

test('checking never offers a second payment; failed payment can be retried without claiming paid', () => {
  const checking = render({ state: 'checking' });
  assert.match(checking, /Bitte bezahlen Sie nicht erneut/);
  assert.doesNotMatch(checking, /ip-primary ip-pay|Private Bank Holder/);
  const failed = render({ state: 'failed' });
  assert.match(failed, /Zahlung nicht abgeschlossen/);
  assert.match(failed, /ip-primary ip-pay/);
  assert.doesNotMatch(failed, /Danke!/);
});

test('verified partial and full refunds show the actual refund and net amounts with an authorized receipt in every language', () => {
  const paymentProof = { transactionId: 'verified-A', amountCents: invoice.totalCents, verifiedAt: '2026-12-06T18:00:00Z' };
  for (const locale of locales) for (const [status, refundedCents, label] of [['partially_refunded', 30000, 'partiallyRefunded'], ['refunded', 99000, 'refunded']]) {
    const html = render({ locale, state: 'paid', invoice: { ...invoice, status, refundedCents, paymentProof, receiptReady: true, canCheckout: false } });
    assert.ok(html.includes(paymentPageText(locale, label)));
    assert.ok(html.includes(paymentPageText(locale, 'receivedAmount')));
    assert.ok(html.includes(paymentPageText(locale, 'refundedAmount')));
    assert.ok(html.includes(paymentPageText(locale, 'netPaid')));
    assert.ok(html.includes(paymentPageText(locale, 'receipt')));
    const money = cents => new Intl.NumberFormat({ de: 'de-CH', en: 'en-GB', es: 'es-ES', pt: 'pt-PT', it: 'it-CH', fr: 'fr-CH' }[locale], { style: 'currency', currency: 'CHF', currencyDisplay: 'code' }).format(cents / 100);
    for (const cents of [invoice.totalCents, refundedCents, invoice.totalCents - refundedCents]) assert.ok(html.includes(money(cents)));
    assert.ok(!html.includes(paymentPageText(locale, 'paid')));
    assert.ok(!html.includes(paymentPageText(locale, 'checking')));
    assert.doesNotMatch(html, /ip-primary ip-pay|Private Bank Holder|data:image/);
  }
  const withoutReceipt = render({ state: 'paid', invoice: { ...invoice, status: 'refunded', refundedCents: invoice.totalCents, paymentProof, receiptReady: false } });
  assert.match(withoutReceipt, /vollständig erstattet/);
  assert.doesNotMatch(withoutReceipt, /Quittung herunterladen/);
});

test('unproven or inconsistent refund data never claims settled refunds or exposes a receipt or payment action', () => {
  const validProof = { transactionId: 'verified-A', amountCents: invoice.totalCents, verifiedAt: '2026-12-06T18:00:00Z' };
  for (const changes of [
    { status: 'refunded', refundedCents: invoice.totalCents },
    { status: 'partially_refunded', refundedCents: 30000 },
    { status: 'refunded', refundedCents: invoice.totalCents, paymentProof: { ...validProof, amountCents: 1 } },
    { status: 'refunded', refundedCents: 30000, paymentProof: validProof },
    { status: 'partially_refunded', refundedCents: invoice.totalCents, paymentProof: validProof },
    { status: 'partially_refunded', refundedCents: 0, paymentProof: validProof },
    { status: 'refunded', refundedCents: invoice.totalCents + 1, paymentProof: validProof },
    { status: 'partially_refunded', refundedCents: -1, paymentProof: validProof },
    { status: 'paid', refundedCents: 30000, paymentProof: validProof },
    { status: 'refunded', refundedCents: invoice.totalCents, paymentProof: validProof, payment: { id: 'conflicting-proof', amountCents: 1 } },
  ]) {
    const html = render({ state: 'paid', invoice: { ...invoice, ...changes, receiptReady: true } });
    assert.ok(html.includes(paymentPageText('de','checking')));
    assert.doesNotMatch(html, /Ihre Zahlung wurde|Danke!|Quittung herunterladen|ip-primary ip-pay|Private Bank Holder|data:image/);
  }
});

test('stale bank snapshots and unsafe QR content are never displayed; exact NON routing message is preserved', () => {
  for (const changed of [{ invoiceId: 'invoice-B' }, { number: 'R-2026-9999' }, { test: true }, { totalCents: 1 }, { dueAt: '2026-12-25T09:00:00Z' }]) {
    assert.doesNotMatch(render({ state:'instructions_issued',paymentDetails: { ...details, ...changed } }), /Private Bank Holder|CH000|RF001|data:image/);
  }
  for (const qrSvg of ['<svg onload="alert(1)"></svg>', '<svg><image href="https://bad.example/track"/></svg>', '<svg><foreignObject>bad</foreignObject></svg>']) {
    assert.doesNotMatch(render({ state:'instructions_issued',paymentDetails: { ...details, qrSvg } }), /data:image/);
  }
  const html = render({ state:'instructions_issued',paymentDetails: { ...details, paymentReferenceType: 'NON', paymentReference: '', paymentMessage: '  EXACT ROUTING 42  ' } });
  assert.match(html, /  EXACT ROUTING 42  /);
  assert.doesNotMatch(html, /RF0012345678/);
});

test('busy state disables checkout and public errors are escaped rather than injected', () => {
  const html = render({ busy: true, error: '<script>private</script>' });
  assert.match(html, /ip-primary ip-pay" disabled/);
  assert.match(html, /&lt;script&gt;private&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /aria-busy="true"/);
});

test('all six languages distinguish issued instructions from receipt and preserve context in a separate WhatsApp tab',()=>{
 for(const locale of locales){
  const html=render({locale,state:'instructions_issued'});
  assert.ok(html.includes(paymentPageText(locale,'instructionsIssued')));assert.ok(html.includes(paymentPageText(locale,'instructionsHint')));
  assert.ok(!html.includes(paymentPageText(locale,'paid')));assert.doesNotMatch(html,/ip-primary ip-pay/);
  assert.match(html,/dateTime="2026-12-15T09:00:00Z"/);
  assert.ok(html.includes('href="https://wa.me/41774505705?text='));assert.ok(html.includes('R-2026-0042'));
  assert.match(html,/target="_blank" rel="noopener noreferrer">WhatsApp/);
 }
});

test('confirmed cancellation, handover and first visit facts are visible before checkout; empty proof adds no claims',()=>{
 for(const locale of locales){
  const summary={version:1,currentTerms:true,firstVisit:true,cancellation:{freeUntil:'2026-12-15T09:00:00Z',freeWindowEnded:true},handover:{at:'2026-12-18T10:00:00Z',cleaningEndsAt:'2026-12-17T15:00:00Z',withinGuaranteeWindow:true}};
  const html=render({locale,summary});
  for(const key of ['firstVisit','freeCancellationUntil','freeCancellationEnded','krakenCancellation','handover','guaranteeVerified','guaranteeHelp'])assert.ok(html.includes(paymentPageText(locale,key)),locale+':'+key);
  assert.ok(html.indexOf(paymentPageText(locale,'krakenCancellation'))<html.indexOf('ip-primary ip-pay'));
  assert.match(html,/#agb-7/);assert.match(html,/#agb-9/);assert.doesNotMatch(html,/MyMaid|versichert|insured|certified/);
  const empty=render({locale,summary:undefined});
  assert.ok(!empty.includes(paymentPageText(locale,'firstVisit')));assert.ok(!empty.includes(paymentPageText(locale,'guaranteeVerified')));
 }
});

test('untrusted sign-in URLs never become clickable and the saved inclusion snapshot keeps its original language',()=>{
 for(const signInHref of ['https://attacker.example/login','//attacker.example/login','/login?returnTo=https://attacker.example','javascript:alert(1)']){
  assert.doesNotMatch(render({state:'verify_email',requiresAccount:true,signInHref}),/href="(?:https:\/\/attacker|\/\/attacker|javascript:)|ip-button ip-primary/);
 }
 const html=render({locale:'es',summary:{version:1,includedScope:{version:'kraken-eot-included-2026-12-09-v1',language:'de',items:['One agreed task','Two agreed tasks','Three agreed tasks','Four agreed tasks'],standardWindow:'Frozen standard-window definition'}}});
 assert.match(html,/class="ip-details ip-scope" lang="de"/);assert.match(html,/Frozen standard-window definition/);
});
