import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createBookingBankPayments } from '../server/booking-bank-payments.ts';
import { createBookingInvoicesService } from '../server/booking-invoices.ts';
import { createFirestoreBookingInvoiceStore, BOOKING_INVOICE_COLLECTIONS as IC } from '../server/booking-invoice-store.ts';
import { createBookingInvoiceDocuments, createFirestoreBookingInvoiceArchive } from '../server/booking-invoice-documents.ts';
import { createBookingInvoiceLifecycle } from '../server/booking-invoice-lifecycle.ts';
import { createDashboardStore, DASHBOARD_COLLECTIONS as C } from '../server/dashboard-store.ts';
import { createDashboardHandler } from '../server/dashboard.ts';
import type { DashboardActor } from '../server/dashboard-service.ts';
import { createBookingService } from '../server/booking.ts';
import { createFirestoreBookingStore } from '../server/booking-store.ts';
import { createConfirmedTestBookingFixture } from '../reference/invoices-test-review/booking-fixture.ts';
import {bookingBankTransferReference} from '../server/booking-bank-config.ts';
import type {BookingBankConfiguration} from '../src/invoicing/types.ts';
import { syntheticBookingBankConfiguration } from './helpers/booking-bank-fixture.ts';

const initial = Date.parse('2026-11-29T10:00:00.000Z'), clone = <T>(value: T): T => structuredClone(value);
const admin: DashboardActor = { uid: 'bankStaff', email: 'staff@example.test', name: 'Synthetic staff', verified: true, admin: true };
const customer: DashboardActor = { uid: 'bankCustomer', email: 'customer@example.test', name: 'Synthetic customer', verified: true, admin: false };
const key = '71be4b32-b315-40ed-9eef-59381b81b195', secondKey = '821073eb-3350-4e99-865d-fb5e40a79481';
function database() {
  const values = new Map<string, any>(); let tail = Promise.resolve(), active = false;
  const snap = (key: string) => ({ id: key.slice(key.indexOf('/') + 1), exists: values.has(key), data: () => clone(values.get(key)), ref: { key } });
  const query = (name: string, filters: any[] = [], bound = 10000): any => ({
    doc: (id: string) => ({ key: name + '/' + id, get: async () => snap(name + '/' + id) }),
    where: (key: string, op: string, value: any) => query(name, [...filters, [key, op, value]], bound), limit: (max: number) => query(name, filters, max),
    get: async () => ({ docs: [...values.keys()].filter(key => key.startsWith(name + '/')).map(snap).filter(row => filters.every(([key, op, value]) => {
      const actual = key.split('.').reduce((current, field) => current?.[field], row.data()); return op === 'in' ? value.includes(actual) : op === '<=' ? actual <= value : actual === value;
    })).slice(0, bound) }),
  });
  const db: any = { collection: (name: string) => query(name), runTransaction: (work: any) => {
    const pending = tail.then(async () => { active = true; const writes: any[] = []; try { const result = await work({
      get: async (ref: any) => ref.key ? snap(ref.key) : ref.get(),
      create: (ref: any, value: any) => writes.push(() => { assert.equal(values.has(ref.key), false); values.set(ref.key, clone(value)); }),
      set: (ref: any, value: any) => writes.push(() => values.set(ref.key, clone(value))),
      update: (ref: any, value: any) => writes.push(() => values.set(ref.key, { ...values.get(ref.key), ...clone(value) })),
    }); writes.forEach(write => write()); return result; } finally { active = false; } }); tail = pending.catch(() => {}); return pending;
  } };
  return { db, values, inTransaction: () => active };
}
async function fixture({ mode = 'live', bank = true, ready = true, configuration }: { mode?: 'live' | 'test'; bank?: boolean; ready?: boolean; configuration?:BookingBankConfiguration } = {}) {
  const data = database(), store = createDashboardStore(data.db), bookingStore = createFirestoreBookingStore(data.db), invoiceStore = createFirestoreBookingInvoiceStore(data.db);
  let now = initial; const emails: any[] = [];
  const core = createBookingService({ store: bookingStore, mode, tokenSecret: 'isolated-bank-tests-only-token-secret-32chars', origin: 'https://kraken.example',
    clock: () => now, emailCollectionEnabled: true, sendEmail: async (message: any) => { assert.equal(data.inTransaction(), false); emails.push(message); return { id: 'synthetic-email-id' }; } });
  const invoices = createBookingInvoicesService({ store: invoiceStore, bookingService: core, mode, clock: () => now, bankConfiguration: bank ? (configuration||syntheticBookingBankConfiguration()) : null });
  const documents = createBookingInvoiceDocuments({ archive: createFirestoreBookingInvoiceArchive(data.db), clock: () => now });
  const lifecycle = createBookingInvoiceLifecycle({ invoices, store: invoiceStore, documents }); core.setInvoiceIntegration(lifecycle);
  const made = await createConfirmedTestBookingFixture({ locale: 'es' });
  const record = { ...made.record, mode, ownerUid: customer.uid };
  data.values.set(C.bookings + '/' + record.bookingId, record);
  const invoice = await invoices.issue(admin, record.bookingId, record.revision);
  if (ready) { const pdf = await documents.getOrCreate(await invoices.getInternalDocumentSource(invoice.id), 'invoice');
    assert.equal(await invoices.markDocumentReady(invoice.id, invoice.test, pdf.documentId, pdf.sourceHash), true); }
  const bankPayments = createBookingBankPayments({ store, mode, bookingService: core, clock: () => now });
  const source = await invoices.getInternalDocumentSource(invoice.id);
  const input = { expectedRevision: record.revision, amountCents: invoice.totalCents, reference: source.bankSnapshot?bookingBankTransferReference(source.bankSnapshot):'RF00INVALID',
    paidDate: '2026-11-29', bankReceiptConfirmed: true, note: 'Confirmed against synthetic bank statement' };
  const current = () => clone(data.values.get(C.bookings + '/' + record.bookingId));
  const set = (value: any) => data.values.set(C.bookings + '/' + record.bookingId, clone(value));
  return { ...data, store, bookingStore, core, invoices, documents, bankPayments, invoice, record, input, emails, current, set, setTime: (value: number) => { now = value; } };
}

