import { createHash } from 'node:crypto';
import type { Invoice, InvoiceLine, Address, Locale } from '../integrations/invoices-test/shared/invoice';
import type { BookingInvoice, BookingBankConfiguration, BookingInvoiceBankSnapshot, BookingInvoicePaymentDetails } from '../src/invoicing/types.ts';
import type { DashboardActor } from './dashboard-service.ts';
import type { BookingInvoiceMode, BookingInvoiceStore } from './booking-invoice-store.ts';
import { usesFullPrepayment } from '../src/booking/fullPrepayment.ts';
import { termsMetadata } from '../src/legal/terms-registry.ts';
import { getImpressumDocument } from '../src/legal/impressum-document.ts';
import { bookingAppointmentStart } from './customer-notifications.ts';
import { languageForBackgroundEmail } from '../integrations/email-collection/language.mjs';
import { serviceName } from '../src/booking/serviceNames.ts';
import {isVerifiedPayrexxMethod} from '../src/invoicing/payrexx-method.ts';
import { bookingLineLabel } from '../src/booking/uiCopy.ts';
import { captureBookingInvoiceBankSnapshot, validateBookingBankConfiguration, validateBookingInvoiceBankSnapshot, bookingBankTransferReference } from './booking-bank-config.ts';
import { matchesInvoicePaymentInstructions } from './invoice-payment-instructions.ts';

const locales: Locale[] = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const maxCents = 100_000_000;
type Data = Record<string, any>;
const clone = <T>(value: T): T => structuredClone(value);
const object = (value: unknown): value is Data => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max = 4000, empty = false): value is string => typeof value === 'string' && value.length <= max && (empty || !!value.trim()) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const cents = (value: unknown, signed = false): value is number => Number.isSafeInteger(value) && Math.abs(Number(value)) <= maxCents && (signed || Number(value) >= 0);
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const iso = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const dateOnly = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
function canonical(value: any): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (object(value)) return '{' + Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  return JSON.stringify(value);
}
const hash = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
export class BookingInvoiceError extends Error {
  constructor(public code: string, public status = 400) { super(code); this.name = 'BookingInvoiceError'; }
}
function fail(code: string, status = 409): never { throw new BookingInvoiceError(code, status); }
export interface BookingInvoiceIssuerSnapshot {
  companyName: string; owner: string; address: string; uid: string; email: string; phone: string; updatedAt: string;
}
export interface BookingInvoiceDocumentSource {
  invoice: BookingInvoice; issuerSnapshot: BookingInvoiceIssuerSnapshot; agreementHash: string; documentVersion: 1;
  brandingVersion?: 1 | 2;
  /** Current customer communication snapshot; never part of the original document identity. */
  communicationLocale?: Locale;
  issuanceSnapshot?: { status: BookingInvoice['status']; paymentProof?: BookingInvoice['paymentProof']; payment?: BookingInvoice['payment']; refundedCents: number };
  bankSnapshot?: BookingInvoiceBankSnapshot;
}
export interface StoredBookingInvoice {
  version: 1; invoice: Invoice; ownerUid: string | null; mode: BookingInvoiceMode;
  agreementHash: string; issuerSnapshot: BookingInvoiceIssuerSnapshot;
  issuanceSnapshot?: BookingInvoiceDocumentSource['issuanceSnapshot'];
  originalDocumentReady?: boolean;
  brandingVersion?: 1 | 2;
  bankSnapshot?: BookingInvoiceBankSnapshot;
  source: { bookingRevision: number; quoteRevision: number; confirmedAt: number; termsVersion: string; termsDocumentSha256: string; pricingVersion: string; lines: unknown[] };
}
export interface BookingInvoiceHead { invoiceId: string; agreementHash: string; captureRevision: number; }
interface Agreement {
  mode: BookingInvoiceMode; ownerUid: string | null; financial: Omit<Invoice, 'id' | 'number' | 'issuedAt' | 'status' | 'refundedCents' | 'test'>;
  source: StoredBookingInvoice['source']; agreementHash: string;
}
function authorized(actor: DashboardActor) { if (!actor?.uid || actor.verified !== true) fail('EMAIL_VERIFICATION_REQUIRED', 403); }
function own(actor: DashboardActor, row: StoredBookingInvoice, booking?: any) {
  authorized(actor);
  if (!actor.admin && (row.ownerUid !== null && row.ownerUid !== actor.uid
    || row.ownerUid === null && booking?.ownerUid !== actor.uid
    || booking && booking.ownerUid !== actor.uid)) fail('INVOICE_NOT_FOUND', 404);
}
function modeOf(record: Data): BookingInvoiceMode {
  if (!['live', 'test'].includes(record.mode) || record.mode === 'live' && (record.isTest === true || record.dashboard?.isTest === true)) fail('INVOICE_INVALID_MODE');
  return record.mode;
}

