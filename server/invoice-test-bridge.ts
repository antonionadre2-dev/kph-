import { createHash } from 'node:crypto';
import type { Address, BookingSnapshot, InvoiceLine, Locale } from '../integrations/invoices-test/shared/invoice.js';
import { BOOKING_TERMS_VERSION } from '../src/booking/terms.ts';
import { FULL_PREPAYMENT_TERMS_VERSION } from '../src/booking/fullPrepayment.ts';
import { termsMetadata } from '../src/legal/terms-registry.ts';
import { bookingLineLabel } from '../src/booking/uiCopy.ts';
import { serviceName } from '../src/booking/serviceNames.ts';
import { languageForBackgroundEmail } from '../integrations/email-collection/language.mjs';
import { bookingAppointmentStart } from './customer-notifications.ts';

const locales: Locale[] = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const maxCents = 100_000_000;
type Data = Record<string, any>;
export class InvoiceTestBridgeError extends Error {
  constructor(public readonly code: string) { super(code); this.name = 'InvoiceTestBridgeError'; }
}
function reject(code: string): never { throw new InvoiceTestBridgeError(code); }
const object = (value: unknown): value is Data => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max = 256, empty = false): value is string => typeof value === 'string'
  && value.length <= max && (empty || !!value.trim()) && !/[\u0000-\u001f\u007f]/.test(value);
// Written offers can contain paragraphs and tabs. Keep those exact characters
// in descriptions while rejecting the other C0 controls and DEL.
const description = (value: unknown, max: number): value is string => typeof value === 'string'
  && value.length <= max && !!value.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const revision = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const cents = (value: unknown, signed = false): value is number => Number.isSafeInteger(value)
  && Math.abs(Number(value)) <= maxCents && (signed || Number(value) >= 0);
const date = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const id = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const iso = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(Date.parse(value)).toISOString() === value;
const canonical = (value: any): string => JSON.stringify(Array.isArray(value) ? value.map(item => JSON.parse(canonical(item)))
  : object(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, JSON.parse(canonical(value[key]))])) : value);
const sha = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { for (const item of Object.values(value)) freeze(item); Object.freeze(value); }
  return value;
}

export interface InvoiceTestSourceLine {
  id: string; label: string; labelKey: string; quantity: number; unit: string;
  unitPriceCents: number; totalCents: number; params?: Record<string, string | number | boolean>;
}
export interface InvoiceTestIssueIntent {
  version: 1; kind: 'issue_confirmed_test_booking'; test: true;
  idempotencyKey: string; agreementHash: string;
  source: {
    collection: 'kraken_bookings'; bookingId: string; bookingRevision: number; quoteRevision: number;
    confirmedAt: string; confirmedBy: string; termsVersion: string; termsDocumentSha256: string;
    pricingVersion: string; addressStructured: boolean; lineMultiplier: number;
    billingPeriod: { start: string; end: string; visits: number; unitPriceCents: number; totalCents: number } | null;
    sourceLines: InvoiceTestSourceLine[];
  };
  snapshot: BookingSnapshot;
}

function sourceLines(quote: Data): InvoiceTestSourceLine[] {
  if (!Array.isArray(quote.lines) || !quote.lines.length || quote.lines.length > 200) reject('INVOICE_TEST_INVALID_LINES');
  return quote.lines.map((row: unknown) => {
    if (!object(row) || !text(row.id, 128) || !description(row.label, 2000) || !text(row.labelKey, 256)
      || !text(row.unit, 32) || typeof row.quantity !== 'number' || !Number.isFinite(row.quantity) || row.quantity <= 0 || row.quantity > 1_000_000
      || !cents(row.unitPriceCents, true) || !cents(row.totalCents, true)
      || Math.round(row.quantity * row.unitPriceCents) !== row.totalCents) reject('INVOICE_TEST_INVALID_LINES');
    let params: InvoiceTestSourceLine['params'];
    if (row.params !== undefined) {
      if (!object(row.params) || Object.keys(row.params).length > 30 || Object.entries(row.params).some(([key, value]) => !text(key, 128)
        || !(typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value) || text(value, 2000, true)))) reject('INVOICE_TEST_INVALID_LINES');
      params = { ...row.params };
    }
    return { id: row.id, label: row.label, labelKey: row.labelKey, quantity: row.quantity, unit: row.unit,
      unitPriceCents: row.unitPriceCents, totalCents: row.totalCents, ...(params ? { params } : {}) };
  });
}

