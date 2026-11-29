import type { BookingInvoice } from './types';
import type { Locale } from '../../integrations/invoices-test/shared/invoice';

export type BookingInvoiceIdentity = { uid: string; getIdToken(): Promise<string> };
export class BookingInvoiceClientError extends Error { constructor(public code: string, public status = 0) { super(code); } }
const locales = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const statuses = ['open', 'overdue', 'paid', 'void', 'partially_refunded', 'refunded'];
const text = (value: unknown, empty = false) => typeof value === 'string' && value.length <= 4000 && (empty || value.trim().length > 0);
const cents = (value: unknown, signed = false) => Number.isSafeInteger(value) && Math.abs(Number(value)) <= 100_000_000 && (signed || Number(value) >= 0);
const date = (value: unknown) => text(value) && Number.isFinite(Date.parse(value as string));
export function checkedBookingInvoice(value: unknown): BookingInvoice {
  const invoice = value as BookingInvoice, invalid = () => { throw new BookingInvoiceClientError('INVALID_INVOICE_DATA', 502); };
  if (!invoice || typeof invoice !== 'object' || !/^[A-Za-z0-9_-]{1,160}$/.test(invoice.id)
    || typeof invoice.test !== 'boolean' || !(invoice.test ? /^TEST-R-\d{4}-\d{4,}$/ : /^R-\d{4}-\d{4,}$/).test(invoice.number)
    || !text(invoice.bookingId) || !text(invoice.customerId) || !locales.includes(invoice.locale) || invoice.currency !== 'CHF'
    || !statuses.includes(invoice.status) || !cents(invoice.totalCents) || invoice.totalCents <= 0 || !cents(invoice.refundedCents)
    || invoice.refundedCents > invoice.totalCents || ![invoice.serviceDate, invoice.issuedAt, invoice.dueAt].every(date)
    || !Number.isSafeInteger(invoice.bookingRevision) || invoice.bookingRevision < 1 || typeof invoice.canCheckout !== 'boolean') invalid();
  for (const ready of ['documentReady', 'receiptReady'] as const) if (invoice[ready] !== undefined && typeof invoice[ready] !== 'boolean') invalid();
  for (const address of [invoice.customer, invoice.serviceAddress]) if (!address || !['name', 'street', 'houseNumber', 'postalCode', 'city', 'country'].every(key => text((address as any)[key], key === 'houseNumber'))) invalid();
  if (!invoice.serviceName || !locales.every(locale => text(invoice.serviceName[locale as Locale])) || !Array.isArray(invoice.lines) || !invoice.lines.length || invoice.lines.length > 200) invalid();
  let total = 0;
  for (const line of invoice.lines) {
    if (!line || !Number.isFinite(line.quantity) || line.quantity <= 0 || !cents(line.unitCents, true) || !cents(line.totalCents, true)
      || Math.round(line.quantity * line.unitCents) !== line.totalCents || !line.description || !locales.every(locale => text(line.description[locale as Locale]))) invalid();
    total += line.totalCents;
  }
  if (!Number.isSafeInteger(total) || total !== invoice.totalCents) invalid();
  if (invoice.payment && (!text(invoice.payment.id) || invoice.payment.amountCents !== invoice.totalCents || !date(invoice.payment.paidAt)
    || !['twint', 'card', 'bank_transfer', 'qr_bill'].includes(invoice.payment.method) || !['payrexx_signed', 'owner_manual'].includes(invoice.payment.source))) invalid();
  if (invoice.paymentProof && (!text(invoice.paymentProof.transactionId) || !cents(invoice.paymentProof.amountCents) || invoice.paymentProof.amountCents <= 0
    || invoice.paymentProof.verifiedAt !== null && !date(invoice.paymentProof.verifiedAt))) invalid();
  if (['paid', 'partially_refunded', 'refunded'].includes(invoice.status) && !invoice.payment && !invoice.paymentProof) invalid();
  if (invoice.status === 'refunded' && invoice.refundedCents !== invoice.totalCents) invalid();
  if (invoice.canCheckout && (invoice.payment || invoice.paymentProof || invoice.paymentReviewCode || !['open', 'overdue'].includes(invoice.status))) invalid();
  return invoice;
}

