import {isExactBankMessage} from './bank-message';
import {isVerifiedPayrexxMethod} from './payrexx-method';
import type { BookingInvoice, BookingInvoicePaymentDetails, BookingInvoiceManualOptions, BookingInvoiceCashSummary, ManualPaymentMethod } from './types';
import type { Locale } from '../../integrations/invoices-test/shared/invoice';

export type BookingInvoiceIdentity = { uid: string; getIdToken(): Promise<string> };
export class BookingInvoiceClientError extends Error { constructor(public code: string, public status = 0) { super(code); } }
export type BookingInvoiceBankPaymentInput = { expectedRevision: number; amountCents: number; reference: string; paidDate: string; bankReceiptConfirmed: true; note: string };
export type BookingInvoiceManualPaymentInput = { expectedRevision: number; amountCents: number; paidDate: string; method: ManualPaymentMethod; receiptConfirmed: true; note: string; reference?: string; referenceType?:'NON' };
const locales = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const statuses = ['open', 'overdue', 'paid', 'void', 'partially_refunded', 'refunded'];
const text = (value: unknown, empty = false) => typeof value === 'string' && value.length <= 4000 && (empty || value.trim().length > 0);
const cents = (value: unknown, signed = false) => Number.isSafeInteger(value) && Math.abs(Number(value)) <= 100_000_000 && (signed || Number(value) >= 0);
const date = (value: unknown) => text(value) && Number.isFinite(Date.parse(value as string));
const mod97 = (value: string) => {
  let remainder = 0;
  for (const character of value) for (const digit of (/^[A-Z]$/.test(character) ? String(character.charCodeAt(0) - 55) : character)) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder;
};
/** Validate authenticated payment facts against the exact open invoice; checksum is not ownership verification. */
export function checkedBookingInvoicePaymentDetails(value: unknown, invoice: BookingInvoice): BookingInvoicePaymentDetails {
  const details = value as BookingInvoicePaymentDetails, invalid = () => { throw new BookingInvoiceClientError('INVALID_PAYMENT_DETAILS', 502); };
  if (!details || typeof details !== 'object' || details.invoiceId !== invoice.id || details.number !== invoice.number || details.test !== invoice.test
    || details.currency !== 'CHF' || details.totalCents !== invoice.totalCents || details.dueAt !== invoice.dueAt
    || !['open', 'overdue'].includes(invoice.status) || invoice.payment || invoice.paymentProof || invoice.paymentReviewCode
    || !['SCOR','NON'].includes(details.paymentReferenceType) || details.ibanChecksumValid !== true || details.ownershipVerified !== false
    || details.source !== (invoice.test ? 'test_fixture' : 'owner_supplied') || !details.bank || !text(details.bank.holderName)
    || details.bank.bankName !== undefined && !text(details.bank.bankName)) invalid();
  const iban = details.bank.iban, reference = details.paymentReference;
  if (typeof iban !== 'string' || !/^(?:CH|LI)\d{2}[A-Z0-9]{17}$/.test(iban) || mod97(iban.slice(4) + iban.slice(0, 4)) !== 1
    || (details.paymentReferenceType==='SCOR' ? typeof reference!=='string'||!/^RF\d{2}[A-Z0-9]{1,21}$/.test(reference)||mod97(reference.slice(4)+reference.slice(0,4))!==1||details.paymentMessage!==undefined : reference!==''||!isExactBankMessage(details.paymentMessage))) invalid();
  if (details.canRecordBankPayment !== undefined && typeof details.canRecordBankPayment !== 'boolean') invalid();
  const svgSafe = (svg: unknown) => typeof svg === 'string' && svg.length > 0 && svg.length <= 1_000_000 && /<svg(?:\s|>)/i.test(svg)
    && !/<(?:script|foreignObject|iframe|object|embed|image)\b|\son[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?!#)|url\(\s*["']?(?!#)/i.test(svg);
  if (details.qrSvg !== undefined || details.paymentPartSvg !== undefined || details.qrAmountCents !== undefined) {
    if (!svgSafe(details.qrSvg) || !svgSafe(details.paymentPartSvg) || details.qrAmountCents !== (invoice.test ? 0 : invoice.totalCents)
      || !['DE', 'EN', 'FR', 'IT', 'RM'].includes(details.slipLanguage || '') || details.validation?.ibanChecksumValid !== true
      || details.validation?.referenceChecksumValid !== (details.paymentReferenceType==='NON'?null:true) || details.validation?.ownershipVerified !== false || details.validation?.sixPortalChecked !== false) invalid();
  }
  return details;
}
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
    || !['twint', 'card', 'bank_transfer', 'qr_bill', 'cash', 'twint_direct'].includes(invoice.payment.method) || !['payrexx_signed', 'owner_manual'].includes(invoice.payment.source))) invalid();
  if (invoice.payment && (['cash','twint_direct'].includes(invoice.payment.method) && invoice.payment.source !== 'owner_manual' || invoice.payment.recordedBy !== undefined && (!text(invoice.payment.recordedBy) || invoice.payment.recordedBy.length > 160) || invoice.payment.recordedAt !== undefined && !date(invoice.payment.recordedAt))) invalid();
  if (invoice.paymentProof && (!text(invoice.paymentProof.transactionId) || !cents(invoice.paymentProof.amountCents) || invoice.paymentProof.amountCents <= 0
    || invoice.paymentProof.verifiedAt !== null && !date(invoice.paymentProof.verifiedAt)
    || invoice.paymentProof.method !== undefined && !isVerifiedPayrexxMethod(invoice.paymentProof.method))) invalid();
  if (['paid', 'partially_refunded', 'refunded'].includes(invoice.status) && !invoice.payment && !invoice.paymentProof) invalid();
  if (invoice.status === 'refunded' && invoice.refundedCents !== invoice.totalCents) invalid();
  if (invoice.paymentInstructionsIssued !== undefined && (invoice.paymentInstructionsIssued !== true || !['open', 'overdue'].includes(invoice.status)
    || invoice.payment || invoice.paymentProof || invoice.paymentReviewCode || invoice.receiptReady || invoice.refundedCents !== 0 || invoice.replacementInvoiceId)) invalid();
  if (invoice.canCheckout && (invoice.payment || invoice.paymentProof || invoice.paymentReviewCode || !['open', 'overdue'].includes(invoice.status))) invalid();
  return invoice;
}