function address(record: Data): { customer: Address; serviceAddress: Address; structured: boolean } {
  const customer = record.customer;
  if (!object(customer) || !text(customer.name, 120) || !text(customer.address, 200) || !text(customer.postalCode, 4) || !/^\d{4}$/.test(customer.postalCode)
    || !text(customer.city, 100) || !text(customer.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) reject('INVOICE_TEST_INCOMPLETE_ADDRESS');
  // Current booking intake accepts domestic Swiss addresses only. Keep an unstructured
  // address intact: guessing its house number would manufacture billing data.
  const billTo: Address = { name: customer.name, street: customer.address, houseNumber: '', postalCode: customer.postalCode, city: customer.city, country: 'CH' };
  const property = record.dashboard?.propertySnapshot;
  if (!property) return { customer: { ...billTo }, serviceAddress: { ...billTo }, structured: false };
  if (!object(property) || !text(property.street, 200) || !text(property.number, 32, true) || !text(property.postalCode, 4) || !/^\d{4}$/.test(property.postalCode)
    || !text(property.city, 100) || property.postalCode !== customer.postalCode || property.city !== customer.city
    || `${property.street} ${property.number}`.trim() !== customer.address.trim()) reject('INVOICE_TEST_INCOMPLETE_ADDRESS');
  const structured = { ...billTo, street: property.street, houseNumber: property.number };
  return { customer: { ...structured }, serviceAddress: { ...structured }, structured: !!property.number.trim() };
}

function buildIntent(input: unknown): Omit<InvoiceTestIssueIntent, 'idempotencyKey' | 'agreementHash'> {
  if (!object(input)) reject('INVOICE_TEST_INVALID_BOOKING');
  const record = input;
  // A TEST-looking ID, query string, caller option or nested flag cannot override LIVE.
  if (record.mode !== undefined && record.mode !== 'test' || record.mode !== 'test' && record.isTest !== true) reject('INVOICE_TEST_RECORD_REQUIRED');
  if (!id(record.bookingId) || !revision(record.revision) || !revision(record.quoteRevision)
    || !date(record.createdAt) || !date(record.confirmedAt) || record.createdAt > record.confirmedAt || !text(record.confirmedBy, 128)) reject('INVOICE_TEST_INVALID_BOOKING');
  if (record.status !== 'confirmed' || record.scheduling?.status !== 'confirmed' || record.scheduling.timeZone !== 'Europe/Zurich'
    || record.dashboard && (!object(record.dashboard) || record.dashboard.version !== 1 || record.dashboard.requiresCustomerAcceptance !== false || record.dashboard.proposal != null)) reject('INVOICE_TEST_CONFIRMED_BOOKING_REQUIRED');
  if (record.termsVersion !== BOOKING_TERMS_VERSION || record.termsVersion !== FULL_PREPAYMENT_TERMS_VERSION || record.payment?.model !== 'full_prepayment') reject('INVOICE_TEST_CURRENT_TERMS_REQUIRED');
  const acceptance = record.termsAcceptance;
  const acceptedDocument = object(acceptance) && locales.includes(acceptance.language) ? termsMetadata(record.termsVersion, acceptance.language) : null;
  const german = termsMetadata(record.termsVersion, 'de');
  if (!acceptedDocument || acceptance.version !== record.termsVersion || !date(acceptance.acceptedAt) || acceptance.acceptedAt > record.confirmedAt
    || acceptance.documentSha256 !== acceptedDocument.sha256 || acceptance.germanSha256 !== german?.sha256
    || acceptance.documentUrl !== acceptedDocument.documentUrl || acceptance.pdfUrl !== acceptedDocument.pdfUrl) reject('INVOICE_TEST_CURRENT_TERMS_REQUIRED');
  let locale: Locale;
  try { locale = languageForBackgroundEmail(record.languageSnapshot) as Locale; }
  catch { return reject('INVOICE_TEST_LANGUAGE_SNAPSHOT_REQUIRED'); }
  let serviceDate: string;
  try { serviceDate = bookingAppointmentStart(record)!; }
  catch { return reject('INVOICE_TEST_INVALID_DATE'); }
  const dueAt = record.payment.paymentDueAt;
  if (!iso(serviceDate) || Date.parse(serviceDate) <= record.confirmedAt || !iso(dueAt)
    || Date.parse(dueAt) < record.confirmedAt || Date.parse(dueAt) > Date.parse(serviceDate)
    || record.payment.checkoutAvailableUntil !== serviceDate) reject('INVOICE_TEST_INVALID_DATE');
  const quote = record.quote, payment = record.payment;
  if (!object(quote) || quote.currency !== 'CHF' || !text(quote.pricingVersion, 128) || !['fixed', 'estimate'].includes(quote.priceType)
    || !Array.isArray(quote.manualReviewReasons) || quote.manualReviewReasons.length || quote.taxStatus !== 'not_registered' || quote.vatCents !== 0
    || !cents(quote.totalCents) || quote.totalCents <= 0 || quote.totalPayableCents !== quote.totalCents || quote.subtotalCents !== quote.totalCents
    || !cents(payment.totalDueCents) || payment.totalDueCents <= 0 || payment.initialChargeCents !== payment.totalDueCents || payment.amountDueNowCents !== payment.totalDueCents) reject('INVOICE_TEST_INCONSISTENT_AMOUNT');
  // This first bridge only issues an unpaid invoice. A capture/refund or existing
  // checkout needs its verified payment projection, never a second open demand.
  if (payment.status !== 'awaiting_payment' || payment.amountPaidCents !== 0 || payment.refundedCents !== 0 || record.checkout != null
    || record.workSettlement != null || payment.extraPayment != null || payment.refunds?.length || record.dashboard?.refundRequest != null) reject('INVOICE_TEST_PAYMENT_PROJECTION_REQUIRED');
  if (payment.outstandingCents !== payment.totalDueCents) reject('INVOICE_TEST_INCONSISTENT_AMOUNT');
  const source = sourceLines(quote);
  if (source.reduce((sum, line) => sum + line.totalCents, 0) !== quote.totalCents) reject('INVOICE_TEST_INCONSISTENT_AMOUNT');
  let billingPeriod: InvoiceTestIssueIntent['source']['billingPeriod'] = null, multiplier = 1;
  if (payment.billingMode === 'monthly') {
    const p = payment.billingPeriod;
    const validDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
    if (record.selection?.service !== 'regular' || record.selection.frequency === 'once' || !object(p) || !validDay(p.start) || !validDay(p.end)
      || p.start > p.end || p.start.slice(0, 7) !== p.end.slice(0, 7) || record.scheduling.date < p.start || record.scheduling.date > p.end
      || !Number.isSafeInteger(p.visits) || p.visits < 1 || p.visits > 31 || !cents(p.unitPriceCents) || p.unitPriceCents <= 0
      || p.unitPriceCents * p.visits !== payment.totalDueCents || p.totalCents !== payment.totalDueCents) reject('INVOICE_TEST_INVALID_BILLING_PERIOD');
    billingPeriod = { start: p.start, end: p.end, visits: p.visits, unitPriceCents: p.unitPriceCents, totalCents: p.totalCents };
    if (quote.totalCents !== payment.totalDueCents) multiplier = p.visits;
  } else if (payment.billingMode !== 'single' || payment.billingPeriod != null) reject('INVOICE_TEST_INVALID_BILLING_PERIOD');
  if (quote.totalCents * multiplier !== payment.totalDueCents) reject('INVOICE_TEST_INCONSISTENT_AMOUNT');
  if (record.dashboard && (!object(record.dashboard.confirmedPrice) || record.dashboard.confirmedPrice.currency !== 'CHF'
    || record.dashboard.confirmedPrice.totalCents !== payment.totalDueCents || record.dashboard.confirmedPrice.pricingVersion !== quote.pricingVersion)) reject('INVOICE_TEST_INCONSISTENT_AMOUNT');
  if (!object(record.selection) || !['windows', 'regular', 'endOfTenancy', 'moving', 'construction'].includes(record.selection.service)
    || quote.service !== record.selection.service) reject('INVOICE_TEST_INVALID_SERVICE');
  const addresses = address(record);
  const customerId = record.ownerUid === undefined ? `guest:${sha(record.customer.email.trim().toLowerCase()).slice(0, 24)}`
    : id(record.ownerUid) ? record.ownerUid : reject('INVOICE_TEST_INVALID_OWNER');
  const names = Object.fromEntries(locales.map(language => [language, serviceName(language, record.selection)])) as Record<Locale, string>;
  const lines: InvoiceLine[] = source.map(line => ({
    description: Object.fromEntries(locales.map(language => [language, bookingLineLabel(language, line)])) as Record<Locale, string>,
    quantity: line.quantity * multiplier, unitCents: line.unitPriceCents, totalCents: line.totalCents * multiplier,
  }));
  if (lines.some(line => !cents(line.totalCents, true) || !Number.isFinite(line.quantity) || Math.round(line.quantity * line.unitCents) !== line.totalCents
    || locales.some(language => !description(line.description[language], 4000))) || lines.reduce((sum, line) => sum + line.totalCents, 0) !== payment.totalDueCents) reject('INVOICE_TEST_INVALID_LINES');
  return {
    version: 1, kind: 'issue_confirmed_test_booking', test: true,
    source: { collection: 'kraken_bookings', bookingId: record.bookingId, bookingRevision: record.revision, quoteRevision: record.quoteRevision,
      confirmedAt: new Date(record.confirmedAt).toISOString(), confirmedBy: record.confirmedBy, termsVersion: record.termsVersion,
      termsDocumentSha256: acceptance.documentSha256, pricingVersion: quote.pricingVersion, addressStructured: addresses.structured,
      lineMultiplier: multiplier, billingPeriod, sourceLines: source },
    snapshot: { id: record.bookingId, customerId, locale, customer: addresses.customer, serviceAddress: addresses.serviceAddress,
      serviceName: names, serviceDate, dueAt, lines, totalCents: payment.totalDueCents, status: 'confirmed', revision: record.revision },
  };
}

function agreementHash(intent: Pick<InvoiceTestIssueIntent, 'source' | 'snapshot'>): string {
  const { bookingRevision: _technicalRevision, ...source } = intent.source;
  const { revision: _snapshotRevision, ...snapshot } = intent.snapshot;
  return sha({ source, snapshot });
}

/** Pure adapter, not an authorization boundary: the host must load the stored booking
 * itself. Never pass a browser body. No clock, storage, provider, checkout or send is used.
 * Persist this intent with confirmation before wiring an eventual consumer. */
export function prepareInvoiceTestIssueIntent(record: unknown, previous?: InvoiceTestIssueIntent): InvoiceTestIssueIntent {
  const value = buildIntent(record), hash = agreementHash(value);
  if (previous !== undefined) {
    assertInvoiceTestIntentCompatible(previous, record);
    return freeze(structuredClone(previous));
  }
  return freeze({ ...value, agreementHash: hash, idempotencyKey: `invoice-test-issue:${hash}` });
}

/** A technical revision may advance without repricing the frozen intent. A different
 * agreement or a stale source needs an explicit new issuance/replacement workflow. */
export function assertInvoiceTestIntentCompatible(intent: InvoiceTestIssueIntent, currentBooking: unknown): void {
  if (!object(intent) || intent.version !== 1 || intent.kind !== 'issue_confirmed_test_booking' || intent.test !== true
    || !object(intent.source) || !object(intent.snapshot) || !revision(intent.source.bookingRevision)
    || intent.source.bookingRevision !== intent.snapshot.revision || intent.source.collection !== 'kraken_bookings'
    || !/^[a-f0-9]{64}$/.test(intent.agreementHash) || agreementHash(intent) !== intent.agreementHash
    || intent.idempotencyKey !== `invoice-test-issue:${intent.agreementHash}`) reject('INVOICE_TEST_CORRUPT_INTENT');
  const current = buildIntent(currentBooking);
  if (current.source.bookingRevision < intent.source.bookingRevision || agreementHash(current) !== intent.agreementHash) reject('INVOICE_TEST_AGREEMENT_CHANGED');
}
