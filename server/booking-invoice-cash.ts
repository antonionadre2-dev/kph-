import { createHash } from 'node:crypto';
import type { DashboardActor } from './dashboard-service.ts';
import { DashboardError } from './dashboard-domain.ts';
import { DASHBOARD_COLLECTIONS as C, type DashboardStore } from './dashboard-store.ts';
import type { BookingInvoice, BookingInvoiceCashSummary } from '../src/invoicing/types.ts';

export function checkedCashMonth(value: unknown): string {
  if (typeof value !== 'string' || !/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(value)) throw new DashboardError('INVALID_CASH_MONTH', 400);
  return value;
}
const monthOf = (date: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit' }).format(new Date(date));
/** Prevent spreadsheet formula interpretation even after leading whitespace. */
export function cashCsvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[\s\uFEFF]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function createBookingInvoiceCash({ invoices, store, mode, clock = Date.now }: {
  invoices: { list(actor: DashboardActor): Promise<BookingInvoice[]> };
  store: Pick<DashboardStore, 'get'>; mode: string; clock?: () => number;
}) {
  const staff = (actor: DashboardActor) => { if (!actor?.uid || actor.verified !== true || actor.admin !== true) throw new DashboardError('FORBIDDEN', 403); };
  async function read(actor: DashboardActor, input: { month: string }) {
    staff(actor); const month = checkedCashMonth(input?.month);
    if (!['test', 'live'].includes(mode)) throw new DashboardError('CASH_UNAVAILABLE', 503);
    const all = await invoices.list(actor);
    if (all.length > 500) throw new DashboardError('DATASET_LIMIT_REACHED', 503);
    const rows: BookingInvoice[] = []; let excludedTest = 0, excludedReview = 0;
    for (const invoice of all) {
      if (invoice.test !== (mode === 'test')) { excludedTest++; continue; }
      if (!Number.isFinite(Date.parse(invoice.issuedAt))) throw new DashboardError('INVALID_CASH_DATA', 503);
      if (monthOf(invoice.issuedAt) !== month) continue;
      const record = await store.get(C.bookings, invoice.bookingId);
      if (!record || record.bookingId !== invoice.bookingId || record.mode !== mode) throw new DashboardError('INVALID_CASH_DATA', 503);
      const synthetic = /^TEST/i.test(String(record.customer?.name || '')) || String(record.customer?.email || '').trim().toLowerCase() === 'test@example.com' || record.isTest === true || record.dashboard?.isTest === true;
      if (mode === 'live' && synthetic) { excludedTest++; continue; }
      if (invoice.paymentReviewCode) { excludedReview++; continue; }
      for (const amount of [invoice.totalCents, invoice.refundedCents, invoice.payment?.amountCents ?? invoice.paymentProof?.amountCents ?? 0]) if (!Number.isSafeInteger(amount) || amount < 0 || amount > 100_000_000) throw new DashboardError('INVALID_CASH_DATA', 503);
      if (invoice.refundedCents > invoice.totalCents) throw new DashboardError('INVALID_CASH_DATA', 503);
      rows.push(invoice);
    }
    rows.sort((a, b) => a.number.localeCompare(b.number));
    const totals = { receivedCents: 0, pendingCents: 0, overdueCents: 0, refundedCents: 0 };
    for (const invoice of rows) {
      if (['open', 'overdue'].includes(invoice.status)) { totals.pendingCents += invoice.totalCents; if (invoice.status === 'overdue') totals.overdueCents += invoice.totalCents; }
      if (['paid', 'partially_refunded', 'refunded'].includes(invoice.status)) {
        const paid = invoice.payment?.amountCents ?? invoice.paymentProof?.amountCents;
        if (paid !== invoice.totalCents) throw new DashboardError('INVALID_CASH_DATA', 503);
        totals.receivedCents += paid - invoice.refundedCents; totals.refundedCents += invoice.refundedCents;
      }
    }
    if (Object.values(totals).some(amount => !Number.isSafeInteger(amount))) throw new DashboardError('INVALID_CASH_DATA', 503);
    const summary: BookingInvoiceCashSummary = { version: 1, month, basis: 'issued_at', currency: 'CHF', mode: mode as 'live' | 'test', generatedAt: new Date(clock()).toISOString(), invoiceIds: rows.map(row => row.id), totals, excludedTest, excludedReview };
    return { summary, rows };
  }
  return {
    async summary(actor: DashboardActor, input: { month: string }) { return (await read(actor, input)).summary; },
    async export(actor: DashboardActor, input: { month: string }) {
      const { summary, rows } = await read(actor, input);
      const lines: unknown[][] = [['invoice', 'customer', 'issued_at', 'due_at', 'status', 'currency', 'total_chf', 'received_net_chf', 'refunded_chf', 'method', 'payment_date', 'recorded_by']];
      for (const row of rows) lines.push([row.number, row.customer.name, row.issuedAt, row.dueAt, row.status, 'CHF', (row.totalCents / 100).toFixed(2), (((row.payment?.amountCents ?? row.paymentProof?.amountCents ?? 0) - row.refundedCents) / 100).toFixed(2), (row.refundedCents / 100).toFixed(2), row.payment?.method || (row.paymentProof ? 'payrexx' : ''), row.payment?.paidAt || row.paymentProof?.verifiedAt || '', row.payment?.recordedBy || '']);
      lines.push(['TOTAL', '', summary.month, '', '', 'CHF', '', (summary.totals.receivedCents / 100).toFixed(2), (summary.totals.refundedCents / 100).toFixed(2), '', '', '']);
      const content = '\uFEFF' + lines.map(line => line.map(cashCsvCell).join(',')).join('\r\n') + '\r\n';
      return { filename: `kraken-cash-${summary.mode}-${summary.month}.csv`, content, csvHash: createHash('sha256').update(content).digest('hex') };
    },
  };
}
