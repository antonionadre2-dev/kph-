import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirestoreBookingInvoiceStore, BOOKING_INVOICE_COLLECTIONS as C } from '../server/booking-invoice-store.ts';
import { createBookingInvoicesService } from '../server/booking-invoices.ts';
import type { DashboardActor } from '../server/dashboard-service.ts';
import { createConfirmedTestBookingFixture } from '../reference/invoices-test-review/booking-fixture.ts';
import { defaultSelection } from '../src/booking/pricing.ts';
import { createBookingService } from '../server/booking.ts';
import { createFirestoreBookingStore } from '../server/booking-store.ts';
import { createBookingInvoiceDocuments, createFirestoreBookingInvoiceArchive } from '../server/booking-invoice-documents.ts';
import { syntheticBookingBankConfiguration } from './helpers/booking-bank-fixture.ts';
import type { BookingBankConfiguration } from '../src/invoicing/types.ts';
import type { Locale } from '../integrations/invoices-test/shared/invoice';
import { createBookingInvoiceLifecycle } from '../server/booking-invoice-lifecycle.ts';
import { createResendEmailAdapter } from '../server/booking-email.ts';
import { notificationForBooking } from '../server/customer-notifications.ts';
import { digest } from '../server/booking-store.ts';
import { termsMetadata } from '../src/legal/terms-registry.ts';

const clone = <T>(value: T): T => structuredClone(value);
const initial = Date.parse('2026-11-29T10:00:00.000Z');
const admin: DashboardActor = { uid: 'staffA', email: 'staff@example.test', name: 'TEST staff', admin: true, verified: true };
const alice: DashboardActor = { uid: 'customerA', email: 'same@example.test', name: 'A', admin: false, verified: true };
const bob: DashboardActor = { ...alice, uid: 'customerB' };
/** Serialized transactions exercise the actual Firestore adapter, not a substitute
 * invoice repository. All documents/providers are isolated in memory. */
function database() {
  const values = new Map<string, any>(); let tail = Promise.resolve();
  const snap = (key: string) => ({ id: key.slice(key.indexOf('/') + 1), exists: values.has(key), data: () => clone(values.get(key)), ref: { key } });
  const query = (name: string, filters: any[] = [], bound = 10000): any => ({
    doc: (id: string) => ({ key: name + '/' + id, get: async () => snap(name + '/' + id) }),
    where: (key: string, op: string, value: any) => query(name, [...filters, [key, op, value]], bound), limit: (max: number) => query(name, filters, max),
    get: async () => ({ docs: [...values.keys()].filter(key => key.startsWith(name + '/')).map(snap).filter(row => filters.every(([key, op, value]) => {
      const actual = key.split('.').reduce((current, field) => current?.[field], row.data()); return op === 'in' ? value.includes(actual) : actual === value;
    })).slice(0, bound) }),
  });
  const db: any = { collection: (name: string) => query(name), runTransaction: (work: any) => {
    const pending = tail.then(async () => { const writes: any[] = []; const result = await work({
      get: async (ref: any) => ref.key ? snap(ref.key) : ref.get(),
      create: (ref: any, value: any) => writes.push(() => { assert.equal(values.has(ref.key), false); values.set(ref.key, clone(value)); }),
      set: (ref: any, value: any) => writes.push(() => values.set(ref.key, clone(value))),
      update: (ref: any, value: any) => writes.push(() => values.set(ref.key, { ...values.get(ref.key), ...clone(value) })),
    }); writes.forEach(write => write()); return result; }); tail = pending.catch(() => {}); return pending;
  } };
  return { db, values };
}
async function fixture(bankConfiguration?: BookingBankConfiguration | null, locale:Locale='es') {
  const data = database(), store = createFirestoreBookingInvoiceStore(data.db);
  const service = createBookingInvoicesService({ store, mode: 'live', clock: () => initial, bookingService: { canCheckout: () => true }, bankConfiguration });
  const made = await createConfirmedTestBookingFixture({ locale });
  const record = { ...made.record, mode: 'live', ownerUid: alice.uid, invoiceDocumentPending: true };
  const set = (value = record) => data.values.set('kraken_bookings/' + value.bookingId, clone(value)); set();
  const current = () => clone(data.values.get('kraken_bookings/' + record.bookingId));
  return { ...data, store, service, record, set, current };
}

test('production issuance is transactional, numbered, explicit and idempotent without changing booking money or creating any transport', async () => {
  const f = await fixture(), before = f.current();
  assert.deepEqual(await f.service.list(alice), []);
  await assert.rejects(f.service.issue(alice, f.record.bookingId, f.record.revision), { code: 'FORBIDDEN' });
  const [first, retry] = await Promise.all([f.service.issue(admin, f.record.bookingId, f.record.revision), f.service.captureConfirmedBooking(f.record.bookingId, f.record.revision)]);
  assert.equal(first.id, 'R-2026-0001'); assert.equal(first.id, retry.id); assert.equal(first.test, false); assert.equal(first.canCheckout, true);
  assert.equal(first.totalCents, f.record.payment.totalDueCents); assert.equal(first.receiptReady, false);
  assert.deepEqual(f.current(), before); assert.equal(f.values.get(C.live.counters + '/2026').value, 1);
  assert.equal([...f.values.keys()].filter(key => key.startsWith('kraken_booking_outbox/')).length, 0);
  assert.equal((await f.service.list(alice)).length, 1);
  const source = await f.service.getDocumentSource(alice, first.id);
  assert.match(source.issuerSnapshot.companyName, /Gomes Mendes/); assert.equal(source.issuerSnapshot.uid, 'CHE-435.882.969');
  assert.equal('bank' in source, false); assert.equal('issuerSnapshot' in first, false);
});

test('persisted v3 invoice agreement preserves its original due date and receipt identity after current terms advance',async()=>{
  const f=await fixture(),version='kraken-agb-2026-11-28-v3',metadata=termsMetadata(version,f.record.termsAcceptance.language)!;
  f.record.termsVersion=version;f.record.termsAcceptance={...f.record.termsAcceptance,version,documentSha256:metadata.sha256,germanSha256:termsMetadata(version,'de')!.sha256,documentUrl:metadata.documentUrl,pdfUrl:metadata.pdfUrl};
  const originalDue=f.record.payment.paymentDueAt;f.set();
  const invoice=await f.service.issue(admin,f.record.bookingId,f.record.revision),before=f.current();
  assert.equal(invoice.dueAt,originalDue);assert.equal((await f.service.captureConfirmedBooking(f.record.bookingId,f.record.revision)).id,invoice.id);
  assert.deepEqual(f.current(),before);assert.equal((await f.service.list(admin)).find(row=>row.id===invoice.id)!.dueAt,originalDue);
});

