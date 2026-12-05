import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { prepareInvoiceTestIssueIntent, assertInvoiceTestIntentCompatible } from '../server/invoice-test-bridge.ts';
import { createConfirmedTestBookingFixture } from '../reference/invoices-test-review/booking-fixture.ts';
import { calculatePrice, defaultSelection, PRICING_VERSION } from '../src/booking/pricing.ts';
import { createBookingService, BOOKING_TERMS_VERSION } from '../server/booking.ts';
import { InvoiceService } from '../integrations/invoices-test/server/service.js';
import { MemoryInvoiceRepository } from '../integrations/invoices-test/server/repository.js';

const clone = <T>(value: T): T => structuredClone(value);
const owner = { uid: 'TEST-local-owner', role: 'owner' as const };
function invoiceService() {
  const repository = new MemoryInvoiceRepository({ testOnly: true });
  const service = new InvoiceService(repository, { mode: 'TEST', now: () => new Date('2026-11-29T10:00:00.000Z'),
    webhookSigningKey: 'local-only-not-a-provider-signing-key', payrexxInstance: 'local-test', returnOrigin: 'https://invoice-test.example.invalid' });
  return { service, repository };
}

test('real TEST booking request and confirmation produce a detached, immutable unpaid invoice intent', async () => {
  const { record, requested } = await createConfirmedTestBookingFixture({ locale: 'es' });
  assert.throws(() => prepareInvoiceTestIssueIntent(requested), { code: 'INVOICE_TEST_INVALID_BOOKING' });
  const before = clone(record), intent = prepareInvoiceTestIssueIntent(record);
  assert.equal(intent.snapshot.id, record.bookingId); assert.equal(intent.snapshot.totalCents, record.payment.totalDueCents);
  assert.equal(intent.snapshot.serviceDate, '2026-12-10T09:00:00.000Z'); assert.equal(intent.snapshot.dueAt, record.payment.paymentDueAt);
  assert.equal(intent.snapshot.locale, 'es'); assert.equal(intent.snapshot.status, 'confirmed');
  assert.equal(intent.snapshot.customerId, `guest:${createHash('sha256').update(JSON.stringify(record.customer.email)).digest('hex').slice(0, 24)}`);
  assert.deepEqual(intent.source.sourceLines, record.quote.lines);
  assert.equal(intent.source.addressStructured, false); assert.equal(intent.snapshot.customer.street, 'Testweg 1');
  assert.equal(intent.snapshot.customer.houseNumber, ''); assert.deepEqual(record, before);
  record.customer.address = 'Changed after the agreement'; record.quote.lines[0].totalCents = 1;
  assert.equal(intent.snapshot.customer.street, 'Testweg 1'); assert.notEqual(intent.source.sourceLines[0].totalCents, 1);
  assert.equal(Object.isFrozen(intent), true); assert.equal(Object.isFrozen(intent.snapshot.lines[0].description), true);
  assert.throws(() => { intent.snapshot.lines[0].totalCents = 1; }, TypeError);
});

test('a real confirmed TEST snapshot issues once in the module despite concurrent retries and a later technical revision', async () => {
  const { record } = await createConfirmedTestBookingFixture();
  const intent = prepareInvoiceTestIssueIntent(record), f = invoiceService();
  const [first, second] = await Promise.all([f.service.issueForConfirmedBooking(owner, clone(intent.snapshot)), f.service.issueForConfirmedBooking(owner, clone(intent.snapshot))]);
  assert.equal(first.id, second.id); assert.equal(first.test, true); assert.equal(first.status, 'open');
  const changed = { ...record, revision: record.revision + 3, email: { receipt: 'not-sent-in-local-test' } };
  const replay = prepareInvoiceTestIssueIntent(changed, JSON.parse(JSON.stringify(intent)));
  assert.deepEqual(replay, intent); assert.equal(replay.snapshot.revision, record.revision);
  assertInvoiceTestIntentCompatible(replay, changed);
  const last = await f.service.issueForConfirmedBooking(owner, clone(replay.snapshot));
  assert.equal(last.id, first.id); assert.equal((await f.service.list(owner)).length, 1);
  assert.equal((await f.repository.list('outbox')).length, 1);
});