test('bank receipt commits canonical exact funds, private audit and one durable outbox atomically without provider work', async () => {
  const f = await fixture(), original = await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id), 'invoice');
  assert.equal(await f.bankPayments.canRecord(admin, f.invoice.id), true); assert.equal(await f.bankPayments.canRecord(customer, f.invoice.id), false);
  const first = await f.bankPayments.record(admin, f.invoice.id, key, f.input);
  const replay = await f.bankPayments.record(admin, f.invoice.id, key, f.input);
  assert.equal(first.replay, false); assert.equal(replay.replay, true); assert.equal(f.emails.length, 0);
  const canonical = f.current(); assert.equal(canonical.revision, f.record.revision + 1); assert.equal(canonical.payment.amountPaidCents, f.invoice.totalCents);
  assert.equal(canonical.payment.amountDueNowCents, f.invoice.totalCents); assert.equal(canonical.payment.outstandingCents, 0);
  assert.equal(canonical.payment.status, 'paid'); assert.equal(canonical.checkout, undefined); assert.equal(canonical.payment.transactionId, undefined);
  assert.equal(canonical.lastVerifiedAt, undefined); assert.equal(canonical.payment.manualBankPayment.paidAt, f.input.paidDate);
  assert.equal((await f.store.list(C.audit)).length, 1); assert.equal((await f.store.list(C.audit))[0].note, f.input.note);
  assert.deepEqual(await f.store.list(C.audit, 'ownerUid', customer.uid), [], 'private bank notes never enter customer-scoped audit results');
  assert.equal((await f.store.list(C.mail)).filter(job => job.kind === 'receipt').length, 1);
  const shown = await f.invoices.get(customer, f.invoice.id); assert.equal(shown.status, 'paid'); assert.equal(shown.receiptReady, true);
  assert.equal(shown.payment!.source, 'owner_manual'); assert.equal(shown.paymentProof, undefined);
  assert.equal(JSON.stringify([shown, f.core.view(canonical)]).includes(admin.uid), false);
  assert.equal(JSON.stringify([shown, f.core.view(canonical)]).includes(f.input.note), false);
  assert.deepEqual((await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id), 'invoice')).bytes, original.bytes);
  await f.bankPayments.after(first.effect); await f.bankPayments.after(replay.effect);
  assert.equal(f.emails.length, 1); assert.equal(f.emails[0].templateId, 'payment_received');
  assert.equal(f.emails[0].text.includes(f.input.reference), true);
  assert.equal(f.emails[0].attachments.length, 2, 'original invoice and actual manual receipt are attached');
  await assert.rejects(f.bankPayments.record(admin, f.invoice.id, key, { ...f.input, note: 'Different bank proof' }), { code: 'IDEMPOTENCY_MISMATCH' });
  await assert.rejects(f.bankPayments.record(admin, f.invoice.id, secondKey, { ...f.input, expectedRevision: canonical.revision }), { code: 'INVOICE_BANK_PAYMENT_NOT_AVAILABLE' });
});