test('new document branding is frozen privately and is never retrofitted onto a historical invoice retry', async () => {
  const f = await fixture(), invoice = await f.service.issue(admin, f.record.bookingId, f.record.revision);
  assert.equal((await f.service.getInternalDocumentSource(invoice.id)).brandingVersion, 2);
  assert.equal('brandingVersion' in invoice, false);
  const row = f.values.get(C.live.invoices + '/' + invoice.id); delete row.brandingVersion;
  assert.equal((await f.service.getInternalDocumentSource(invoice.id)).brandingVersion, undefined);
  assert.equal((await f.service.captureConfirmedBooking(f.record.bookingId, f.record.revision)).id, invoice.id);
  assert.equal((await f.service.getInternalDocumentSource(invoice.id)).brandingVersion, undefined);
  row.brandingVersion=1;
  await f.service.captureConfirmedBooking(f.record.bookingId,f.record.revision);
  assert.equal((await f.service.getInternalDocumentSource(invoice.id)).brandingVersion,1);
  const fresh = { ...f.current(), bookingId: 'new-frozen-brand-document' }; f.set(fresh);
  const next = await f.service.issue(admin, fresh.bookingId, fresh.revision);
  assert.equal((await f.service.getInternalDocumentSource(next.id)).brandingVersion, 2);
});

test('UID ownership never adopts equal-email or guest documents and verified staff scope stays server-owned', async () => {
  const f = await fixture(), invoice = await f.service.issue(admin, f.record.bookingId, f.record.revision);
  assert.deepEqual(await f.service.list(bob), []);
  await assert.rejects(f.service.get(bob, invoice.id), { code: 'INVOICE_NOT_FOUND' });
  await assert.rejects(f.service.getDocumentSource({ ...admin, verified: false }, invoice.id), { code: 'EMAIL_VERIFICATION_REQUIRED' });
  const guest = f.current(); delete guest.ownerUid; guest.bookingId = 'isolated-guest'; f.set(guest);
  await f.service.issue(admin, guest.bookingId, guest.revision);
  assert.equal((await f.service.list(admin)).length, 2); assert.equal((await f.service.list(alice)).length, 1);
  const transferred = f.current(); transferred.ownerUid = bob.uid; f.set(transferred);
  assert.deepEqual(await f.service.list(alice), []); await assert.rejects(f.service.get(alice, invoice.id), { code: 'INVOICE_NOT_FOUND' });
});

test('TEST and LIVE documents have isolated counters/namespaces and provider-mode mismatch disables checkout', async () => {
  const f = await fixture(); await f.service.issue(admin, f.record.bookingId, f.record.revision);
  const other = { ...f.current(), bookingId: 'isolated-test-booking', mode: 'test' }; f.set(other);
  const doc = await f.service.issue(admin, other.bookingId, other.revision);
  assert.equal(doc.id, 'TEST-R-2026-0001'); assert.equal(doc.test, true); assert.equal(doc.canCheckout, false);
  assert.equal(f.values.get(C.test.counters + '/2026').value, 1);
  const testService = createBookingInvoicesService({ store: f.store, mode: 'test', clock: () => initial, bookingService: { canCheckout: () => true } });
  assert.equal((await testService.get(alice, doc.id)).canCheckout, true);
  assert.equal((await testService.get(alice, 'R-2026-0001')).canCheckout, false);
  await assert.rejects(f.service.issue(admin, 'missing', 1), { code: 'BOOKING_NOT_FOUND' });
  const conflict = { ...f.current(), isTest: true }; f.set(conflict);
  await assert.rejects(f.service.captureConfirmedBooking(conflict.bookingId, conflict.revision), { code: 'INVOICE_INVALID_MODE' });
});

test('new verified payments and refunds are projections of canonical booking state, never browser or invoice-ledger writes', async () => {
  const f = await fixture(), invoice = await f.service.issue(admin, f.record.bookingId, f.record.revision);
  const paid = f.current(); paid.revision++; paid.lastVerifiedAt = initial + 1000;
  Object.assign(paid.payment, { status: 'paid', transactionId: '42', amountPaidCents: invoice.totalCents, outstandingCents: 0 }); f.set(paid);
  const read = await f.service.get(alice, invoice.id);
  assert.equal(read.status, 'paid'); assert.equal(read.canCheckout, false); assert.equal(read.receiptReady, true);
  assert.deepEqual(read.paymentProof, { transactionId: '42', amountCents: invoice.totalCents, verifiedAt: '2026-11-29T10:00:01.000Z' });
  assert.equal(read.payment, undefined); assert.equal(f.values.get(C.live.invoices + '/' + invoice.id).invoice.status, 'open');
  paid.payment.status = 'partially_refunded'; paid.payment.refundedCents = 1000; f.set(paid);
  assert.equal((await f.service.get(alice, invoice.id)).status, 'partially_refunded');
  paid.payment.status = 'refunded'; paid.payment.refundedCents = invoice.totalCents; f.set(paid);
  assert.equal((await f.service.get(alice, invoice.id)).status, 'refunded');
  paid.payment.refundedCents = 0; f.set(paid);
  const inconsistent = await f.service.get(alice, invoice.id);
  assert.equal(inconsistent.status, 'open'); assert.equal(inconsistent.receiptReady, false); assert.ok(inconsistent.paymentReviewCode);
});

test('paid-at-issuance freezes honest verification facts and never invents transaction time or payment method', async () => {
  const f = await fixture(), paid = f.current(); Object.assign(paid.payment, { status: 'paid', amountPaidCents: paid.payment.totalDueCents, transactionId: '88', outstandingCents: 0 });
  paid.lastVerifiedAt = initial - 1000; f.set(paid);
  const issued = await f.service.issue(admin, paid.bookingId, paid.revision), source = await f.service.getInternalDocumentSource(issued.id);
  assert.equal(issued.status, 'paid'); assert.equal(source.issuanceSnapshot?.status, 'paid');
  assert.equal(source.issuanceSnapshot?.paymentProof?.verifiedAt, '2026-11-29T09:59:59.000Z');
  paid.lastVerifiedAt = initial + 4000; f.set(paid);
  const later = await f.service.getInternalDocumentSource(issued.id);
  assert.equal(later.issuanceSnapshot?.paymentProof?.verifiedAt, source.issuanceSnapshot?.paymentProof?.verifiedAt);
  assert.equal(later.invoice.paymentProof?.verifiedAt, '2026-11-29T10:00:04.000Z');
  assert.equal(later.invoice.payment, undefined);
});