test('overdue QA uses the actual deadline computed at an earlier real TEST confirmation, without editing dates afterwards', async () => {
  const confirmedAt = Date.parse('2026-11-19T10:00:00.000Z');
  const { record } = await createConfirmedTestBookingFixture({ now: confirmedAt, requestedDate: '2026-11-30', locale: 'es' });
  assert.equal(record.confirmedAt, confirmedAt);
  assert.equal(record.payment.paymentDueAt, '2026-11-28T09:00:00.000Z');
  const intent = prepareInvoiceTestIssueIntent(record);
  assert.equal(intent.snapshot.serviceDate, '2026-11-30T09:00:00.000Z');
  assert.equal(intent.snapshot.dueAt, record.payment.paymentDueAt);
  const { service } = invoiceService(); const invoice = await service.issueForConfirmedBooking(owner, clone(intent.snapshot));
  assert.equal(invoice.status, 'overdue'); assert.equal(invoice.dueAt, '2026-11-28T09:00:00.000Z');
});

test('LIVE, conflicting test flags, nested TEST-looking data and browser/dashboard DTOs cannot become TEST bookings', async () => {
  const { record } = await createConfirmedTestBookingFixture();
  for (const bad of [null, [], {}, { ...record, mode: 'live', isTest: true }, { ...record, mode: 'LIVE', isTest: true },
    { ...record, mode: undefined, isTest: false, dashboard: { isTest: true } }, { id: record.bookingId, isTest: true, confirmedStart: '2026-12-10', paymentStatus: 'paid' }]) {
    assert.throws(() => prepareInvoiceTestIssueIntent(bad));
  }
  assert.equal(prepareInvoiceTestIssueIntent({ ...record, mode: undefined, isTest: true }).test, true);
});

test('only effectively accepted current full-prepayment confirmations qualify', async () => {
  const { record } = await createConfirmedTestBookingFixture();
  for (const status of ['awaiting_confirmation', 'requested', 'date_proposed', 'cancelled', 'completed', 'in_progress']) {
    assert.throws(() => prepareInvoiceTestIssueIntent({ ...record, status }), { code: 'INVOICE_TEST_CONFIRMED_BOOKING_REQUIRED' });
  }
  for (const bad of [{ ...record, scheduling: { ...record.scheduling, status: 'requested' } },
    { ...record, dashboard: { version: 1, requiresCustomerAcceptance: true } },
    { ...record, dashboard: { version: 1, requiresCustomerAcceptance: false, proposal: { totalCents: 1 } } }]) {
    assert.throws(() => prepareInvoiceTestIssueIntent(bad), { code: 'INVOICE_TEST_CONFIRMED_BOOKING_REQUIRED' });
  }
  for (const bad of [{ ...record, termsVersion: 'kraken-agb-2026-11-26-v2' },
    { ...record, payment: { ...record.payment, model: 'deposit' } },
    { ...record, termsAcceptance: { ...record.termsAcceptance, documentSha256: '0'.repeat(64) } },
    { ...record, termsAcceptance: undefined }]) assert.throws(() => prepareInvoiceTestIssueIntent(bad), { code: 'INVOICE_TEST_CURRENT_TERMS_REQUIRED' });
});

