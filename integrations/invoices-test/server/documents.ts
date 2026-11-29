import { createHash } from 'node:crypto';
import type { Invoice, Locale } from '../shared/invoice.js';
import type { InvoiceDocumentSource } from './model.js';
import { captureBillingSnapshot, type BillingEnvironment } from './qr.js';

export type InvoiceDocumentKind = 'invoice' | 'receipt';
export interface ArchivedInvoiceDocument {
  key: string;
  invoiceId: string;
  kind: InvoiceDocumentKind;
  locale: Locale;
  sourceHash: string;
  sha256: string;
  bytes: Buffer;
}
/** The host must implement an atomic create-only private store. Never overwrite
 * an existing key and never expose the underlying object through a public URL. */
export interface ImmutableInvoiceDocumentStore {
  get(key: string): Promise<ArchivedInvoiceDocument | undefined>;
  putIfAbsent(document: ArchivedInvoiceDocument): Promise<ArchivedInvoiceDocument>;
}
export type InvoiceDocumentRenderer = (invoice: InvoiceDocumentSource, billing: BillingEnvironment, locale: Locale) => Promise<Buffer>;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).filter(([, child]) => child !== undefined)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

function documentSource(invoice: InvoiceDocumentSource, kind: InvoiceDocumentKind, locale: Locale) {
  const payment = invoice.payment;
  return {
    id: invoice.id, number: invoice.number, bookingId: invoice.bookingId, customerId: invoice.customerId,
    locale, customer: invoice.customer, serviceAddress: invoice.serviceAddress, serviceName: invoice.serviceName,
    serviceDate: invoice.serviceDate, issuedAt: invoice.issuedAt, dueAt: invoice.dueAt, currency: invoice.currency,
    lines: invoice.lines, totalCents: invoice.totalCents, test: invoice.test,
    paymentReference: invoice.paymentReference, paymentReferenceType: invoice.paymentReferenceType,
    billingSnapshot: invoice.billingSnapshot,
    ...(kind === 'receipt' ? {
      payment: payment ? { id: payment.id, amountCents: payment.amountCents, method: payment.method,
        paidAt: payment.paidAt, source: payment.source } : null,
      refundedCents: invoice.refundedCents,
    } : {}),
  };
}

/** Call only after the same invoice authorization as JSON/PDF endpoints.
 * Original invoices keep their first bytes after payment or cancellation.
 * Receipts have separate immutable versions for cumulative refund states. */
export class TestInvoiceDocuments {
  constructor(private store: ImmutableInvoiceDocumentStore, private renderers: {
    mode: 'TEST'; invoice: InvoiceDocumentRenderer; receipt: InvoiceDocumentRenderer;
  }) {
    if (renderers.mode !== 'TEST') throw new Error('Invoice document archive is restricted to TEST');
  }

  async getOrCreate(invoice: InvoiceDocumentSource, kind: InvoiceDocumentKind, locale: Locale = invoice.locale): Promise<Buffer> {
    if (!invoice.test) throw new Error('LIVE_INVOICE_DOCUMENT_DISABLED');
    if (!invoice.billingSnapshot || invoice.billingSnapshot.version !== 1) throw new Error('BILLING_SNAPSHOT_REQUIRED');
    // Policy is deliberately TEST-only; no ambient environment or payment QR flags.
    const billing: BillingEnvironment = { ...captureBillingSnapshot({
      ...invoice.billingSnapshot, environment: 'test', bankDetailsVerified: false, allowPaymentQr: false,
    }), environment: 'test', bankDetailsVerified: false, allowPaymentQr: false };
    const sourceHash = hash(canonical(documentSource(invoice, kind, locale)));
    const key = `${hash(`${invoice.id}\n${locale}`)}-${kind}${kind === 'receipt' ? `-${sourceHash}` : ''}`;
    const validate = (stored: ArchivedInvoiceDocument) => {
      if (stored.key !== key || stored.invoiceId !== invoice.id || stored.kind !== kind || stored.locale !== locale ||
          stored.sourceHash !== sourceHash || !Buffer.isBuffer(stored.bytes) ||
          stored.bytes.subarray(0, 4).toString() !== '%PDF' || hash(stored.bytes) !== stored.sha256) {
        throw new Error('ARCHIVED_DOCUMENT_INTEGRITY_MISMATCH');
      }
      return Buffer.from(stored.bytes);
    };
    const existing = await this.store.get(key);
    if (existing) return validate(existing);
    if (kind === 'invoice' && (!['open', 'overdue'].includes(invoice.status) || invoice.payment || invoice.refundedCents)) {
      // Do not invent an "original" after its first payment or cancellation.
      throw new Error('ORIGINAL_INVOICE_DOCUMENT_NOT_ARCHIVED');
    }
    if (kind === 'receipt' && (!invoice.payment || invoice.payment.amountCents !== invoice.totalCents ||
        !['payrexx_signed', 'owner_manual'].includes(invoice.payment.source))) {
      throw new Error('VERIFIED_PAYMENT_RECEIPT_REQUIRED');
    }
    const bytes = await this.renderers[kind](structuredClone(invoice), billing, locale);
    const candidate: ArchivedInvoiceDocument = { key, invoiceId: invoice.id, kind, locale,
      sourceHash, sha256: hash(bytes), bytes: Buffer.from(bytes) };
    validate(candidate);
    // Concurrent renders return the first committed bytes, not the losing render.
    return validate(await this.store.putIfAbsent(candidate));
  }
}