test('verified Payrexx method is projected without rewriting the issued invoice or inventing historical evidence',async()=>{
 const f=await fixture(),invoice=await f.service.issue(admin,f.current().bookingId,f.current().revision),paid=f.current();
 Object.assign(paid.payment,{status:'paid',transactionId:'42',amountPaidCents:invoice.totalCents,outstandingCents:0,paymentMethod:'twint'});f.set(paid);
 assert.equal((await f.service.get(alice,invoice.id)).paymentProof?.method,'twint');
 assert.equal(f.values.get(C.live.invoices+'/'+invoice.id).invoice.paymentProof,undefined);
 paid.payment.paymentMethod='unknown';f.set(paid);
 assert.equal((await f.service.get(alice,invoice.id)).paymentProof?.method,undefined);
});

test('pending proposals, changed amounts, disputes and ambiguous provider work cannot appear paid or start another checkout', async () => {
  const f = await fixture(), invoice = await f.service.issue(admin, f.record.bookingId, f.record.revision), base = f.current();
  for (const mutate of [
    (r: any) => { r.dashboard = { requiresCustomerAcceptance: true, proposal: {} }; },
    (r: any) => { r.checkout = { status: 'unknown' }; },
    (r: any) => { r.payment.status = 'disputed'; r.payment.amountPaidCents = invoice.totalCents; },
    (r: any) => { r.payment.status = 'paid'; r.payment.amountPaidCents = 1; r.payment.transactionId = '42'; },
    (r: any) => { r.payment.status = 'paid'; r.payment.amountPaidCents = invoice.totalCents; r.payment.transactionId = '99999999999999999999'; },
    (r: any) => { r.payment.status = 'test_paid'; r.payment.amountPaidCents = invoice.totalCents; r.payment.transactionId = '42'; },
    (r: any) => { r.payment.refunds = [{ status: 'unknown' }]; },
  ]) {
    const changed = clone(base); mutate(changed); f.set(changed); const read = await f.service.get(alice, invoice.id);
    assert.notEqual(read.status, 'paid'); assert.equal(read.canCheckout, false); assert.equal(read.receiptReady, false); assert.ok(read.paymentReviewCode);
  }
  const badAmount = clone(base); badAmount.payment.amountDueNowCents++; f.set(badAmount);
  assert.equal((await f.service.get(alice, invoice.id)).canCheckout, false);
});

test('a newly accepted unpaid agreement replaces the previous invoice while proposals and paid amendments are blocked', async () => {
  const f = await fixture(), first = await f.service.issue(admin, f.record.bookingId, f.record.revision), updated = f.current();
  updated.revision++; updated.customer.address = 'New agreed address 2'; f.set(updated);
  const next = await f.service.issue(admin, updated.bookingId, updated.revision);
  assert.equal(next.id, 'R-2026-0002'); assert.equal(next.previousInvoiceId, first.id);
  const old = await f.service.get(alice, first.id); assert.equal(old.status, 'void'); assert.equal(old.replacementInvoiceId, next.id);
  assert.equal((await f.service.getDocumentSource(alice, first.id)).invoice.customer.street, 'Testweg 1');
  updated.revision++; updated.payment.amountPaidCents = next.totalCents; updated.payment.status = 'paid'; updated.payment.transactionId = '42'; updated.customer.name = 'Different paid scope'; f.set(updated);
  await assert.rejects(f.service.issue(admin, updated.bookingId, updated.revision), { code: 'INVOICE_SETTLEMENT_REVIEW_REQUIRED' });
});

test('a durable pending marker is cleared only for the captured exact revision and replays after interruption', async () => {
  const f = await fixture(); assert.deepEqual(await f.store.listPending(), [{ bookingId: f.record.bookingId, revision: f.record.revision }]);
  assert.equal(await f.store.markProcessed(f.record.bookingId, f.record.revision), false);
  await f.service.captureConfirmedBooking(f.record.bookingId, f.record.revision);
  const changed = f.current(); changed.revision++; f.set(changed);
  assert.equal(await f.store.markProcessed(changed.bookingId, f.record.revision), false);
  const replay = await f.service.captureConfirmedBooking(changed.bookingId, changed.revision);
  assert.equal(replay.id, 'R-2026-0001'); assert.equal(await f.store.markProcessed(changed.bookingId, changed.revision), true);
  assert.deepEqual(await f.store.listPending(), []); assert.deepEqual(f.current().payment, changed.payment);
});

test('legacy, mismatched totals and unconfirmed requests cannot allocate a number or silently reprice an agreement', async () => {
  const f = await fixture(), base = f.current();
  for (const patch of [{ status: 'awaiting_confirmation' }, { confirmedAt: undefined }, { termsVersion: 'kraken-agb-2026-11-26-v2' },
    { quote: { ...base.quote, totalCents: 1 } }, { payment: { ...base.payment, initialChargeCents: 1 } },
    { dashboard: { requiresCustomerAcceptance: true, proposal: { totalCents: 2 } } }]) {
    f.set({ ...base, ...patch }); await assert.rejects(f.service.captureConfirmedBooking(base.bookingId, base.revision));
  }
  assert.equal([...f.values.keys()].some(key => key.startsWith(C.live.counters)), false);
  f.set(base); await assert.rejects(f.service.issue(admin, base.bookingId, base.revision + 1), { code: 'REVISION_CONFLICT' });
});

test('an invalid counter or broken ledger head cannot allocate a document or clear its pending marker', async () => {
  const f = await fixture(); f.values.set(C.live.counters + '/2026', { value: -1 });
  await assert.rejects(f.service.captureConfirmedBooking(f.record.bookingId, f.record.revision), { code: 'INVOICE_COUNTER_REVIEW_REQUIRED' });
  assert.equal([...f.values.keys()].some(key => key.startsWith(C.live.invoices + '/')), false);
  f.values.delete(C.live.counters + '/2026');
  const doc = await f.service.captureConfirmedBooking(f.record.bookingId, f.record.revision);
  f.values.delete(C.live.invoices + '/' + doc.id);
  assert.equal(await f.store.markProcessed(f.record.bookingId, f.record.revision), false);
  await assert.rejects(f.service.captureConfirmedBooking(f.record.bookingId, f.record.revision), { code: 'INVOICE_LEDGER_REVIEW_REQUIRED' });
});