export function checkedCashSummary(value: unknown, month: string): BookingInvoiceCashSummary {
  const v = value as BookingInvoiceCashSummary;
  if (!v || v.version !== 1 || v.month !== month || v.basis !== 'issued_at' || v.currency !== 'CHF' || !['live','test'].includes(v.mode) || !date(v.generatedAt)
    || !Array.isArray(v.invoiceIds) || v.invoiceIds.length > 500 || new Set(v.invoiceIds).size !== v.invoiceIds.length || v.invoiceIds.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(id))
    || !v.totals || Object.keys(v.totals).sort().join(',') !== 'overdueCents,pendingCents,receivedCents,refundedCents' || Object.values(v.totals).some(amount => !Number.isSafeInteger(amount) || amount < 0 || amount > 50_000_000_000)
    || v.totals.overdueCents > v.totals.pendingCents || !Number.isSafeInteger(v.excludedTest) || v.excludedTest < 0 || !Number.isSafeInteger(v.excludedReview) || v.excludedReview < 0) throw new BookingInvoiceClientError('INVALID_CASH_DATA',502);
  return v;
}
const cashMonth = (month: string) => { if (!/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(month)) throw new BookingInvoiceClientError('INVALID_CASH_MONTH',400); return month; };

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
  async function request(path: string, options: { body?: unknown; key?: string; document?: boolean; csv?: boolean; revision?: number } = {}) {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    const ensure = () => { if (controller.signal.aborted) throw new BookingInvoiceClientError('REQUEST_TIMEOUT', 408); return assertCurrent(); };
    const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new BookingInvoiceClientError('REQUEST_TIMEOUT', 408)); }, deadlineMs); });
    const work = (async () => {
      const person = ensure(), mutation = options.body !== undefined;
      if (mutation) { if (!prepareMutation) throw new BookingInvoiceClientError('MUTATION_POLICY_REQUIRED'); await prepareMutation(); ensure(); }
      const token = await person.getIdToken(); ensure();
      const response = await fetcher(new URL('/api/kraken-dashboard/invoices' + path, base), { method: mutation ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'strict-origin', signal: controller.signal,
        headers: { Authorization: 'Bearer ' + token, Accept: options.document ? 'application/pdf' : options.csv ? 'text/csv' : 'application/json', ...(mutation ? { 'Content-Type': 'application/json' } : {}), ...(options.key ? { 'Idempotency-Key': options.key } : {}), ...(options.revision ? { 'If-Match': '"' + options.revision + '"' } : {}) }, ...(mutation ? { body: JSON.stringify(options.body) } : {}) });
      ensure();
      if (!response.ok) { const error = await response.json().catch(() => null); ensure(); throw new BookingInvoiceClientError(typeof error?.error?.code === 'string' ? error.error.code : typeof error?.code === 'string' ? error.code : 'INVOICE_REQUEST_FAILED', response.status); }
      if (options.csv) {
        if (!response.headers.get('content-type')?.startsWith('text/csv')) throw new BookingInvoiceClientError('INVALID_CASH_CSV',502);
        const blob = await response.blob(); ensure(); if (!blob.size || blob.size > 4 * 1024 * 1024) throw new BookingInvoiceClientError('INVALID_CASH_CSV',502); return blob;
      }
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
    async cashSummary(month: string): Promise<BookingInvoiceCashSummary> { return checkedCashSummary((await request('/cash-summary?month='+encodeURIComponent(cashMonth(month)))).data,month); },
    async cashExport(month: string): Promise<Blob> { return request('/cash-export?month='+encodeURIComponent(cashMonth(month)),{csv:true}); },
    async manualOptions(invoice: BookingInvoice): Promise<BookingInvoiceManualOptions> {
      const v=(await request(idPath(invoice.id)+'/manual-payment-options')).data as BookingInvoiceManualOptions;
      if(!v||v.invoiceId!==invoice.id||v.expectedRevision!==invoice.bookingRevision||v.amountCents!==invoice.totalCents||!Array.isArray(v.methods)||!v.methods.length||new Set(v.methods).size!==v.methods.length||v.methods.some(method=>!['bank_transfer','cash','twint_direct'].includes(method))||v.referenceType!==undefined&&v.referenceType!=='NON'||v.methods.includes('bank_transfer')&&(v.referenceType==='NON'?!isExactBankMessage(v.reference):typeof v.reference!=='string'||!/^RF\d{2}[A-Z0-9]{1,21}$/.test(v.reference)||mod97(v.reference.slice(4)+v.reference.slice(0,4))!==1))throw new BookingInvoiceClientError('INVALID_MANUAL_PAYMENT_OPTIONS',502); return v;
    },
    async manualPayment(id:string,input:BookingInvoiceManualPaymentInput,key:string):Promise<BookingInvoice>{
      if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1||!cents(input.amountCents)||input.amountCents<=0||!['bank_transfer','cash','twint_direct'].includes(input.method)||input.receiptConfirmed!==true||!/^\d{4}-\d{2}-\d{2}$/.test(input.paidDate)||!date(input.paidDate)||new Date(input.paidDate).toISOString().slice(0,10)!==input.paidDate||typeof input.note!=='string'||input.note.trim().length<3||input.note.length>1000||input.referenceType!==undefined&&input.referenceType!=='NON'||input.method==='bank_transfer'&&(input.referenceType==='NON'?!isExactBankMessage(input.reference):typeof input.reference!=='string'||!/^RF\d{2}[A-Z0-9]{1,21}$/.test(input.reference)||mod97(input.reference.slice(4)+input.reference.slice(0,4))!==1))throw new BookingInvoiceClientError('INVALID_BANK_PAYMENT',400);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))throw new BookingInvoiceClientError('INVALID_IDEMPOTENCY_KEY',400);
      const {referenceType,...body}=input; // Presentation flag is never trusted by the server or posted.
      return checkedBookingInvoice((await request(idPath(id)+'/manual-payment',{body,key,revision:input.expectedRevision})).data);
    },
    async list(): Promise<BookingInvoice[]> { const result = await request(''); if (!Array.isArray(result?.data)) throw new BookingInvoiceClientError('INVALID_INVOICE_DATA', 502); return result.data.map(checkedBookingInvoice); },
    async get(id: string): Promise<BookingInvoice> { return checkedBookingInvoice((await request(idPath(id))).data); },
    async paymentDetails(invoice: BookingInvoice): Promise<BookingInvoicePaymentDetails> { return checkedBookingInvoicePaymentDetails((await request(idPath(invoice.id) + '/payment-details')).data, invoice); },
    async download(id: string, kind: 'invoice' | 'receipt', _locale?: Locale): Promise<Blob> { if (!['invoice', 'receipt'].includes(kind)) throw new BookingInvoiceClientError('INVALID_DOCUMENT_KIND'); return request(idPath(id) + (kind === 'invoice' ? '/pdf' : '/receipt'), { document: true }); },
    async issue(bookingId: string, expectedRevision: number, idempotencyKey: string): Promise<BookingInvoice> {
      idPath(bookingId);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw new BookingInvoiceClientError('INVALID_BOOKING_REVISION');
      if (!/^[A-Za-z0-9._:-]{8,160}$/.test(idempotencyKey)) throw new BookingInvoiceClientError('INVALID_IDEMPOTENCY_KEY');
      return checkedBookingInvoice((await request('/issue', { body: { bookingId, expectedRevision }, key: idempotencyKey, revision: expectedRevision })).data);
    },
    async bankPayment(id: string, input: BookingInvoiceBankPaymentInput, idempotencyKey: string): Promise<BookingInvoice> {
      const path = idPath(id);
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1 || !cents(input.amountCents) || input.amountCents <= 0
        || typeof input.reference !== 'string' || !/^RF\d{2}[A-Z0-9]{1,21}$/.test(input.reference) || mod97(input.reference.slice(4) + input.reference.slice(0, 4)) !== 1
        || !/^\d{4}-\d{2}-\d{2}$/.test(input.paidDate) || !date(input.paidDate) || new Date(input.paidDate).toISOString().slice(0, 10) !== input.paidDate
        || input.bankReceiptConfirmed !== true || typeof input.note !== 'string' || input.note.trim().length < 3 || input.note.length > 1000) throw new BookingInvoiceClientError('INVALID_BANK_PAYMENT');
      if (!/^[A-Za-z0-9._:-]{8,160}$/.test(idempotencyKey)) throw new BookingInvoiceClientError('INVALID_IDEMPOTENCY_KEY');
      return checkedBookingInvoice((await request(path + '/bank-payment', { body: { expectedRevision: input.expectedRevision, amountCents: input.amountCents, reference: input.reference, paidDate: input.paidDate, bankReceiptConfirmed: true, note: input.note.trim() }, key: idempotencyKey, revision: input.expectedRevision })).data);
    },
  };
}
export type BookingInvoiceClient = ReturnType<typeof createBookingInvoiceClient>;