/** Independent production mapping of a saved agreement; no TEST service, current
 * tariff calculation, provider credentials or browser amounts are involved. */
function agreement(record: any): Agreement {
  if (!object(record) || !validId(record.bookingId) || !positive(record.revision) || !positive(record.quoteRevision)
    || !positive(record.confirmedAt) || !text(record.confirmedBy, 128)) fail('INVOICE_CONFIRMED_BOOKING_REQUIRED');
  const mode = modeOf(record);
  if (!['confirmed', 'in_progress', 'completed'].includes(record.status) || !['confirmed', 'completed'].includes(record.scheduling?.status)
    || record.scheduling.timeZone !== 'Europe/Zurich' || record.dashboard?.requiresCustomerAcceptance === true || record.dashboard?.proposal != null) fail('INVOICE_CONFIRMED_BOOKING_REQUIRED');
  if (!usesFullPrepayment(record) || record.payment?.model !== 'full_prepayment') fail('INVOICE_LEGACY_REVIEW_REQUIRED');
  const acceptance = record.termsAcceptance, metadata = object(acceptance) && locales.includes(acceptance.language) ? termsMetadata(record.termsVersion, acceptance.language) : null;
  if (!metadata || acceptance.version !== record.termsVersion || acceptance.documentSha256 !== metadata.sha256
    || !positive(acceptance.acceptedAt) || acceptance.acceptedAt > record.confirmedAt) fail('INVOICE_TERMS_REVIEW_REQUIRED');
  let locale: Locale, serviceDate: string;
  try { locale = languageForBackgroundEmail(record.languageSnapshot) as Locale; serviceDate = bookingAppointmentStart(record)!; }
  catch { return fail('INVOICE_SNAPSHOT_REVIEW_REQUIRED'); }
  if (!iso(serviceDate) || Date.parse(serviceDate) <= record.confirmedAt || !iso(record.payment.paymentDueAt)
    || Date.parse(record.payment.paymentDueAt) < record.confirmedAt || Date.parse(record.payment.paymentDueAt) > Date.parse(serviceDate)) fail('INVOICE_DATE_REVIEW_REQUIRED');
  const quote = record.quote, payment = record.payment;
  if (!object(quote) || quote.currency !== 'CHF' || !text(quote.pricingVersion, 128) || !['fixed', 'estimate'].includes(quote.priceType)
    || !Array.isArray(quote.manualReviewReasons) || quote.manualReviewReasons.length || quote.taxStatus !== 'not_registered' || quote.vatCents !== 0
    || !cents(quote.totalCents) || quote.totalCents <= 0 || quote.totalPayableCents !== quote.totalCents || quote.subtotalCents !== quote.totalCents
    || !cents(payment.totalDueCents) || payment.totalDueCents <= 0 || payment.initialChargeCents !== payment.totalDueCents
    || !Array.isArray(quote.lines) || !quote.lines.length || quote.lines.length > 200) fail('INVOICE_AMOUNT_REVIEW_REQUIRED');
  if (!object(record.selection) || !['windows', 'endOfTenancy', 'regular', 'moving', 'construction'].includes(record.selection.service)
    || quote.service !== record.selection.service) fail('INVOICE_SNAPSHOT_REVIEW_REQUIRED');
  let multiplier = 1;
  if (payment.billingMode === 'monthly') {
    const p = payment.billingPeriod, validDay = (day: unknown) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
      && Number.isFinite(Date.parse(day + 'T00:00:00Z')) && new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day;
    if (!object(p) || !validDay(p.start) || !validDay(p.end) || p.start > p.end || p.start.slice(0, 7) !== p.end.slice(0, 7)
      || record.scheduling.date < p.start || record.scheduling.date > p.end || record.selection.service !== 'regular' || record.selection.frequency === 'once'
      || !positive(p.visits) || p.visits > 31 || !cents(p.unitPriceCents) || p.unitPriceCents <= 0 || p.unitPriceCents * p.visits !== payment.totalDueCents
      || p.totalCents !== payment.totalDueCents) fail('INVOICE_BILLING_PERIOD_REVIEW_REQUIRED');
    if (quote.totalCents !== payment.totalDueCents) multiplier = p.visits;
  } else if (payment.billingMode !== 'single' || payment.billingPeriod != null) fail('INVOICE_BILLING_PERIOD_REVIEW_REQUIRED');
  if (quote.totalCents * multiplier !== payment.totalDueCents || quote.lines.reduce((total: number, line: any) => total + line.totalCents, 0) !== quote.totalCents
    || record.dashboard && (!object(record.dashboard.confirmedPrice) || record.dashboard.confirmedPrice.currency !== 'CHF'
      || record.dashboard.confirmedPrice.totalCents !== payment.totalDueCents || record.dashboard.confirmedPrice.pricingVersion !== quote.pricingVersion)) fail('INVOICE_AMOUNT_REVIEW_REQUIRED');
  const lines: InvoiceLine[] = quote.lines.map((line: any) => {
    if (!object(line) || !text(line.id, 128) || !text(line.label, 4000, true) || typeof line.quantity !== 'number' || !Number.isFinite(line.quantity)
      || line.quantity <= 0 || line.quantity > 1_000_000 || !cents(line.unitPriceCents, true) || !cents(line.totalCents, true)) fail('INVOICE_LINES_REVIEW_REQUIRED');
    const capped = line.id === 'eot-extra-area' && line.params?.capped === true;
    if (!capped && Math.round(line.quantity * line.unitPriceCents) !== line.totalCents) fail('INVOICE_LINES_REVIEW_REQUIRED');
    const description = Object.fromEntries(locales.map(language => [language, bookingLineLabel(language, { id: line.id,
      label: line.label || serviceName(language, record.selection), unitPriceCents: line.unitPriceCents, totalCents: line.totalCents, params: line.params })])) as Record<Locale, string>;
    if (locales.some(language => !text(description[language], 6000))) fail('INVOICE_LINES_REVIEW_REQUIRED');
    const quantity = capped ? multiplier : line.quantity * multiplier, unitCents = capped ? line.totalCents : line.unitPriceCents, totalCents = line.totalCents * multiplier;
    if (!cents(totalCents, true) || Math.round(quantity * unitCents) !== totalCents) fail('INVOICE_LINES_REVIEW_REQUIRED');
    return { description, quantity, unitCents, totalCents };
  });
  if (lines.reduce((total, line) => total + line.totalCents, 0) !== payment.totalDueCents) fail('INVOICE_AMOUNT_REVIEW_REQUIRED');
  const c = record.customer;
  if (!object(c) || !text(c.name, 120) || !text(c.address, 200) || typeof c.postalCode !== 'string' || !/^\d{4}$/.test(c.postalCode) || !text(c.city, 100)) fail('INVOICE_ADDRESS_REVIEW_REQUIRED');
  let address: Address = { name: c.name, street: c.address, houseNumber: '', postalCode: c.postalCode, city: c.city, country: 'CH' };
  const property = record.dashboard?.propertySnapshot;
  if (property && text(property.street, 200) && text(property.number, 32, true) && `${property.street} ${property.number}`.trim() === c.address.trim()
    && property.postalCode === c.postalCode && property.city === c.city) address = { ...address, street: property.street, houseNumber: property.number };
  const ownerUid = record.ownerUid === undefined ? null : validId(record.ownerUid) ? record.ownerUid : fail('INVOICE_INVALID_OWNER');
  const financial = { bookingId: record.bookingId, customerId: ownerUid || `guest:${hash(c.email || record.bookingId).slice(0, 24)}`, locale,
    customer: { ...address }, serviceAddress: { ...address }, serviceName: Object.fromEntries(locales.map(language => [language, serviceName(language, record.selection)])) as Record<Locale, string>,
    serviceDate, dueAt: payment.paymentDueAt, currency: 'CHF' as const, lines, totalCents: payment.totalDueCents };
  const source = { bookingRevision: record.revision, quoteRevision: record.quoteRevision, confirmedAt: record.confirmedAt, termsVersion: record.termsVersion,
    termsDocumentSha256: acceptance.documentSha256, pricingVersion: quote.pricingVersion, lines: clone(quote.lines) };
  // Raw tariff lines and period are part of the identity; a technical revision is not.
  // Communication locale, later server-owned guest linking and generated labels
  // do not change the commercial agreement. Original translations stay frozen in
  // the stored invoice; the raw approved lines and real bill-to data remain bound.
  const { locale: _communicationLocale, customerId: _technicalCustomerId, serviceName: _translatedName, lines: renderedLines, ...financialIdentity } = financial;
  const period = payment.billingPeriod;
  const agreementHash = hash({ financial: { ...financialIdentity, lines: renderedLines.map(({ description: _description, ...numbers }) => numbers) },
    quoteRevision: source.quoteRevision, termsVersion: source.termsVersion, termsDocumentSha256: source.termsDocumentSha256,
    pricingVersion: source.pricingVersion, lines: source.lines,
    billingPeriod: period ? { start: period.start, end: period.end, visits: period.visits, unitPriceCents: period.unitPriceCents, totalCents: period.totalCents } : null });
  return { mode, ownerUid, financial, source, agreementHash };
}

