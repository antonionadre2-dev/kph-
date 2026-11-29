import type { BookingInvoice } from './types';
import type { Booking, Checkout, DashboardData } from '../dashboard/types';
import { canPay } from '../dashboard/domain';
import { BookingInvoiceClientError } from './client';

export function invoiceCanUseBookingCheckout(invoice: BookingInvoice, booking: Booking | undefined, capabilities: DashboardData['capabilities']): boolean {
  return Boolean(booking && invoice.canCheckout && capabilities?.payments === true && capabilities.paymentReady === true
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