test('monthly totals, real discount lines and stored capped amounts retain the agreed cents', async () => {
  const f = await fixture();
  const cleaning = { ...defaultSelection('endOfTenancy'), rooms: 1.5, areaM2: 40 };
  const examples = [await createConfirmedTestBookingFixture({ selection: { ...defaultSelection('regular'), hours: 4 }, billingPeriod: { start: '2026-12-01', end: '2026-12-31', visits: 5 } }),
    await createConfirmedTestBookingFixture({ selection: { ...defaultSelection('moving'), mode: 'fixed', rooms: 1.5, distanceKm: 5, sameAddress: true, cleaning } })];
  for (const example of examples) { const r = { ...example.record, mode: 'live', ownerUid: alice.uid }; f.set(r);
    const invoice = await f.service.issue(admin, r.bookingId, r.revision); assert.equal(invoice.totalCents, r.payment.totalDueCents);
    assert.equal(invoice.lines.reduce((sum, line) => sum + line.totalCents, 0), invoice.totalCents);
    if (r.selection.service === 'moving') assert.ok(invoice.lines.some(line => line.totalCents < 0));
  }
  const capped = f.current(); capped.quote.lines = [{ id: 'eot-extra-area', label: 'Stored capped area', labelKey: 'pricing.lines.eot-extra-area', quantity: 20, unit: 'm2', unitPriceCents: 100, totalCents: 1500, params: { capped: true, excessM2: 20, capCents: 1500 } }];
  Object.assign(capped.quote, { totalCents: 1500, totalPayableCents: 1500, subtotalCents: 1500 });
  Object.assign(capped.payment, { totalDueCents: 1500, amountDueNowCents: 1500, initialChargeCents: 1500, outstandingCents: 1500 }); f.set(capped);
  const doc = await f.service.issue(admin, capped.bookingId, capped.revision); assert.equal(doc.lines[0].unitCents, 1500); assert.equal(doc.lines[0].quantity, 1);
});

test('internal attachment lookup requires the latest exact canonical agreement and exposes no provider configuration', async () => {
  const f = await fixture(); assert.equal(await f.service.lookupInternalForBooking(f.record.bookingId), null);
  const doc = await f.service.issue(admin, f.record.bookingId, f.record.revision), source = await f.service.lookupInternalForBooking(f.record.bookingId);
  assert.equal(source?.invoice.id, doc.id); assert.equal('secret' in source!, false); assert.equal('bank' in source!.issuerSnapshot, false);
  const proposal = f.current(); proposal.dashboard = { requiresCustomerAcceptance: true, proposal: {} }; f.set(proposal);
  assert.equal(await f.service.lookupInternalForBooking(f.record.bookingId), null);
});

test('authorized payment-page lookup can report review state while checkout and attachment lookup remain closed',async()=>{
 const f=await fixture(),invoice=await f.service.issue(admin,f.record.bookingId,f.record.revision),record=f.current();
 record.checkout={status:'unknown',invoiceId:invoice.id};f.set(record);
 assert.equal(await f.service.lookupInternalForBooking(record.bookingId),null);
 const review=await f.service.lookupInternalForPaymentPage(record.bookingId);assert.equal(review?.invoice.id,invoice.id);assert.equal(review?.invoice.canCheckout,false);assert.equal(review?.invoice.paymentReviewCode,'PAYMENT_CHECKOUT_REVIEW_REQUIRED');
 record.customer.address='Differentweg 2';f.set(record);assert.equal(await f.service.lookupInternalForPaymentPage(record.bookingId),null,'a review label does not relax agreement or current head binding');
});

test('private payment-access snapshot reads invoice, booking and current head atomically with no writes',async()=>{
 const f=await fixture(),invoice=await f.service.issue(admin,f.record.bookingId,f.record.revision),before=clone([...f.values.entries()]);
 f.store.get=async()=>{throw Error('No separate invoice read');};f.store.getBooking=async()=>{throw Error('No separate booking read');};
 const result=await f.service.getInternalPaymentAccessSource(invoice.id);
 assert.equal(result.source.invoice.id,invoice.id);assert.equal(result.record.bookingId,invoice.bookingId);assert.deepEqual([...f.values.entries()],before);
 result.record.customer.address='Mutated local clone';assert.notEqual(f.current().customer.address,result.record.customer.address);
 const key=C.live.heads+'/'+invoice.bookingId,head=f.values.get(key);f.values.set(key,{...head,invoiceId:'R-2026-9999'});
 await assert.rejects(f.service.getInternalPaymentAccessSource(invoice.id),{code:'INVOICE_NOT_FOUND'});
 f.values.set(key,{...head,agreementHash:'another-hash'});await assert.rejects(f.service.getInternalPaymentAccessSource(invoice.id),{code:'INVOICE_NOT_FOUND'});
});

test('atomic payment snapshot permits only proven settled cancellation receipts, never a void unpaid bill',async()=>{
 const f=await fixture(),invoice=await f.service.issue(admin,f.record.bookingId,f.record.revision),record=f.current();
 record.status='cancelled';record.scheduling.status='cancelled';f.set(record);
 await assert.rejects(f.service.getInternalPaymentAccessSource(invoice.id),{code:'INVOICE_NOT_FOUND'});
 Object.assign(record.payment,{status:'paid',amountPaidCents:invoice.totalCents,transactionId:'42',refundedCents:0});f.set(record);
 let result=await f.service.getInternalPaymentAccessSource(invoice.id);assert.equal(result.source.invoice.status,'paid');assert.equal(result.source.invoice.receiptReady,true);assert.equal(result.source.invoice.canCheckout,false);
 record.payment.status='refunded';record.payment.refundedCents=invoice.totalCents;f.set(record);
 result=await f.service.getInternalPaymentAccessSource(invoice.id);assert.equal(result.source.invoice.status,'refunded');assert.equal(result.source.invoice.receiptReady,true);
 record.payment.refundedCents=invoice.totalCents+1;f.set(record);await assert.rejects(f.service.getInternalPaymentAccessSource(invoice.id),{code:'INVOICE_AGREEMENT_CHANGED'});
});