test('bank confirmation rejects stale revisions, changed financial agreements, provider work and unarchived historical invoices', async () => {
  for (const options of [{ bank: false }, { ready: false }]) { const f = await fixture(options);
    assert.equal(await f.bankPayments.canRecord(admin, f.invoice.id), false);
    await assert.rejects(f.bankPayments.record(admin, f.invoice.id, key, f.input), { code: 'INVOICE_BANK_DETAILS_UNAVAILABLE' }); }
  const f = await fixture(), base = f.current();
  await assert.rejects(f.bankPayments.record(customer, f.invoice.id, key, f.input), { code: 'FORBIDDEN' });
  await assert.rejects(f.bankPayments.record({ ...admin, verified: false }, f.invoice.id, key, f.input), { code: 'FORBIDDEN' });
  await assert.rejects(f.bankPayments.record(admin, f.invoice.id, 'not-a-uuid', f.input), { code: 'INVALID_IDEMPOTENCY_KEY' });
  await assert.rejects(f.bankPayments.record(admin, f.invoice.id, key, { ...f.input, expectedRevision: base.revision + 1 }), { code: 'REVISION_CONFLICT' });
  for (const patch of [{ amountCents: 1 }, { reference: f.input.reference + 'X' }])
    await assert.rejects(f.bankPayments.record(admin, f.invoice.id, key, { ...f.input, ...patch }), { code: 'INVOICE_BANK_PAYMENT_MISMATCH' });
  for (const changed of [{ ...base, checkout: { status: 'created' } }, { ...base, payment: { ...base.payment, transactionId: '42' } },
    { ...base, payment: { ...base.payment, amountPaidCents: 1 } }, { ...base, payment: { ...base.payment, outstandingCents: 1 } },
    { ...base, payment: { ...base.payment, extraPayment: {} } }]) {
    f.set(changed); await assert.rejects(f.bankPayments.record(admin, f.invoice.id, key, f.input), { code: 'INVOICE_BANK_PAYMENT_NOT_AVAILABLE' });
  }
  f.set({ ...base, customer: { ...base.customer, address: 'Different real agreement address' } });
  await assert.rejects(f.bankPayments.record(admin, f.invoice.id, key, f.input), { code: 'INVOICE_AGREEMENT_CHANGED' });
  assert.equal((await f.store.list(C.audit)).length, 0); assert.equal((await f.store.list(C.mail)).length, 0); assert.equal(f.emails.length, 0);
});

