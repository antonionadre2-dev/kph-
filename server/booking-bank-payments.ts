import {isExactBankMessage} from '../src/invoicing/bank-message.ts';
import { createHash } from 'node:crypto';
import type { DashboardActor } from './dashboard-service.ts';
import { DASHBOARD_COLLECTIONS as C, type DashboardStore } from './dashboard-store.ts';
import { DashboardError, only, text } from './dashboard-domain.ts';
import { BOOKING_INVOICE_COLLECTIONS as IC, type BookingInvoiceMode } from './booking-invoice-store.ts';
import { assertStoredBookingInvoiceAgreement, type StoredBookingInvoice, type BookingInvoiceHead } from './booking-invoices.ts';
import { validateBookingInvoiceBankSnapshot, bookingBankTransferReference } from './booking-bank-config.ts';
import { digest } from './booking-store.ts';
import { notificationForBooking } from './customer-notifications.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const day = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const zurichDay = (value: number | string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
const reject = (code: string, status = 409): never => { throw new DashboardError(code, status); };
const staff = (actor: DashboardActor) => { if (!actor?.uid || actor.verified !== true || actor.admin !== true) reject('FORBIDDEN', 403); };
const parseId = (id: string): BookingInvoiceMode => {
  if (/^R-\d{4}-\d{4,9}$/.test(id)) return 'live';
  if (/^TEST-R-\d{4}-\d{4,9}$/.test(id)) return 'test';
  return reject('INVOICE_NOT_FOUND', 404);
};
const manualMethods = ['bank_transfer', 'cash', 'twint_direct'] as const;
const methodNames = { cash: { de: 'Barzahlung', en: 'Cash', es: 'Efectivo', pt: 'Dinheiro', it: 'Contanti', fr: 'Espèces' }, twint_direct: { de: 'TWINT direkt', en: 'Direct TWINT', es: 'TWINT directo', pt: 'TWINT direto', it: 'TWINT diretto', fr: 'TWINT direct' } };
const methods: Record<string, string> = { de: 'Banküberweisung · manuell bestätigt', en: 'Bank transfer · manually confirmed', es: 'Transferencia bancaria · confirmada manualmente',
  pt: 'Transferência bancária · confirmada manualmente', it: 'Bonifico bancario · confermato manualmente', fr: 'Virement bancaire · confirmé manuellement' };

/** Records an administrator's explicit confirmation of funds already received.
 * Bank transfers, cash and direct TWINT never contact a payment provider here. */