test('a guest language preference changes communications without replacing its frozen invoice or original PDF', async () => {
  const f = await fixture(), guest = f.current(); delete guest.ownerUid; f.set(guest);
  const first = await f.service.issue(admin, guest.bookingId, guest.revision);
  const documents = createBookingInvoiceDocuments({ archive: createFirestoreBookingInvoiceArchive(f.db), clock: () => initial });
  const originalSource = await f.service.getInternalDocumentSource(first.id), original = await documents.getOrCreate(originalSource, 'invoice');
  const core = createBookingService({ store: createFirestoreBookingStore(f.db), tokenSecret: 'isolated-language-test-not-a-production-secret',
    origin: 'https://example.invalid', clock: () => initial });
  await core.changeEmailLanguage(guest.bookingId, core.token(guest.bookingId), { language: 'fr' });
  assert.equal(f.current().languageSnapshot.language, 'fr');
  const replay = await f.service.captureConfirmedBooking(guest.bookingId, f.current().revision);
  assert.equal(replay.id, first.id); assert.equal(replay.locale, 'es');
  const laterSource = await f.service.getInternalDocumentSource(first.id);
  assert.equal(laterSource.agreementHash, originalSource.agreementHash); assert.equal(laterSource.invoice.paymentReviewCode, undefined);
  assert.deepEqual((await documents.getOrCreate(laterSource, 'invoice')).bytes, original.bytes);
  assert.equal(f.values.get(C.live.counters + '/2026').value, 1);
});

test('a server-owned guest-to-UID link grants its original invoice and history without matching email, numbering or PDF changes', async () => {
  const f = await fixture(), guest = f.current(); delete guest.ownerUid; guest.customer.email = alice.email; f.set(guest);
  const first = await f.service.issue(admin, guest.bookingId, guest.revision);
  const documents = createBookingInvoiceDocuments({ archive: createFirestoreBookingInvoiceArchive(f.db), clock: () => initial });
  const before = await f.service.getInternalDocumentSource(first.id), pdf = await documents.getOrCreate(before, 'invoice');
  assert.deepEqual(await f.service.list(alice), []); await assert.rejects(f.service.get(alice, first.id), { code: 'INVOICE_NOT_FOUND' });
  const linked = f.current(); linked.ownerUid = alice.uid; linked.revision++; f.set(linked); // Existing trusted server link, never inferred from email.
  const listed = await f.service.list(alice); assert.equal(listed.length, 1); assert.equal(listed[0].id, first.id); assert.equal(listed[0].customerId, alice.uid);
  assert.equal((await f.service.get(alice, first.id)).id, first.id); assert.deepEqual(await f.service.list(bob), []);
  await assert.rejects(f.service.get(bob, first.id), { code: 'INVOICE_NOT_FOUND' });
  const replay = await f.service.captureConfirmedBooking(linked.bookingId, linked.revision); assert.equal(replay.id, first.id);
  const after = await f.service.getDocumentSource(alice, first.id);
  assert.equal(after.agreementHash, before.agreementHash); assert.deepEqual((await documents.getOrCreate(after, 'invoice')).bytes, pdf.bytes);
  assert.equal(f.values.get(C.live.counters + '/2026').value, 1); assert.equal(f.values.get(C.live.invoices + '/' + first.id).ownerUid, null);
});

test('document readiness requires a matching intact private archive and never exposes its bytes or descriptor', async () => {
  const f = await fixture(), first = await f.service.issue(admin, f.record.bookingId, f.record.revision);
  assert.equal(first.documentReady, false);
  assert.equal(await f.service.markDocumentReady(first.id, false, 'a'.repeat(64), 'b'.repeat(64)), false);
  const documents = createBookingInvoiceDocuments({ archive: createFirestoreBookingInvoiceArchive(f.db), clock: () => initial });
  const pdf = await documents.getOrCreate(await f.service.getInternalDocumentSource(first.id), 'invoice');
  assert.equal(await f.service.markDocumentReady(first.id, true, pdf.documentId, pdf.sourceHash), false);
  assert.equal(await f.service.markDocumentReady(first.id, false, pdf.documentId, '0'.repeat(64)), false);
  assert.equal(await f.service.markDocumentReady(first.id, false, pdf.documentId, pdf.sourceHash), true);
  const ready = await f.service.get(alice, first.id); assert.equal(ready.documentReady, true);
  assert.equal('bytes' in ready, false); assert.equal('documentId' in ready, false); assert.equal('sourceHash' in ready, false);
  const archived = f.values.get('kraken_invoice_documents/' + pdf.documentId); archived.bytes = new Uint8Array([1, 2, 3]);
  assert.equal(await f.service.markDocumentReady(first.id, false, pdf.documentId, pdf.sourceHash), false);
});

test('only authenticated invoice-specific payment details reveal a new frozen owner-supplied bank configuration', async () => {
  const configuration = syntheticBookingBankConfiguration(), f = await fixture(configuration);
  const issued = await f.service.issue(admin, f.record.bookingId, f.record.revision), source = await f.service.getInternalDocumentSource(issued.id);
  assert.ok(source.bankSnapshot); assert.equal(source.bankSnapshot!.ownershipVerified, false);
  const details = await f.service.getPaymentDetails(alice, issued.id);
  assert.equal(details.bank.holderName, configuration.live!.bank.name); assert.equal(details.bank.bankName, configuration.live!.bank.bankName);
  assert.equal(details.bank.iban, configuration.live!.bank.iban); assert.equal(details.totalCents, issued.totalCents);
  assert.equal(details.ownershipVerified, false); assert.equal(details.ibanChecksumValid, true); assert.equal(details.source, 'owner_supplied');
  for (const result of [issued, await f.service.get(alice, issued.id), await f.service.list(alice)]) {
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes(configuration.live!.bank.iban), false); assert.equal(serialized.includes(configuration.live!.bank.name), false);
    assert.equal(serialized.includes('bankSnapshot'), false);
  }
  await assert.rejects(f.service.getPaymentDetails(bob, issued.id), { code: 'INVOICE_NOT_FOUND' });
  await assert.rejects(f.service.getPaymentDetails({ ...admin, verified: false }, issued.id), { code: 'EMAIL_VERIFICATION_REQUIRED' });
});