test('bank receipt date is real, bounded by invoice issuance and today in Zurich, and TEST cannot become LIVE', async () => {
  const f = await fixture({ mode: 'test' });
  for (const paidDate of ['2026-11-28', '2026-11-30', '2026-02-30', '2026-11-29T09:00:00Z'])
    await assert.rejects(f.bankPayments.record(admin, f.invoice.id, key, { ...f.input, paidDate }), { code: 'INVALID_BANK_PAYMENT_DATE' });
  await assert.rejects(f.bankPayments.record(admin, f.invoice.id, key, { ...f.input, bankReceiptConfirmed: false }), { code: 'BANK_RECEIPT_CONFIRMATION_REQUIRED' });
  const live = createBookingBankPayments({ store: f.store, mode: 'live', bookingService: f.core, clock: () => initial });
  await assert.rejects(live.record(admin, f.invoice.id, key, f.input), { code: 'INVOICE_BANK_PAYMENT_NOT_AVAILABLE' });
  f.setTime(Date.parse('2026-11-29T23:30:00.000Z'));
  await f.bankPayments.record(admin, f.invoice.id, key, { ...f.input, paidDate: '2026-11-30' });
  assert.equal(f.current().payment.status, 'test_paid'); assert.equal((await f.invoices.get(customer, f.invoice.id)).test, true);
  assert.equal(f.values.has(IC.live.invoices + '/' + f.invoice.id), false);
});