export function createBookingBankPayments({ store, mode, bookingService, clock = Date.now }: {
  store: DashboardStore; mode: string; clock?: () => number;
  bookingService: { runDue(input: { jobId: string; limit: number }): Promise<unknown>; cancelPaymentReminders(id: string, options?: any): Promise<unknown> };
}) {
  function eligible(row: StoredBookingInvoice | null, record: any, head: BookingInvoiceHead | null, invoiceId: string, method = 'bank_transfer') {
    if (!row || row.invoice?.id !== invoiceId || row.invoice?.number !== invoiceId || row.mode !== parseId(invoiceId)
      || row.mode !== mode || row.version !== 1 || row.invoice.status === 'void') reject('INVOICE_BANK_PAYMENT_NOT_AVAILABLE');
    if (row.originalDocumentReady !== true || method === 'bank_transfer' && !row.bankSnapshot) reject('INVOICE_BANK_DETAILS_UNAVAILABLE');
    if (!head || head.invoiceId !== invoiceId || head.agreementHash !== row.agreementHash) reject('INVOICE_AGREEMENT_CHANGED');
    assertStoredBookingInvoiceAgreement(row, record);
    const p = record?.payment, total = row.invoice.totalCents;
    if (record.status !== 'confirmed' || record.scheduling?.status !== 'confirmed' || record.checkout != null || p?.transactionId != null
      || p?.manualBankPayment != null || p?.extraPayment != null || record.workSettlement != null || record.settlementNeedsReview || p?.settlementNeedsReview
      || record.dashboard?.refundRequest != null || Array.isArray(p?.refunds) && p.refunds.length > 0
      || !['awaiting_payment', 'not_started', 'failed'].includes(p?.status) || p.amountPaidCents !== 0 || p.refundedCents !== 0
      || p.totalDueCents !== total || p.initialChargeCents !== total || p.amountDueNowCents !== total || p.outstandingCents !== total) reject('INVOICE_BANK_PAYMENT_NOT_AVAILABLE');
    if (method !== 'bank_transfer') return null;
    try { return validateBookingInvoiceBankSnapshot(row.bankSnapshot, row.invoice.number, row.mode); }
    catch { return reject('INVOICE_BANK_SNAPSHOT_REVIEW_REQUIRED', 503); }
  }
  async function read(invoiceId: string) {
    const selected = parseId(invoiceId), row = await store.get(IC[selected].invoices, invoiceId) as StoredBookingInvoice | null;
    if (!row) return { row: null, record: null, head: null };
    const [record, head] = await Promise.all([store.get(C.bookings, row.invoice.bookingId), store.get(IC[selected].heads, row.invoice.bookingId)]);
    return { row, record, head: head as BookingInvoiceHead | null };
  }
  return {
    async options(actor: DashboardActor, invoiceId: string) {
      staff(actor); const { row, record, head } = await read(invoiceId);
      const methods = manualMethods.filter(method => { try { eligible(row, record, head, invoiceId, method); return true; } catch { return false; } });
      if (!methods.length) reject('INVOICE_BANK_PAYMENT_NOT_AVAILABLE');
      const bank = methods.includes('bank_transfer') ? eligible(row, record, head, invoiceId) : null;
      return { invoiceId, expectedRevision: record.revision, amountCents: row!.invoice.totalCents, methods, ...(bank ? { reference: bookingBankTransferReference(bank), ...(bank.version===2?{referenceType:'NON' as const}:{}) } : {}) };
    },
    async canRecord(actor: DashboardActor, invoiceId: string): Promise<boolean> {
      if (!actor?.verified || !actor.admin) return false;
      try { const { row, record, head } = await read(invoiceId); eligible(row, record, head, invoiceId); return true; }
      catch { return false; }
    },
    async record(actor: DashboardActor, invoiceId: string, key: string, input: any) {
      staff(actor); const selected = parseId(invoiceId);
      if (!uuid.test(key)) reject('INVALID_IDEMPOTENCY_KEY', 400);
      only(input, ['expectedRevision', 'amountCents', 'reference', 'paidDate', 'bankReceiptConfirmed', 'note', 'method', 'receiptConfirmed']);
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) reject('REVISION_CONFLICT', 412);
      if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > 100_000_000) reject('INVALID_BANK_PAYMENT_AMOUNT', 400);
      const method = input.method === undefined ? 'bank_transfer' : input.method;
      if (!manualMethods.includes(method)) reject('INVALID_PAYMENT_METHOD', 400);
      if (method === 'bank_transfer' && !isExactBankMessage(input.reference)) reject('INVALID_BANK_REFERENCE', 400);
      if (!day(input.paidDate)) reject('INVALID_BANK_PAYMENT_DATE', 400);
      if (input.bankReceiptConfirmed !== true && input.receiptConfirmed !== true) reject('BANK_RECEIPT_CONFIRMATION_REQUIRED', 400);
      const payload = { expectedRevision: input.expectedRevision, amountCents: input.amountCents, ...(method === 'bank_transfer' ? { reference: input.reference } : {}), method,
        paidDate: input.paidDate, bankReceiptConfirmed: true, note: text(input.note, 2000, 3) };
      return store.transact(actor.uid, 'invoice-bank-payment:' + invoiceId, key, payload, async tx => {
        const row = await tx.get(IC[selected].invoices, invoiceId) as StoredBookingInvoice | null;
        if (!row) reject('INVOICE_NOT_FOUND', 404);
        const record = await tx.get(C.bookings, row.invoice.bookingId), head = await tx.get(IC[selected].heads, row.invoice.bookingId);
        if (record?.revision !== payload.expectedRevision) reject('REVISION_CONFLICT');
        const bank = eligible(row, record, head, invoiceId, method), now = clock();
        if(method==='bank_transfer'&&bank?.version===1&&!/^RF\d{2}[A-Z0-9]{1,21}$/.test(payload.reference))reject('INVALID_BANK_REFERENCE',400);
        if (payload.amountCents !== row.invoice.totalCents || method === 'bank_transfer' && payload.reference !== (bank?bookingBankTransferReference(bank):undefined)) reject('INVOICE_BANK_PAYMENT_MISMATCH');
        if (payload.paidDate < zurichDay(row.invoice.issuedAt) || payload.paidDate > zurichDay(now)) reject('INVALID_BANK_PAYMENT_DATE', 400);
        const id = 'bank_' + createHash('sha256').update(invoiceId + '\n' + key).digest('hex');
        const proof = { id, invoiceId, amountCents: payload.amountCents, paidAt: payload.paidDate, recordedAt: new Date(now).toISOString(), recordedBy: actor.uid, recordedByName: text(actor.name, 160, 1), method, ...(bank ? { reference: bookingBankTransferReference(bank) } : {}) };
        const next = { ...record, revision: record.revision + 1, payment: { ...record.payment, status: selected === 'test' ? 'test_paid' : 'paid',
          amountPaidCents: payload.amountCents, outstandingCents: 0, manualBankPayment: proof }, email: { ...record.email, receipt: 'queued' } };
        const jobId = `${record.bookingId}:receipt:${id}`;
        const notification = notificationForBooking(next, 'payment_received', `${record.bookingId}:bank-settled:${id}`, {
          paymentDetails: { ...(bank ? { reference: bookingBankTransferReference(bank) } : {}), method: method === 'bank_transfer' ? methods[next.languageSnapshot?.language] || methods.de : methodNames[method][next.languageSnapshot?.language] || methodNames[method].de } });
        // The receipt, audit, idempotent result and canonical payment commit together.
        // Evidence notes and UID stay private; the operator's display name is safe activity data.
        tx.set(C.bookings, record.bookingId, next);
        tx.create(C.audit, id, { id, action: 'bank_payment_received', bookingId: record.bookingId, ownerUid: null, private: true,
          actor: actor.uid, actorName: proof.recordedByName, createdAt: proof.recordedAt, isTest: selected === 'test', revision: next.revision,
          invoiceId, amountCents: payload.amountCents, method, ...(bank ? { reference: bookingBankTransferReference(bank) } : {}), paidDate: payload.paidDate, note: payload.note });
        tx.create(C.mail, digest(jobId), { id: jobId, bookingId: record.bookingId, kind: 'receipt', status: 'queued', dueAt: now, createdAt: now,
          notification, manualBankPaymentId: id });
        return { data: { invoiceId, bookingId: record.bookingId, revision: next.revision }, effect: { kind: 'bank_receipt', bookingId: record.bookingId, jobId } };
      });
    },
    async after(effect: any) {
      if (effect?.kind !== 'bank_receipt') return;
      try { await bookingService.cancelPaymentReminders(effect.bookingId); }
      finally { await bookingService.runDue({ jobId: effect.jobId, limit: 1 }); }
    },
  };
}