test('bank configuration changes affect only newly numbered invoices and cannot retrofit old originals or inherit LIVE into TEST', async () => {
  const f = await fixture(), original = await f.service.issue(admin, f.record.bookingId, f.record.revision);
  const documents = createBookingInvoiceDocuments({ archive: createFirestoreBookingInvoiceArchive(f.db), clock: () => initial });
  const oldSource = await f.service.getInternalDocumentSource(original.id), oldPdf = await documents.getOrCreate(oldSource, 'invoice');
  const firstConfiguration = syntheticBookingBankConfiguration(), configured = createBookingInvoicesService({ store: f.store, mode: 'live', clock: () => initial,
    bookingService: { canCheckout: () => true }, bankConfiguration: firstConfiguration });
  assert.equal((await configured.captureConfirmedBooking(f.record.bookingId, f.record.revision)).id, original.id);
  assert.equal((await configured.getInternalDocumentSource(original.id)).bankSnapshot, undefined);
  assert.deepEqual((await documents.getOrCreate(await configured.getInternalDocumentSource(original.id), 'invoice')).bytes, oldPdf.bytes);
  await assert.rejects(configured.getPaymentDetails(alice, original.id), { code: 'INVOICE_BANK_DETAILS_UNAVAILABLE' });
  const another = { ...f.current(), bookingId: 'new-bank-invoice' }; f.set(another);
  const first = await configured.issue(admin, another.bookingId, another.revision);
  const changedConfiguration = syntheticBookingBankConfiguration('3', '4'), changed = createBookingInvoicesService({ store: f.store, mode: 'live', clock: () => initial,
    bookingService: { canCheckout: () => true }, bankConfiguration: changedConfiguration });
  assert.equal((await changed.getPaymentDetails(alice, first.id)).bank.iban, firstConfiguration.live!.bank.iban);
  const next = { ...f.current(), bookingId: 'third-bank-invoice' }; f.set(next); const third = await changed.issue(admin, next.bookingId, next.revision);
  assert.equal((await changed.getPaymentDetails(alice, third.id)).bank.iban, changedConfiguration.live!.bank.iban);
  const liveOnly = createBookingInvoicesService({ store: f.store, mode: 'test', clock: () => initial, bookingService: { canCheckout: () => true },
    bankConfiguration: { version: 1, live: firstConfiguration.live } });
  const testBooking = { ...f.current(), bookingId: 'isolated-bank-test', mode: 'test' }; f.set(testBooking);
  const testInvoice = await liveOnly.issue(admin, testBooking.bookingId, testBooking.revision);
  assert.equal((await liveOnly.getInternalDocumentSource(testInvoice.id)).bankSnapshot, undefined);
  await assert.rejects(liveOnly.getPaymentDetails(alice, testInvoice.id), { code: 'INVOICE_BANK_DETAILS_UNAVAILABLE' });
});

test('bank instructions fail closed for active checkout, paid/reviewed/replaced documents and invalid settings do not disable invoicing', async () => {
  const f = await fixture(syntheticBookingBankConfiguration()), issued = await f.service.issue(admin, f.record.bookingId, f.record.revision), base = f.current();
  f.set({ ...base, checkout: { status: 'created', gatewayId: 1 } });
  await assert.rejects(f.service.getPaymentDetails(alice, issued.id), { code: 'INVOICE_BANK_CHECKOUT_REVIEW_REQUIRED' });
  for (const update of [{ ...base, checkout: { status: 'unknown' } }, { ...base, payment: { ...base.payment, status: 'paid', amountPaidCents: issued.totalCents, transactionId: '42' } },
    { ...base, dashboard: { requiresCustomerAcceptance: true, proposal: {} } }]) {
    f.set(update); await assert.rejects(f.service.getPaymentDetails(alice, issued.id), { code: 'INVOICE_BANK_PAYMENT_NOT_AVAILABLE' });
  }
  f.set(base);
  const invalid = createBookingInvoicesService({ store: f.store, mode: 'live', clock: () => initial, bookingService: { canCheckout: () => true },
    bankConfiguration: { version: 999 } as any });
  const next = { ...base, bookingId: 'invalid-bank-config-only' }; f.set(next); const invoice = await invalid.issue(admin, next.bookingId, next.revision);
  assert.equal(invoice.canCheckout, true); assert.equal((await invalid.getInternalDocumentSource(invoice.id)).bankSnapshot, undefined);
});

test('manual bank receipt projection requires the exact canonical admin proof and never invents a Payrexx transaction', async () => {
  const f = await fixture(syntheticBookingBankConfiguration()), issued = await f.service.issue(admin, f.record.bookingId, f.record.revision);
  const details = await f.service.getPaymentDetails(alice, issued.id), paid = f.current();
  const manual = { id: 'manual-bank-event-1', invoiceId: issued.id, amountCents: issued.totalCents, paidAt: '2026-11-29',
    recordedAt: '2026-11-29T10:00:00.000Z', recordedBy: admin.uid, reference: details.paymentReference };
  Object.assign(paid.payment, { status: 'paid', amountPaidCents: issued.totalCents, outstandingCents: 0, manualBankPayment: manual });
  paid.revision++; f.set(paid);
  const result = await f.service.get(alice, issued.id);
  assert.equal(result.status, 'paid'); assert.equal(result.receiptReady, true); assert.equal(result.canCheckout, false); assert.equal(result.paymentProof, undefined);
  assert.deepEqual(result.payment, { id: manual.id, amountCents: issued.totalCents, method: 'bank_transfer', paidAt: manual.paidAt, source: 'owner_manual' });
  assert.equal(JSON.stringify(result).includes(admin.uid), false);
  for (const patch of [{ invoiceId: 'other-invoice' }, { amountCents: 1 }, { reference: 'wrong-reference' }, { recordedBy: '' },
    { paidAt: '2026-12-01' }, { paidAt: '2026-02-30' }, { paidAt: '2026-11-29T09:00:00.000Z' }, { recordedAt: '2026-12-01T10:00:00.000Z' }]) {
    const wrong = clone(paid); wrong.payment.manualBankPayment = { ...manual, ...patch }; f.set(wrong);
    const reviewed = await f.service.get(alice, issued.id); assert.equal(reviewed.status, 'open'); assert.equal(reviewed.receiptReady, false); assert.ok(reviewed.paymentReviewCode);
  }
  for (const patch of [{ transactionId: '42' }, { refundedCents: 1 }, { status: 'test_paid' }]) {
    const wrong = clone(paid); Object.assign(wrong.payment, patch); f.set(wrong);
    const reviewed = await f.service.get(alice, issued.id); assert.equal(reviewed.status, 'open'); assert.equal(reviewed.receiptReady, false);
  }
});