/** Server-only financial binding for mutations sharing the canonical booking
 * transaction. Technical profile links/revisions do not change the agreement. */
export function assertStoredBookingInvoiceAgreement(row: StoredBookingInvoice, record: unknown): void {
  const selected = agreement(record);
  if (selected.mode !== row.mode || selected.agreementHash !== row.agreementHash
    || selected.financial.bookingId !== row.invoice.bookingId || selected.financial.totalCents !== row.invoice.totalCents
    || row.invoice.test !== (selected.mode === 'test') || row.ownerUid !== null && row.ownerUid !== selected.ownerUid) fail('INVOICE_AGREEMENT_CHANGED');
}

/** Transaction-local guard for the internal invoice checkout connector. */
export function assertBookingInvoiceCheckoutBinding(source: BookingInvoiceDocumentSource, record: unknown): void {
  const selected=agreement(record);
  if(source.agreementHash!==selected.agreementHash||source.invoice.bookingId!==selected.financial.bookingId
    ||source.invoice.totalCents!==selected.financial.totalCents||source.invoice.test!==(selected.mode==='test'))fail('INVOICE_AGREEMENT_CHANGED');
}

export function createBookingInvoicesService({ store, bookingService, mode, clock = Date.now, bankConfiguration }: {
  store: BookingInvoiceStore; bookingService: { canCheckout(record: any): boolean; canCheckoutInvoice?(record:any):boolean }; mode: string; clock?: () => number;
  bankConfiguration?: BookingBankConfiguration | null;
}) {
  // Bank configuration is optional and isolated: malformed settings must never
  // disable existing bookings, payment verification or invoice issuance.
  let configuredBank: BookingBankConfiguration | null = null;
  try { configuredBank = bankConfiguration ? validateBookingBankConfiguration(bankConfiguration) : null; } catch { /* bank disabled */ }
  const issuerSnapshot = (): BookingInvoiceIssuerSnapshot => { const c = getImpressumDocument('de').common;
    return { companyName: c.companyName, owner: c.owner, address: c.address, uid: c.uid, email: c.email, phone: c.phone, updatedAt: c.updatedAt }; };
  const parseId = (id: string): BookingInvoiceMode => {
    if (/^R-\d{4}-\d{4,}$/.test(id)) return 'live'; if (/^TEST-R-\d{4}-\d{4,}$/.test(id)) return 'test';
    return fail('INVOICE_NOT_FOUND', 404);
  };
  function project(row: StoredBookingInvoice, record: any): BookingInvoice {
    const invoice: BookingInvoice = { ...clone(row.invoice), bookingRevision: positive(record?.revision) ? record.revision : row.source.bookingRevision,
      canCheckout: false, receiptReady: false, documentReady: row.originalDocumentReady === true };
    delete invoice.paymentInstructionsIssued;
    if (row.ownerUid === null && validId(record?.ownerUid)) invoice.customerId = record.ownerUid;
    if (invoice.status === 'void') return invoice;
    let current: Agreement | null = null;
    try { current = agreement(record); } catch { /* Keep the issued document; never invent a fresh agreement. */ }
    const p = record?.payment;
    const review = !record ? 'BOOKING_SOURCE_UNAVAILABLE' : record.mode !== row.mode ? 'PAYMENT_MODE_REVIEW_REQUIRED'
      : record.dashboard?.requiresCustomerAcceptance || record.dashboard?.proposal ? 'CONFIRMED_PROPOSAL_PENDING'
      : !current && record.status !== 'cancelled' ? 'INVOICE_AGREEMENT_REVIEW_REQUIRED'
      : current && current.agreementHash !== row.agreementHash ? 'INVOICE_AGREEMENT_CHANGED'
      : ['reconciliation_required', 'chargeback', 'disputed'].includes(p?.status) || record.settlementNeedsReview ? 'PAYMENT_RECONCILIATION_REQUIRED'
      : ['creating', 'unknown', 'review_required'].includes(record.checkout?.status) ? 'PAYMENT_CHECKOUT_REVIEW_REQUIRED'
      : record.dashboard?.refundRequest && ['queued', 'processing', 'unknown'].includes(record.dashboard.refundRequest.status)
        || Array.isArray(p?.refunds) && p.refunds.some((refund: any) => ['creating', 'pending', 'unknown'].includes(refund.status)) ? 'REFUND_REVIEW_REQUIRED' : null;
    if (review) { invoice.status = 'open'; invoice.paymentReviewCode = review; return invoice; }
    if (p?.manualBankPayment !== undefined) {
      const manual = p.manualBankPayment;
      let bank: BookingInvoiceBankSnapshot | null = null;
      try { if (row.bankSnapshot) bank = validateBookingInvoiceBankSnapshot(row.bankSnapshot, invoice.number, row.mode); } catch { /* require manual review */ }
      const exactStatus = row.mode === 'live' ? 'paid' : 'test_paid';
      const method = manual?.method || 'bank_transfer';
      if (!['bank_transfer', 'cash', 'twint_direct'].includes(method) || method === 'bank_transfer' && !bank || !object(manual) || !validId(manual.id) || manual.invoiceId !== invoice.id || manual.amountCents !== invoice.totalCents
        || method === 'bank_transfer' && manual.reference !== (bank?bookingBankTransferReference(bank):undefined) || !dateOnly(manual.paidAt) || !iso(manual.recordedAt) || !validId(manual.recordedBy)
        || manual.paidAt > new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(manual.recordedAt))
        || Date.parse(manual.recordedAt) > clock()
        || p.status !== exactStatus || p.amountPaidCents !== invoice.totalCents || p.refundedCents !== 0
        || p.totalDueCents !== invoice.totalCents || p.amountDueNowCents !== invoice.totalCents || p.transactionId || record.checkout != null || p.extraPayment != null) {
        invoice.status = 'open'; invoice.paymentReviewCode = 'MANUAL_BANK_PAYMENT_REVIEW_REQUIRED'; return invoice;
      }
      invoice.status = 'paid'; invoice.refundedCents = 0; invoice.receiptReady = true;
      invoice.payment = { id: manual.id, amountCents: manual.amountCents, method, paidAt: manual.paidAt, source: 'owner_manual', ...(typeof manual.recordedByName === 'string' && manual.recordedByName.trim() ? { recordedBy: manual.recordedByName, recordedAt: manual.recordedAt } : {}) };
      return invoice;
    }
    const paidStatus = row.mode === 'live' ? 'paid' : 'test_paid';
    const settled = [paidStatus, 'refunded', 'partially_refunded'].includes(p?.status);
    const extra = p?.extraPayment;
    const paid = cents(p?.amountPaidCents) && (p.amountPaidCents === invoice.totalCents || extra && [paidStatus].includes(extra.status)
      && cents(extra.amountCents) && p.amountPaidCents - extra.amountCents === invoice.totalCents);
    const refunded = cents(p?.refundedCents) && p.refundedCents <= invoice.totalCents ? p.refundedCents : null;
    const refundConsistent = p?.status === 'refunded' ? refunded === invoice.totalCents
      : p?.status === 'partially_refunded' ? refunded !== null && refunded > 0 && refunded < invoice.totalCents : refunded === 0;
    if (settled && paid && refunded !== null && refundConsistent && /^[1-9]\d*$/.test(String(p.transactionId || '')) && positive(Number(p.transactionId))) {
      invoice.refundedCents = refunded;
      invoice.status = refunded === invoice.totalCents ? 'refunded' : refunded > 0 ? 'partially_refunded' : 'paid';
      invoice.paymentProof = { transactionId: String(p.transactionId), amountCents: invoice.totalCents,
        ...(isVerifiedPayrexxMethod(p.paymentMethod) ? {method: p.paymentMethod} : {}),
        verifiedAt: positive(record.lastVerifiedAt) && Number.isFinite(new Date(record.lastVerifiedAt).getTime()) ? new Date(record.lastVerifiedAt).toISOString() : null };
      invoice.receiptReady = true;
    } else if (settled || (p?.amountPaidCents || 0) > 0 || (p?.refundedCents || 0) > 0 || ['paid', 'test_paid'].includes(p?.status)) {
      invoice.status = 'open'; invoice.paymentReviewCode = 'PAYMENT_AMOUNT_REVIEW_REQUIRED';
    } else if (record.status === 'cancelled' || record.status === 'expired') {
      invoice.status = 'void'; invoice.voidReason = 'BOOKING_CANCELLED';
    } else {
      invoice.status = Date.parse(invoice.dueAt) < clock() ? 'overdue' : 'open';
      invoice.canCheckout = ['confirmed','in_progress','completed'].includes(record.status) && row.mode === mode && !!current && current.agreementHash === row.agreementHash && p?.totalDueCents === invoice.totalCents
        && p?.amountDueNowCents === invoice.totalCents && p?.amountPaidCents === 0 && p?.refundedCents === 0 && (bookingService.canCheckoutInvoice?bookingService.canCheckoutInvoice(record):bookingService.canCheckout(record));
      if (p?.status === 'pending' && p.transactionId) invoice.canCheckout = false;
      if (!invoice.replacementInvoiceId && !invoice.payment && !invoice.paymentProof
        && !record.tokenRevoked && invoice.test === (row.mode === 'test') && record.bookingId === invoice.bookingId
        && p?.totalDueCents === invoice.totalCents && p?.amountDueNowCents === invoice.totalCents
        && p?.amountPaidCents === 0 && p?.refundedCents === 0 && !p.transactionId
        && ['awaiting_payment', 'not_started', 'failed', 'cancelled', 'expired'].includes(p?.status)
        && matchesInvoicePaymentInstructions(record.invoicePaymentInstructions, {
          invoiceId: invoice.id, agreementHash: row.agreementHash, documentVersion: row.version, mode: row.mode, totalCents: invoice.totalCents,
        })) invoice.paymentInstructionsIssued = true;
    }
    return invoice;
  }
  function projectedSource(row:StoredBookingInvoice,booking:any):BookingInvoiceDocumentSource {
    let communicationLocale: Locale | undefined;
    try { communicationLocale = languageForBackgroundEmail(booking?.languageSnapshot) as Locale; } catch { /* Callers requiring a communication language fail closed. */ }
    return { invoice: project(row, booking), issuerSnapshot: clone(row.issuerSnapshot), agreementHash: row.agreementHash, documentVersion: 1,
      ...(row.brandingVersion === 1 || row.brandingVersion === 2 ? { brandingVersion: row.brandingVersion } : {}),
      ...(communicationLocale ? { communicationLocale } : {}),
      ...(row.issuanceSnapshot ? { issuanceSnapshot: clone(row.issuanceSnapshot) } : {}),
      ...(row.bankSnapshot ? { bankSnapshot: clone(row.bankSnapshot) } : {}) };
  }
  async function source(id: string, actor?: DashboardActor): Promise<BookingInvoiceDocumentSource> {
    const row = await store.get(parseId(id), id); if (!row) return fail('INVOICE_NOT_FOUND', 404);
    const booking = await store.getBooking(row.invoice.bookingId); if (actor) own(actor, row, booking);
    return projectedSource(row,booking);
  }
  async function paymentAccessSource(id:string):Promise<{source:BookingInvoiceDocumentSource;record:any}> {
    const selectedMode=parseId(id);
    if(selectedMode!==mode)return fail('INVOICE_NOT_FOUND',404);
    return store.transact(async tx=>{
      const row=await tx.get<StoredBookingInvoice>(selectedMode,'invoices',id);
      if(!row||row.version!==1||row.invoice.id!==id||row.invoice.number!==id||row.mode!==selectedMode||row.invoice.test!==(selectedMode==='test')
        ||row.ownerUid!==null&&!validId(row.ownerUid))return fail('INVOICE_NOT_FOUND',404);
      const record=await tx.booking(row.invoice.bookingId);
      if(!record||record.bookingId!==row.invoice.bookingId||record.mode!==row.mode||row.ownerUid!==null&&row.ownerUid!==record.ownerUid)return fail('INVOICE_NOT_FOUND',404);
      const head=await tx.get<BookingInvoiceHead>(selectedMode,'heads',record.bookingId);
      if(!head||head.invoiceId!==id||head.agreementHash!==row.agreementHash)return fail('INVOICE_NOT_FOUND',404);
      const source=projectedSource(row,record);
      if(source.invoice.status==='void')return fail('INVOICE_NOT_FOUND',404);
      let current:Agreement|null=null;try{current=agreement(record);}catch{/* A settled cancelled contract may retain its original receipt. */}
      if(current){if(current.agreementHash!==row.agreementHash||current.mode!==row.mode)return fail('INVOICE_AGREEMENT_CHANGED');}
      else if(record.status!=='cancelled'||!['paid','partially_refunded','refunded'].includes(source.invoice.status)
        ||!source.invoice.receiptReady||!source.invoice.payment&&!source.invoice.paymentProof||source.invoice.paymentReviewCode)return fail('INVOICE_AGREEMENT_CHANGED');
      return {source,record:clone(record)};
    });
  }
  async function paymentDetails(id:string,actor?:DashboardActor):Promise<BookingInvoicePaymentDetails> {
      const row = await store.get(parseId(id), id); if (!row) return fail('INVOICE_NOT_FOUND', 404);
      const record = await store.getBooking(row.invoice.bookingId); if(actor)own(actor, row, record);
      const invoice = project(row, record);
      if (row.mode !== mode || invoice.paymentReviewCode || !['open', 'overdue'].includes(invoice.status) || invoice.paymentProof
        || invoice.payment || !record || !['confirmed','in_progress','completed'].includes(record.status) || record.payment?.amountPaidCents !== 0 || record.payment?.refundedCents !== 0
        || !['awaiting_payment', 'not_started', 'failed','pending','cancelled','expired'].includes(record.payment?.status) || record.payment?.status==='pending'&&record.payment.transactionId
        || record.payment.totalDueCents !== invoice.totalCents || record.payment.amountDueNowCents !== invoice.totalCents) return fail('INVOICE_BANK_PAYMENT_NOT_AVAILABLE');
      if (record.checkout && (record.checkout.invoiceId!==invoice.id||record.checkout.agreementHash!==row.agreementHash||['creating','unknown','review_required'].includes(record.checkout.status))) return fail('INVOICE_BANK_CHECKOUT_REVIEW_REQUIRED');
      if (!row.bankSnapshot) return fail('INVOICE_BANK_DETAILS_UNAVAILABLE');
      let snapshot: BookingInvoiceBankSnapshot;
      try { snapshot = validateBookingInvoiceBankSnapshot(row.bankSnapshot, invoice.number, row.mode); }
      catch { return fail('INVOICE_BANK_SNAPSHOT_REVIEW_REQUIRED', 503); }
      return { invoiceId: invoice.id, number: invoice.number, test: invoice.test, currency: 'CHF', totalCents: invoice.totalCents, dueAt: invoice.dueAt,
        bank: { holderName: snapshot.bank.name, ...(snapshot.bank.bankName ? { bankName: snapshot.bank.bankName } : {}), iban: snapshot.bank.iban },
        paymentReference: snapshot.paymentReference, paymentReferenceType: snapshot.paymentReferenceType,
        ...(snapshot.version===2?{paymentMessage:snapshot.paymentMessage}:{}),
        source: snapshot.source, ibanChecksumValid: true, ownershipVerified: false };
  }
  async function lookupForBooking(bookingId:string,allowReview:boolean):Promise<BookingInvoiceDocumentSource|null> {
      if (!validId(bookingId)) return null; const record = await store.getBooking(bookingId); let selected: Agreement;
      try { selected = agreement(record); } catch { return null; }
      const head = await store.transact(tx => tx.get<BookingInvoiceHead>(selected.mode, 'heads', bookingId));
      if (!head || head.agreementHash !== selected.agreementHash) return null;
      const found = await source(head.invoiceId);
      return found.agreementHash === selected.agreementHash && found.invoice.status !== 'void' && (allowReview||!found.invoice.paymentReviewCode) ? found : null;
  }
  async function capture(bookingId: string, expectedRevision: number, actor?: DashboardActor): Promise<BookingInvoice> {
    if (!validId(bookingId) || !positive(expectedRevision)) fail('INVALID_INVOICE_REQUEST', 400);
    if (actor) { authorized(actor); if (!actor.admin) fail('FORBIDDEN', 403); }
    const row = await store.transact(async tx => {
      const record = await tx.booking(bookingId); if (!record || record.bookingId !== bookingId) fail('BOOKING_NOT_FOUND', 404);
      if (record.revision !== expectedRevision) fail('REVISION_CONFLICT', 409);
      const selected = agreement(record), head = await tx.get<BookingInvoiceHead>(selected.mode, 'heads', bookingId);
      const previous = head ? await tx.get<StoredBookingInvoice>(selected.mode, 'invoices', head.invoiceId) : null;
      if (head && !previous) fail('INVOICE_LEDGER_REVIEW_REQUIRED', 503);
      if (previous && (previous.mode !== selected.mode || previous.invoice.bookingId !== bookingId || previous.ownerUid !== null && previous.ownerUid !== selected.ownerUid
        || previous.agreementHash !== head!.agreementHash)) fail('INVOICE_LEDGER_REVIEW_REQUIRED', 503);
      if (head?.agreementHash === selected.agreementHash && previous) {
        tx.set(selected.mode, 'heads', bookingId, { ...head, captureRevision: expectedRevision }); return previous;
      }
      if (previous && ((record.payment.amountPaidCents || 0) > 0 || (record.payment.refundedCents || 0) > 0 || record.checkout)) fail('INVOICE_SETTLEMENT_REVIEW_REQUIRED');
      const issuedAt = new Date(clock()).toISOString(), year = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Europe/Zurich' }).format(new Date(issuedAt));
      const counter = await tx.get<{ value: number }>(selected.mode, 'counters', year);
      if (counter && (!Number.isSafeInteger(counter.value) || counter.value < 0 || counter.value >= 999_999_999)) fail('INVOICE_COUNTER_REVIEW_REQUIRED', 503);
      const number = (selected.mode === 'test' ? 'TEST-' : '') + `R-${year}-${String((counter?.value || 0) + 1).padStart(4, '0')}`;
      const saved: StoredBookingInvoice = { version: 1, brandingVersion: 2, mode: selected.mode, ownerUid: selected.ownerUid, agreementHash: selected.agreementHash,
        issuerSnapshot: issuerSnapshot(), source: selected.source,
        invoice: { ...selected.financial, id: number, number, issuedAt, status: 'open', refundedCents: 0, test: selected.mode === 'test',
          ...(previous ? { previousInvoiceId: previous.invoice.id } : {}) } };
      const bankSnapshot = captureBookingInvoiceBankSnapshot(configuredBank, selected.mode, number);
      if (bankSnapshot) saved.bankSnapshot = bankSnapshot;
      const atIssuance = project(saved, record);
      saved.issuanceSnapshot = { status: atIssuance.status, refundedCents: atIssuance.refundedCents,
        ...(atIssuance.paymentProof ? { paymentProof: clone(atIssuance.paymentProof) } : {}),
        ...(atIssuance.payment ? { payment: clone(atIssuance.payment) } : {}) };
      tx.set(selected.mode, 'counters', year, { value: (counter?.value || 0) + 1 });
      tx.create(selected.mode, 'invoices', number, saved);
      tx.set(selected.mode, 'heads', bookingId, { invoiceId: number, agreementHash: selected.agreementHash, captureRevision: expectedRevision } satisfies BookingInvoiceHead);
      if (previous) tx.set(selected.mode, 'invoices', previous.invoice.id, { ...previous, invoice: { ...previous.invoice, status: 'void', replacementInvoiceId: number, voidReason: 'CONFIRMED_BOOKING_CHANGED' } });
      return saved;
    });
    return project(row, await store.getBooking(bookingId));
  }
  return {
    issue: (actor: DashboardActor, bookingId: string, expectedRevision: number) => capture(bookingId, expectedRevision, actor),
    /** Only the trusted confirmation hook/maintenance may call this server method. */
    captureConfirmedBooking: (bookingId: string, expectedRevision: number) => capture(bookingId, expectedRevision),
    async list(actor: DashboardActor): Promise<BookingInvoice[]> {
      authorized(actor);
      const ownedBookings = actor.admin ? [] : await store.listOwnedBookings(actor.uid);
      const primary = await Promise.all((['live', 'test'] as const).map(selected => store.list(selected, actor.admin ? undefined : actor.uid)));
      const linked = actor.admin ? [] : await Promise.all((['live', 'test'] as const).map(selected => store.listForBookings(selected, ownedBookings.map(row => row.bookingId))));
      const rows = [...new Map([...primary.flat(), ...linked.flat()].map(row => [row.invoice.id, row])).values()];
      const result: BookingInvoice[] = [];
      const bookings = await Promise.all(rows.map(row => store.getBooking(row.invoice.bookingId)));
      for (let index = 0; index < rows.length; index++) { const row = rows[index], booking = bookings[index]; if (!actor.admin && (row.ownerUid !== null && row.ownerUid !== actor.uid || booking && booking.ownerUid !== actor.uid)) continue;
        own(actor, row, booking); result.push(project(row, booking)); }
      return result.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || b.number.localeCompare(a.number));
    },
    async get(actor: DashboardActor, id: string): Promise<BookingInvoice> { return (await source(id, actor)).invoice; },
    getDocumentSource: (actor: DashboardActor, id: string) => source(id, actor),
    getPaymentDetails: (actor:DashboardActor,id:string)=>paymentDetails(id,actor),
    getInternalPaymentDetails: (id:string)=>paymentDetails(id),
    getInternalDocumentSource: (id: string) => source(id),
    /** Atomic private invoice/head/booking read; never a viewer authorization. */
    getInternalPaymentAccessSource: paymentAccessSource,
    markDocumentReady: (id: string, test: boolean, documentId: string, sourceHash: string) => store.markDocumentReady(id, test, documentId, sourceHash),
    lookupInternalForBooking: (bookingId:string)=>lookupForBooking(bookingId,false),
    /** Exact same ledger/head binding; this only permits an already-authorized
     * viewer to see checking/review state. It never authorizes checkout. */
    lookupInternalForPaymentPage: (bookingId:string)=>lookupForBooking(bookingId,true),
  };
}