test('amount, line, deadline and unapproved scope mismatches fail without using a new price calculation', async () => {
  const { record } = await createConfirmedTestBookingFixture();
  const mutations: ((row: any) => void)[] = [
    row => { row.payment.totalDueCents += 1; }, row => { row.payment.amountDueNowCents += 1; },
    row => { row.payment.outstandingCents -= 1; }, row => { row.quote.totalPayableCents += 1; },
    row => { row.quote.lines[0].totalCents += 1; }, row => { row.quote.vatCents = 1; },
    row => { row.quote.manualReviewReasons = [{ code: 'review-required' }]; }, row => { row.quote.priceType = 'from'; },
    row => { row.payment.paymentDueAt = '2026-12-11T09:00:00.000Z'; },
    row => { row.payment.checkoutAvailableUntil = '2026-12-09T09:00:00.000Z'; },
    row => { row.scheduling.date = '2026-02-30'; }, row => { row.payment.totalDueCents = Number.MAX_SAFE_INTEGER; },
  ];
  for (const mutate of mutations) { const changed = clone(record); mutate(changed); assert.throws(() => prepareInvoiceTestIssueIntent(changed)); }
  // An already-confirmed historic tariff remains its stored value. The bridge
  // has no access to caller pricing options and never recomputes today's tariff.
  const saved = clone(record); saved.quote.pricingVersion = 'stored-confirmed-fixture-tariff';
  saved.quote.lines = [{ id: 'reviewed-custom-line', label: 'Persisted approved line', labelKey: 'reviewedCustom', quantity: 1, unit: 'package', unitPriceCents: 12345, totalCents: 12345 }];
  Object.assign(saved.quote, { subtotalCents: 12345, totalCents: 12345, totalPayableCents: 12345 });
  Object.assign(saved.payment, { totalDueCents: 12345, amountDueNowCents: 12345, initialChargeCents: 12345, outstandingCents: 12345 });
  assert.equal(prepareInvoiceTestIssueIntent(saved).snapshot.totalCents, 12345);
});

test('a real multiline written offer keeps its exact paragraphs and tabs through approval, confirmation and invoice issuance', async () => {
  const records = new Map<string, any>();
  const mutate = async (id: string, work: (value: any) => any) => {
    const next = work(clone(records.get(id))); records.set(id, clone(next)); return clone(next);
  };
  const store: any = { get: async (id: string) => clone(records.get(id)), mutate, mutateWithMail: mutate,
    create: async (_key: string, _fingerprint: string, record: any) => { records.set(record.bookingId, clone(record)); return clone(record); } };
  const service = createBookingService({ store, mode: 'test', origin: 'https://invoice-test.example.invalid',
    tokenSecret: 'local-written-offer-fixture-no-production-secret', clock: () => Date.parse('2026-11-29T10:00:00.000Z') });
  const selection = { ...defaultSelection('moving'), mode: 'fixed' as const, rooms: 3.5, distanceKm: 10 };
  const created = await service.create({ selection, pricingVersion: PRICING_VERSION, acceptedTotalCents: calculatePrice(selection).totalCents,
    termsAccepted: true, termsVersion: BOOKING_TERMS_VERSION, language: 'es',
    customer: { name: 'TEST Customer', email: 'offer-qa@example.test', phone: '+41770000000', address: 'Testweg 1', postalCode: '8203', city: 'Schaffhausen' },
    requestedDate: '2026-12-10', requestedTime: '10:00', idempotencyKey: 'local_multiline_approved_offer_123' });
  const scopeNotes = 'Primera línea del alcance aprobado.\n\tDetalle de muebles y acceso.\r\nSegunda parte del servicio.';
  await service.approveManualQuote(created.bookingId, { operatorId: owner.uid, expectedRevision: records.get(created.bookingId).revision,
    totalCents: 200000, scopeNotes, scopeLanguage: 'es' });
  await service.confirmAppointment(created.bookingId, { operatorId: owner.uid, expectedRevision: records.get(created.bookingId).revision });
  const confirmed = records.get(created.bookingId), intent = prepareInvoiceTestIssueIntent(confirmed);
  assert.equal(confirmed.status, 'confirmed'); assert.equal(intent.source.sourceLines[0].label, scopeNotes);
  assert.equal(intent.snapshot.lines[0].description.es, scopeNotes);
  const invoice = await invoiceService().service.issueForConfirmedBooking(owner, clone(intent.snapshot));
  assert.equal(invoice.lines[0].description.es, scopeNotes); assert.equal(invoice.totalCents, 200000);
  for (const label of ['Bad\u0000description', 'Bad\u000bdescription', 'Bad\u001bdescription', 'Bad\u007fdescription', 'x'.repeat(2001)]) {
    const bad = clone(confirmed); bad.quote.lines[0].label = label;
    assert.throws(() => prepareInvoiceTestIssueIntent(bad), { code: 'INVOICE_TEST_INVALID_LINES' });
  }
  const invalidId = clone(confirmed); invalidId.quote.lines[0].id += '\n';
  assert.throws(() => prepareInvoiceTestIssueIntent(invalidId), { code: 'INVOICE_TEST_INVALID_LINES' });
});