test('manual TEST receipts stay in their namespace and preserve the Swiss calendar date without inventing a timestamp', async () => {
  const f = await fixture(), configuration = syntheticBookingBankConfiguration();
  const recordedAt = '2026-11-29T23:30:00.000Z'; // Already 30 November in Zurich.
  const service = createBookingInvoicesService({ store: f.store, mode: 'test', clock: () => Date.parse(recordedAt),
    bookingService: { canCheckout: () => true }, bankConfiguration: configuration });
  const booking = { ...f.current(), mode: 'test' }; f.set(booking);
  const issued = await service.issue(admin, booking.bookingId, booking.revision);
  const source = await service.getInternalDocumentSource(issued.id);
  assert.equal(source.bankSnapshot!.source, 'test_fixture'); assert.equal(source.bankSnapshot!.bank.iban, configuration.test!.bank.iban);
  assert.notEqual(source.bankSnapshot!.bank.iban, configuration.live!.bank.iban);
  const paid = f.current();
  Object.assign(paid.payment, { status: 'test_paid', amountPaidCents: issued.totalCents, outstandingCents: 0,
    manualBankPayment: { id: 'bank_synthetic_test_event', invoiceId: issued.id, amountCents: issued.totalCents, paidAt: '2026-11-30',
      recordedAt, recordedBy: admin.uid, reference: source.bankSnapshot!.paymentReference } });
  f.set(paid);
  const receipt = await service.get(alice, issued.id);
  assert.equal(receipt.test, true); assert.equal(receipt.status, 'paid'); assert.equal(receipt.receiptReady, true);
  assert.equal(receipt.payment!.paidAt, '2026-11-30'); assert.equal(receipt.paymentProof, undefined);
  assert.equal(f.values.has(C.live.invoices + '/' + issued.id), false);
  paid.payment.status = 'paid'; f.set(paid);
  assert.equal((await service.get(alice, issued.id)).paymentReviewCode, 'MANUAL_BANK_PAYMENT_REVIEW_REQUIRED');
});

