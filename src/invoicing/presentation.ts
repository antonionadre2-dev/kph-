import type { BookingInvoice, BookingInvoicePaymentDetails } from './types';
import type { Booking, Checkout, DashboardData } from '../dashboard/types';
import { canPay } from '../dashboard/domain';
import { BookingInvoiceClientError } from './client';

/** A stale bank/QR response must disappear after a change to its invoice or payment state. */
export function invoicePaymentFingerprint(invoice: BookingInvoice): string {
  return JSON.stringify([invoice.id, invoice.number, invoice.test, invoice.totalCents, invoice.dueAt, invoice.bookingRevision, invoice.status, Boolean(invoice.payment), Boolean(invoice.paymentProof), invoice.paymentReviewCode || '']);
}
export function invoicePaymentPresentation(details: BookingInvoicePaymentDetails) {
  return { bankDetailsAuthorized: true, manualRecordingAllowed: details.canRecordBankPayment === true,
    bank: { holder: details.bank.holderName, ...(details.bank.bankName ? { bankName: details.bank.bankName } : {}), iban: details.bank.iban, reference: details.paymentReferenceType==='NON'?details.paymentMessage!:details.paymentReference, ...(details.paymentReferenceType==='NON'?{referenceType:'NON' as const}:{}) },
    ...(details.qrSvg && details.qrAmountCents !== undefined ? { qr: { svg: details.qrSvg, mode: details.test ? 'preview' as const : 'payment' as const, amountCents: details.qrAmountCents } } : {}) };
}

export function invoiceCanUseBookingCheckout(invoice: BookingInvoice, booking: Booking | undefined, capabilities: DashboardData['capabilities']): boolean {
  return Boolean(booking && invoice.canCheckout && capabilities?.onlineCheckoutOffered === true && capabilities?.payments === true && capabilities.paymentReady === true
    && invoice.bookingId === booking.id && invoice.customerId === booking.customerId && invoice.bookingRevision === booking.revision
    && invoice.test === booking.isTest && invoice.totalCents === booking.confirmedPrice?.totalCents
    && !invoice.payment && !invoice.paymentProof && !invoice.paymentReviewCode && ['open', 'overdue'].includes(invoice.status) && !booking.legacy && canPay(booking));
}

/** The existing gateway is authoritative; this is a final browser navigation check, never a payment confirmation. */
export function checkedInvoiceCheckoutUrl(invoice: BookingInvoice, checkout: Checkout, allowedOrigins: string[]): string {
  if (checkout.isTest !== invoice.test || !checkout.url) throw new BookingInvoiceClientError('CHECKOUT_MODE_MISMATCH', 409);
  let target: URL;
  try { target = new URL(checkout.url); } catch { throw new BookingInvoiceClientError('INVALID_CHECKOUT_URL', 502); }
  if (target.protocol !== 'https:' || target.username || target.password || !allowedOrigins.includes(target.origin)) throw new BookingInvoiceClientError('INVALID_CHECKOUT_URL', 502);
  return target.href;
}
