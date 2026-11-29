import type { Invoice, InvoiceBillingSnapshot, InvoiceStatus, Locale, PaymentMethod } from '../shared/invoice.js';

export class InvoiceError extends Error {
  constructor(public code: string, public httpStatus = 400, message = code) { super(message); }
}
/** Server-only source for an already-authorized document. Never a JSON DTO. */
export interface InvoiceDocumentSource extends Invoice {
  billingSnapshot?: InvoiceBillingSnapshot;
}
export interface InvoiceRecord extends InvoiceDocumentSource {
  bookingRevision: number;
  snapshotHash: string;
  paymentReference?: string;
  paymentReferenceType?: 'SCOR' | 'QRR';
  checkout?: {
    state: 'creating' | 'active' | 'retiring' | 'uncertain' | 'retired';
    attemptId: string;
    startedAt: string;
    link?: string;
    expiresAt?: string;
  };
}
export interface BookingInvoiceHead { invoiceId: string; revision: number; snapshotHash: string; }
export interface AlertRecord {
  id: string; invoiceId?: string; code: string; createdAt: string;
  transactionId?: string; expectedCents?: number; receivedCents?: number;
  resolved: boolean;
}
export interface AuditRecord {
  id: string; invoiceId: string; action: string; actorId: string; at: string;
  amountCents?: number; note?: string; paymentMethod?: PaymentMethod;
}
export interface OutboxRecord {
  id: string; invoiceId: string; kind: 'invoice_issued' | 'payment_receipt' | 'payment_reminder';
  locale: Locale; state: 'pending'; createdAt: string;
}
export interface LedgerEvent {
  id: string; invoiceId: string; fingerprint: string; result: string; recordedAt: string;
  amountCents?: number; invoiceStatus?: InvoiceStatus;
}
export interface GatewayBinding { invoiceId: string; gatewayId: number; retired: boolean; }
export interface GatewayCreateInput {
  amount: number; currency: 'CHF'; referenceId: string; purpose: string; language: Locale;
  pm: string[]; validity: number; preAuthorization: false; reservation: false;
  subscriptionState: false; successRedirectUrl: string; failedRedirectUrl: string;
  cancelRedirectUrl: string;
}
export interface CreatedGateway { id: number; link: string; }
/** This port is implemented by the host's existing server checkout, or the guarded HTTP adapter.
 * A create timeout is ambiguous: implementations MUST NOT transparently retry POST. */
export interface PayrexxGatewayPort {
  create(input: GatewayCreateInput): Promise<CreatedGateway>;
  /** Must reconcile all transactions AND establish that the old URL can no longer charge.
   * A mere DELETE response is insufficient. Return false whenever uncertain. */
  retireIfDefinitelyUnpaid?(gatewayId: number): Promise<boolean>;
}
export interface InvoiceServiceConfig {
  mode: 'TEST';
  now?: () => Date;
  webhookSigningKey: string;
  payrexxInstance: string;
  payrexxInstanceUuid?: string;
  checkout?: PayrexxGatewayPort;
  returnOrigin: string;
  gatewayValidityMinutes?: number;
  allowPayrexxManualMethods?: boolean;
  paymentMethods?: string[];
  referenceForNumber?: (number: string) => { paymentReference: string; paymentReferenceType: 'SCOR' | 'QRR' };
  /** Capture verified TEST issuer/bank facts before starting the service. */
  billingSnapshot?: InvoiceBillingSnapshot;
}