test('all six communication snapshots bind invoice, order terms and receipt PDFs across preference changes and retries', async () => {
  const languages:Locale[]=['de','en','es','pt','it','fr'];
  const invoiceTitles:Record<Locale,string>={de:'Rechnung',en:'Invoice',es:'Factura',pt:'Fatura',it:'Fattura',fr:'Facture'};
  const receiptTitles:Record<Locale,string>={de:'Zahlungsbeleg',en:'Payment receipt',es:'Justificante de pago',pt:'Comprovativo de pagamento',it:'Ricevuta di pagamento',fr:'Justificatif de paiement'};
  for(let index=0;index<languages.length;index++){
    const selected=languages[index],nextLanguage=languages[(index+1)%languages.length],adminLanguage=languages[(index+2)%languages.length];
    const f=await fixture(undefined,selected);let now=initial,rejectNext=false;
    // These are deliberately distinct: neither the administrator's locale nor
    // the raw historical language field may override the selected snapshot.
    const raw=f.current();raw.mode='test';raw.language=adminLanguage;f.set(raw);
    const invoiceService=createBookingInvoicesService({store:f.store,mode:'test',clock:()=>now,bookingService:{canCheckout:()=>true}});
    const invoice=await invoiceService.issue({...admin,locale:adminLanguage},raw.bookingId,raw.revision);
    assert.equal(invoice.locale,selected);
    const documents=createBookingInvoiceDocuments({archive:createFirestoreBookingInvoiceArchive(f.db),clock:()=>now});
    const lifecycle=createBookingInvoiceLifecycle({invoices:invoiceService,store:f.store,documents});
    const bookingStore=createFirestoreBookingStore(f.db),requests:Array<{body:any;key:string|null}>=[];
    const provider=createResendEmailAdapter('synthetic-local-key-never-used-remotely',async(_url,options)=>{
      requests.push({body:JSON.parse(String(options?.body)),key:new Headers(options?.headers).get('Idempotency-Key')});
      if(rejectNext){rejectNext=false;return new Response(JSON.stringify({name:'rate_limit_exceeded'}),{status:429,headers:{'Content-Type':'application/json'}});}
      return new Response(JSON.stringify({id:'10000000-0000-4000-8000-000000000001'}),{status:200,headers:{'Content-Type':'application/json'}});
    },()=>now);
    const core=createBookingService({store:bookingStore,tokenSecret:'isolated-six-language-invoice-tests-secret',origin:'https://invoice-language.example.invalid',mode:'test',
      payment:{},sendEmail:provider,emailCollectionEnabled:true,clock:()=>now});core.setInvoiceIntegration(lifecycle);
    await lifecycle.capture(raw.bookingId,raw.revision);
    const originalSource=await invoiceService.getInternalDocumentSource(invoice.id),original=await documents.getOrCreate(originalSource,'invoice');
    const jobId=`${raw.bookingId}:payment-ready-language-test`;
    f.values.set('kraken_booking_outbox/'+digest(jobId),{id:jobId,bookingId:raw.bookingId,kind:'payment_ready',status:'queued',dueAt:now,
      notification:notificationForBooking(f.current(),'payment_requested',jobId)});
    rejectNext=true;assert.equal((await core.runDue({jobId,limit:1})).sent,0);
    const first=requests[0];assert.equal(first.body.headers['Content-Language'],selected);assert.ok(first.body.html.includes(`<html lang="${selected}"`));
    assert.equal(first.body.attachments.length,2);assert.ok(first.body.attachments[0].filename.endsWith(`-${selected}.pdf`));
    const terms=first.body.attachments[1];
    assert.ok(terms.filename.endsWith(`-${selected}.pdf`));
    const pdf=Buffer.from(terms.content,'base64').toString('latin1');
    assert.match(pdf,/^%PDF-/);
    assert.ok(pdf.includes(`/Lang (${selected})`) || pdf.includes(`/Lang (${selected}-CH)`));
    assert.ok(Buffer.from(first.body.attachments[0].content,'base64').toString('latin1').includes(invoiceTitles[selected]));
    const firstJob=await bookingStore.getMail(jobId);assert.equal(firstJob.prepared.invoiceAttachmentLocale,selected);
    const summary=firstJob.notification.renderData.termsSummary;
    assert.ok(summary.sections.length);
    assert.ok(!first.body.html.includes(`>${summary.title}</h2>`));
    assert.ok(!first.body.text.split('\n').includes(summary.title));
    assert.ok(!first.body.text.includes(summary.sections[0].text));
    for(const body of [first.body.text,first.body.html]){
      assert.ok(!body.includes('/terms#agb-'));
      assert.ok(body.includes('PDF'));
      assert.ok(body.includes(raw.reference));
    }
    assert.match(first.body.html,/href="https:\/\/invoice-language\.example\.invalid\/quote\?booking=/);
    assert.equal(firstJob.prepared.invoiceAttachments[0].locale,selected);assert.equal('attachments' in firstJob.prepared,false);
    assert.deepEqual(firstJob.prepared.bookingTermsAttachment,terms);
    await core.changeEmailLanguage(raw.bookingId,core.token(raw.bookingId),{language:nextLanguage});
    now+=16*60*1000;
    assert.equal((await core.runDue({jobId,limit:1})).sent,1);
    assert.deepEqual(requests[1],first);
    const paid=f.current();paid.revision++;paid.lastVerifiedAt=now;
    Object.assign(paid.payment,{status:'test_paid',transactionId:'42',amountPaidCents:invoice.totalCents,outstandingCents:0});f.set(paid);
    const receiptId=`${raw.bookingId}:receipt-language-test`;
    f.values.set('kraken_booking_outbox/'+digest(receiptId),{id:receiptId,bookingId:raw.bookingId,kind:'receipt',status:'queued',dueAt:now,
      notification:notificationForBooking(f.current(),'payment_received',receiptId)});
    rejectNext=true;assert.equal((await core.runDue({jobId:receiptId,limit:1})).sent,0);
    const failedRequest=requests[2],prepared=clone((await bookingStore.getMail(receiptId)).prepared);
    assert.equal(prepared.invoiceAttachmentLocale,nextLanguage);assert.equal(prepared.invoiceAttachments.length,2);
    const countBeforeRetry=[...f.values.keys()].filter(key=>key.startsWith('kraken_test_invoice_documents/')).length;
    await core.changeEmailLanguage(raw.bookingId,core.token(raw.bookingId),{language:adminLanguage});
    now+=16*60*1000;
    assert.equal((await core.runDue({jobId:receiptId,limit:1})).sent,1);await core.runDue({jobId:receiptId,limit:1});
    assert.equal(requests.length,4);assert.equal(requests[3].key,failedRequest.key);assert.deepEqual(requests[3].body,failedRequest.body);
    assert.deepEqual((await bookingStore.getMail(receiptId)).prepared,prepared);
    assert.equal(failedRequest.body.headers['Content-Language'],nextLanguage);assert.ok(failedRequest.body.html.includes(`<html lang="${nextLanguage}"`));
    assert.equal(failedRequest.body.attachments.length,2);
    for(const attachment of failedRequest.body.attachments)assert.ok(attachment.filename.endsWith(`-${nextLanguage}.pdf`));
    const receipt=failedRequest.body.attachments.find((attachment:any)=>attachment.filename.includes('-receipt-'));
    assert.ok(Buffer.from(receipt.content,'base64').toString('latin1').includes(receiptTitles[nextLanguage]));
    for(const descriptor of prepared.invoiceAttachments){
      assert.equal(descriptor.locale,nextLanguage);
      const archived=f.values.get('kraken_test_invoice_documents/'+descriptor.documentId);
      const attachment=failedRequest.body.attachments.find((value:any)=>value.filename===descriptor.filename);
      assert.equal(archived.locale,nextLanguage);assert.deepEqual(Buffer.from(attachment.content,'base64'),Buffer.from(archived.bytes));
    }
    assert.equal([...f.values.keys()].filter(key=>key.startsWith('kraken_test_invoice_documents/')).length,countBeforeRetry);
    assert.deepEqual((await documents.getOrCreate(await invoiceService.getInternalDocumentSource(invoice.id),'invoice')).bytes,original.bytes);
    assert.equal((await invoiceService.captureConfirmedBooking(raw.bookingId,f.current().revision)).id,invoice.id);
    assert.equal((await invoiceService.getInternalDocumentSource(invoice.id)).communicationLocale,adminLanguage);
    assert.equal((await invoiceService.get(alice,invoice.id)).locale,selected);
    assert.equal(f.values.get(C.test.counters+'/2026').value,1);
  }
});

test('authorized invoice viewers see issued bank instructions as unpaid under the exact current agreement', async () => {
  const f = await fixture(), invoice = await f.service.issue(admin, f.record.bookingId, f.record.revision);
  const source = await f.service.getInternalDocumentSource(invoice.id);
  const record = f.current();
  assert.equal((await f.service.get(alice, invoice.id)).paymentInstructionsIssued, undefined);
  const marker = { invoiceId: invoice.id, agreementHash: source.agreementHash, documentVersion: source.documentVersion, mode: 'live',
    totalCents: invoice.totalCents, kind: 'bank', issuedAt: '2026-11-29T10:01:00.000Z' };
  const withProof = { ...record, invoicePaymentInstructions: marker };
  f.set(withProof);
  for (const viewer of [alice, admin]) {
    const row = (await f.service.list(viewer))[0];
    assert.equal(row.paymentInstructionsIssued, true);
    assert.equal(row.status, 'open');
    assert.equal(row.canCheckout, true);
    assert.equal(row.receiptReady, false);
    assert.doesNotMatch(JSON.stringify(row), /agreementHash|invoicePaymentInstructions|issuedAt.*10:01:00/);
  }
  assert.deepEqual(await f.service.list(bob), []);
  const variants = [
    { ...marker, invoiceId: 'R-2026-9999' }, { ...marker, agreementHash: 'different' }, { ...marker, documentVersion: 2 },
    { ...marker, mode: 'test' }, { ...marker, totalCents: 1 }, { ...marker, kind: 'unknown' }, { ...marker, issuedAt: 'invalid' },
  ];
  for (const invoicePaymentInstructions of variants) {
    f.set({ ...withProof, invoicePaymentInstructions });
    assert.equal((await f.service.get(admin, invoice.id)).paymentInstructionsIssued, undefined);
  }
  for (const payment of [
    { ...record.payment, status: 'pending', transactionId: '42' },
    { ...record.payment, status: 'reconciliation_required' },
    { ...record.payment, status: 'paid', transactionId: '42', amountPaidCents: invoice.totalCents, outstandingCents: 0 },
  ]) {
    f.set({ ...withProof, payment });
    assert.equal((await f.service.get(admin, invoice.id)).paymentInstructionsIssued, undefined);
  }
  f.set({ ...withProof, status: 'cancelled' });
  assert.equal((await f.service.get(admin, invoice.id)).paymentInstructionsIssued, undefined);
});
