import type { Invoice } from '../../integrations/invoices-test/shared/invoice';

/** Financial state remains owned by the existing booking/payment service. */
export interface BookingInvoice extends Invoice {
  bookingRevision: number;
  canCheckout: boolean;
  documentReady?: boolean;
  receiptReady?: boolean;
  /** Verification time is not an invented transaction date or payment method. */
  paymentProof?: { transactionId: string; amountCents: number; verifiedAt: string | null };
}