/** Existing Firebase identity and host CSRF policy only. No invoice or payment is created by a GET. */
export function createBookingInvoiceClient({ uid, identity, origin, prepareMutation, fetcher = fetch, deadlineMs = 15000 }: {
  uid: string; identity(): BookingInvoiceIdentity | null; origin: string; prepareMutation?(): Promise<void>; fetcher?: typeof fetch; deadlineMs?: number;
}) {
  const base = new URL(origin);
  if (base.username || base.password || base.pathname !== '/' || base.search || base.hash
    || base.protocol !== 'https:' && !(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))
    || typeof window !== 'undefined' && base.origin !== window.location.origin) throw new BookingInvoiceClientError('INVALID_ORIGIN');
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 30000) throw new BookingInvoiceClientError('INVALID_REQUEST_DEADLINE');
  const assertCurrent = () => { const person = identity(); if (!uid || person?.uid !== uid) throw new BookingInvoiceClientError('SESSION_CHANGED', 401); return person; };
  const idPath = (id: string) => { if (!/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw new BookingInvoiceClientError('INVALID_INVOICE_ID'); return '/' + encodeURIComponent(id); };
  async function request(path: string, options: { body?: unknown; key?: string; document?: boolean; revision?: number } = {}) {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    const ensure = () => { if (controller.signal.aborted) throw new BookingInvoiceClientError('REQUEST_TIMEOUT', 408); return assertCurrent(); };
    const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new BookingInvoiceClientError('REQUEST_TIMEOUT', 408)); }, deadlineMs); });
    const work = (async () => {
      const person = ensure(), mutation = options.body !== undefined;
      if (mutation) { if (!prepareMutation) throw new BookingInvoiceClientError('MUTATION_POLICY_REQUIRED'); await prepareMutation(); ensure(); }
      const token = await person.getIdToken(); ensure();
      const response = await fetcher(new URL('/api/kraken-dashboard/invoices' + path, base), { method: mutation ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'strict-origin', signal: controller.signal,
        headers: { Authorization: 'Bearer ' + token, Accept: options.document ? 'application/pdf' : 'application/json', ...(mutation ? { 'Content-Type': 'application/json' } : {}), ...(options.key ? { 'Idempotency-Key': options.key } : {}), ...(options.revision ? { 'If-Match': '"' + options.revision + '"' } : {}) }, ...(mutation ? { body: JSON.stringify(options.body) } : {}) });
      ensure();
      if (!response.ok) { const error = await response.json().catch(() => null); ensure(); throw new BookingInvoiceClientError(typeof error?.error?.code === 'string' ? error.error.code : typeof error?.code === 'string' ? error.code : 'INVOICE_REQUEST_FAILED', response.status); }
      if (options.document) {
        if (!response.headers.get('content-type')?.startsWith('application/pdf')) throw new BookingInvoiceClientError('INVALID_DOCUMENT', 502);
        const blob = await response.blob(); ensure();
        if (!blob.size || blob.size > 20 * 1024 * 1024 || await blob.slice(0, 5).text() !== '%PDF-') throw new BookingInvoiceClientError('INVALID_DOCUMENT', 502);
        ensure(); return blob;
      }
      const result = await response.json(); ensure(); return result;
    })();
    try { return await Promise.race([work, deadline]); } finally { if (timer) clearTimeout(timer); }
  }
  return {
    async list(): Promise<BookingInvoice[]> { const result = await request(''); if (!Array.isArray(result?.data)) throw new BookingInvoiceClientError('INVALID_INVOICE_DATA', 502); return result.data.map(checkedBookingInvoice); },
    async get(id: string): Promise<BookingInvoice> { return checkedBookingInvoice((await request(idPath(id))).data); },
    async download(id: string, kind: 'invoice' | 'receipt', _locale?: Locale): Promise<Blob> { if (!['invoice', 'receipt'].includes(kind)) throw new BookingInvoiceClientError('INVALID_DOCUMENT_KIND'); return request(idPath(id) + (kind === 'invoice' ? '/pdf' : '/receipt'), { document: true }); },
    async issue(bookingId: string, expectedRevision: number, idempotencyKey: string): Promise<BookingInvoice> {
      idPath(bookingId);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw new BookingInvoiceClientError('INVALID_BOOKING_REVISION');
      if (!/^[A-Za-z0-9._:-]{8,160}$/.test(idempotencyKey)) throw new BookingInvoiceClientError('INVALID_IDEMPOTENCY_KEY');
      return checkedBookingInvoice((await request('/issue', { body: { bookingId, expectedRevision }, key: idempotencyKey, revision: expectedRevision })).data);
    },
  };
}
export type BookingInvoiceClient = ReturnType<typeof createBookingInvoiceClient>;