test('unprojected checkout, captured funds, refunds and work settlement cannot create a false open demand', async () => {
  const { record } = await createConfirmedTestBookingFixture();
  for (const bad of [{ ...record, checkout: { status: 'creating' } }, { ...record, checkout: { status: 'unknown' } },
    { ...record, payment: { ...record.payment, status: 'test_paid', amountPaidCents: record.payment.totalDueCents } },
    { ...record, payment: { ...record.payment, refundedCents: 1 } }, { ...record, workSettlement: {} },
    { ...record, payment: { ...record.payment, extraPayment: { status: 'pending' } } }]) {
    assert.throws(() => prepareInvoiceTestIssueIntent(bad), { code: 'INVOICE_TEST_PAYMENT_PROJECTION_REQUIRED' });
  }
});

test('an explicit monthly period scales the saved per-visit lines and rejects missing or inconsistent visits', async () => {
  const { record } = await createConfirmedTestBookingFixture({ selection: { ...defaultSelection('regular'), hours: 4 },
    billingPeriod: { start: '2026-12-01', end: '2026-12-31', visits: 5 } });
  const intent = prepareInvoiceTestIssueIntent(record);
  assert.equal(intent.source.lineMultiplier, 5); assert.equal(intent.source.billingPeriod?.visits, 5);
  assert.equal(intent.snapshot.totalCents, 80000); assert.equal(intent.snapshot.lines[0].quantity, record.quote.lines[0].quantity * 5);
  assert.equal(intent.snapshot.lines[0].unitCents, record.quote.lines[0].unitPriceCents);
  assert.deepEqual(intent.source.sourceLines, record.quote.lines);
  for (const patch of [undefined, { ...record.payment.billingPeriod, visits: 0 }, { ...record.payment.billingPeriod, visits: 4 },
    { ...record.payment.billingPeriod, end: '2027-01-01' }]) {
    assert.throws(() => prepareInvoiceTestIssueIntent({ ...record, payment: { ...record.payment, billingPeriod: patch } }), { code: 'INVOICE_TEST_INVALID_BILLING_PERIOD' });
  }
  const f = invoiceService(); assert.equal((await f.service.issueForConfirmedBooking(owner, clone(intent.snapshot))).totalCents, 80000);
});

test('a persisted combined-move discount retains its negative unit/total and still issues the exact positive full amount', async () => {
  const cleaning = { ...defaultSelection('endOfTenancy'), rooms: 1.5, areaM2: 40 };
  const selection = { ...defaultSelection('moving'), mode: 'fixed' as const, rooms: 1.5, distanceKm: 5, sameAddress: true, cleaning };
  const { record } = await createConfirmedTestBookingFixture({ selection });
  const intent = prepareInvoiceTestIssueIntent(record), discount = record.quote.lines.find((line: any) => line.id === 'moving-combo');
  assert.ok(discount.totalCents < 0);
  const index = intent.source.sourceLines.findIndex(line => line.id === 'moving-combo');
  assert.equal(intent.snapshot.lines[index].unitCents, discount.unitPriceCents); assert.equal(intent.snapshot.lines[index].quantity, discount.quantity);
  assert.equal(intent.snapshot.lines[index].totalCents, discount.totalCents);
  const f = invoiceService(); const invoice = await f.service.issueForConfirmedBooking(owner, clone(intent.snapshot));
  assert.equal(invoice.totalCents, record.payment.totalDueCents); assert.equal(invoice.lines[index].totalCents, discount.totalCents);
});