test('bank routes reuse revoked auth, CSRF/origin, rate limits, revision headers and authoritative invoice responses', async () => {
  const f = await fixture(); let capture = true, rate = true;
  const runtime: any = { origin: 'https://kraken.example', dashboard: {}, invoices: f.invoices, invoiceDocuments: f.documents,
    bankPayments: f.bankPayments, store: { consumeRate: async () => rate } };
  const app = express(); app.use(express.json()); app.use(createDashboardHandler({ getRuntime: async () => runtime, getAuth: async () => ({
    verifyIdToken: async (token: string, revoked: boolean) => { assert.equal(revoked, true); const who = token.startsWith('staff') ? admin : customer;
      return { uid: who.uid, email: who.email, email_verified: !token.startsWith('unverified'), admin: who.admin }; },
  }), validCapture: () => capture, clock: () => initial }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/kraken-dashboard/invoices/${f.invoice.id}`;
  const headers = (who = 'staff') => ({ Authorization: 'Bearer ' + who + '-synthetic-token-00001' });
  const post = (who = 'staff', extra: any = {}) => fetch(base + '/bank-payment', { method: 'POST',
    headers: { ...headers(who), Origin: runtime.origin, 'Content-Type': 'application/json', 'Idempotency-Key': key, 'If-Match': `"${f.input.expectedRevision}"`, ...extra }, body: JSON.stringify(f.input) });
  try {
    assert.equal((await fetch(base + '/payment-details')).status, 401);
    assert.equal((await post('unverified')).status, 403); assert.equal((await post('customer')).status, 403);
    assert.equal((await post('staff', { Origin: 'https://foreign.example' })).status, 403);
    capture = false; assert.equal((await post()).status, 403); capture = true;
    assert.equal((await post('staff', { 'If-Match': '"999"' })).status, 412);
    assert.equal((await post('staff', { 'Idempotency-Key': 'not-a-uuid' })).status, 400);
    rate = false; assert.equal((await post()).status, 429); rate = true;
    const customerDetails = await fetch(base + '/payment-details', { headers: headers('customer') }); assert.equal(customerDetails.status, 200);
    const details = (await customerDetails.json()).data; assert.equal(details.canRecordBankPayment, false); assert.ok(details.qrSvg);
    assert.equal(customerDetails.headers.get('cache-control'), 'private, no-store');
    const staffDetails = (await (await fetch(base + '/payment-details', { headers: headers() })).json()).data;
    assert.equal(staffDetails.canRecordBankPayment, true);
    const response = await post(); assert.equal(response.status, 200); const invoice = (await response.json()).data;
    assert.equal(invoice.status, 'paid'); assert.equal(invoice.payment.source, 'owner_manual'); assert.equal(invoice.paymentProof, undefined);
    assert.equal(JSON.stringify(invoice).includes(details.bank.iban), false);
    assert.equal((await post()).status, 200); assert.equal(f.emails.length, 1);
    assert.equal((await fetch(base + '/payment-details', { headers: headers() })).status, 409);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('cash and direct TWINT record only exact confirmed receipts, preserve the issued PDF and expose the operator name without UID', async () => {
  for (const method of ['cash','twint_direct'] as const) {
    const f=await fixture({mode:'test',bank:false});
    const options=await f.bankPayments.options(admin,f.invoice.id);
    assert.deepEqual(options.methods,['cash','twint_direct']);
    await assert.rejects(f.bankPayments.options(customer,f.invoice.id),{code:'FORBIDDEN'});
    const original=await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id),'invoice');
    const input={expectedRevision:f.input.expectedRevision,amountCents:f.input.amountCents,paidDate:f.input.paidDate,note:'TEST receipt checked in person',method,receiptConfirmed:true};
    for(const patch of [{amountCents:1},{paidDate:'2026-02-30'},{receiptConfirmed:false},{method:'card'}]) await assert.rejects(f.bankPayments.record(admin,f.invoice.id,key,{...input,...patch}));
    const first=await f.bankPayments.record(admin,f.invoice.id,key,input),again=await f.bankPayments.record(admin,f.invoice.id,key,input);
    assert.equal(again.replay,true);assert.equal(f.emails.length,0);assert.equal(f.current().revision,f.record.revision+1);
    const invoice=await f.invoices.get(customer,f.invoice.id);
    assert.equal(invoice.status,'paid');assert.equal(invoice.payment?.method,method);assert.equal(invoice.payment?.recordedBy,admin.name);assert.equal(JSON.stringify(invoice).includes(admin.uid),false);
    const audit=await f.store.list(C.audit);assert.equal(audit.length,1);assert.equal(audit[0].actorName,admin.name);assert.equal(audit[0].method,method);
    const receipt=await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id),'receipt');assert.ok(receipt.bytes.subarray(0,5).equals(Buffer.from('%PDF-')));
    assert.deepEqual((await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id),'invoice')).bytes,original.bytes);
    await assert.rejects(f.bankPayments.record(admin,f.invoice.id,secondKey,{...input,expectedRevision:f.current().revision}));
    assert.equal(first.replay,false);
  }
});


test('NON routing messages require explicit owner receipt matching and remain distinct from the invoice identity',async()=>{
 const bank={...syntheticBookingBankConfiguration().live!.bank,country:'LT' as const,postalCode:'00000',city:'Synthetic Vilnius'};
 const message='SYNTHETIC RECIPIENT,  CH';
 const f=await fixture({configuration:{version:2,live:{source:'owner_supplied',bank,paymentReferenceType:'NON',paymentMessage:message}}});
 const options=await f.bankPayments.options(admin,f.invoice.id);assert.equal(options.referenceType,'NON');assert.equal(options.reference,message);
 const paymentDetails=await f.invoices.getPaymentDetails(customer,f.invoice.id);assert.equal(paymentDetails.paymentReferenceType,'NON');assert.equal(paymentDetails.paymentReference,'');assert.equal(paymentDetails.paymentMessage,message);
 const original=await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id),'invoice');
 for(const reference of[message+' '+f.invoice.number,message.replace('  ',' '),'RF55R20260001'])await assert.rejects(f.bankPayments.record(admin,f.invoice.id,key,{...f.input,reference}),{code:'INVOICE_BANK_PAYMENT_MISMATCH'});
 await assert.rejects(f.bankPayments.record(customer,f.invoice.id,key,f.input),{code:'FORBIDDEN'});
 await assert.rejects(f.bankPayments.record(admin,f.invoice.id,key,{...f.input,bankReceiptConfirmed:false}),{code:'BANK_RECEIPT_CONFIRMATION_REQUIRED'});
 assert.equal(f.current().payment.amountPaidCents,0);
 const paid=await f.bankPayments.record(admin,f.invoice.id,key,f.input);assert.equal(paid.replay,false);assert.equal((await f.bankPayments.record(admin,f.invoice.id,key,f.input)).replay,true);
 const shown=await f.invoices.get(customer,f.invoice.id);assert.equal(shown.status,'paid');assert.equal(shown.paymentReviewCode,undefined);assert.equal(shown.payment!.method,'bank_transfer');
 assert.equal(f.current().payment.manualBankPayment.reference,message);assert.equal((await f.store.list(C.mail)).filter(job=>job.kind==='receipt').length,1);
 assert.deepEqual((await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id),'invoice')).bytes,original.bytes);
 assert.equal(f.emails.length,0,'receipt remains queued until the explicit transport stage');
});