test('dashboard snapshots bind the exact UID and structured address while saved communication language wins later raw changes', async () => {
  const { record } = await createConfirmedTestBookingFixture({ locale: 'pt' });
  Object.assign(record, { ownerUid: 'TEST-customer-a', language: 'de', dashboard: { version: 1, locale: 'pt', requiresCustomerAcceptance: false, proposal: null,
    confirmedPrice: { totalCents: record.payment.totalDueCents, currency: 'CHF', pricingVersion: record.quote.pricingVersion },
    propertySnapshot: { street: 'Testweg', number: '1', postalCode: '8203', city: 'Schaffhausen' } } });
  const intent = prepareInvoiceTestIssueIntent(record);
  assert.equal(intent.snapshot.customerId, 'TEST-customer-a'); assert.equal(intent.snapshot.locale, 'pt');
  assert.equal(intent.snapshot.serviceAddress.street, 'Testweg'); assert.equal(intent.snapshot.serviceAddress.houseNumber, '1');
  assert.equal(intent.source.addressStructured, true);
  const changed = clone(record); changed.dashboard.propertySnapshot.city = 'Other';
  assert.throws(() => prepareInvoiceTestIssueIntent(changed), { code: 'INVOICE_TEST_INCOMPLETE_ADDRESS' });
  delete changed.languageSnapshot; assert.throws(() => prepareInvoiceTestIssueIntent(changed), { code: 'INVOICE_TEST_LANGUAGE_SNAPSHOT_REQUIRED' });
});

test('a persisted intention detects alteration and commercial revision changes while retaining its original frozen revision for retries', async () => {
  const { record } = await createConfirmedTestBookingFixture(); const intent = prepareInvoiceTestIssueIntent(record);
  const changed = clone(record); changed.revision++; changed.customer.name = 'Different commercial snapshot';
  assert.throws(() => prepareInvoiceTestIssueIntent(changed, intent), { code: 'INVOICE_TEST_AGREEMENT_CHANGED' });
  assert.throws(() => assertInvoiceTestIntentCompatible(intent, { ...record, revision: record.revision - 1 }), { code: 'INVOICE_TEST_AGREEMENT_CHANGED' });
  const corrupt = clone(intent); corrupt.snapshot.totalCents++;
  assert.throws(() => assertInvoiceTestIntentCompatible(corrupt, record), { code: 'INVOICE_TEST_CORRUPT_INTENT' });
  const renamed = { ...clone(intent), idempotencyKey: 'new-key' };
  assert.throws(() => assertInvoiceTestIntentCompatible(renamed, record), { code: 'INVOICE_TEST_CORRUPT_INTENT' });
});

test('all six persisted locale snapshots survive the bridge and module without any provider or recipient lookup', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() => { throw new Error('No network allowed in invoice bridge fixtures'); }) as typeof fetch;
  try {
    for (const locale of ['de', 'en', 'es', 'pt', 'it', 'fr'] as const) {
      const { record } = await createConfirmedTestBookingFixture({ locale }); const intent = prepareInvoiceTestIssueIntent(record);
      assert.equal(intent.snapshot.locale, locale);
      for (const line of intent.snapshot.lines) for (const language of ['de', 'en', 'es', 'pt', 'it', 'fr'] as const) assert.ok(line.description[language].trim());
      const f = invoiceService(); const invoice = await f.service.issueForConfirmedBooking(owner, clone(intent.snapshot));
      assert.equal(invoice.locale, locale); assert.equal(invoice.test, true); assert.equal((await f.repository.list('outbox')).length, 1);
    }
  } finally { globalThis.fetch = originalFetch; }
});
