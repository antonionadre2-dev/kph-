import type {Booking,DashboardData} from '../dashboard/types';
import type {BookingInvoice} from './types';
/** Entering this private page is not permission to create or confirm a payment. */
export function invoiceCanOpenPaymentPage(invoice:BookingInvoice,capabilities:DashboardData['capabilities']):boolean {
  return capabilities?.invoicePaymentPage===true&&['open','overdue'].includes(invoice.status)&&!invoice.payment&&!invoice.paymentProof&&!invoice.paymentReviewCode;
}
export function bookingCanOpenPaymentPage(booking:Booking,capabilities:DashboardData['capabilities']):boolean {
  return capabilities?.invoicePaymentPage===true&&!booking.legacy&&!booking.requiresCustomerAcceptance
    &&['confirmed','in_progress','completed'].includes(booking.status)&&['awaiting_payment','failed','processing'].includes(booking.paymentStatus)
    &&booking.refundStatus==='none'&&booking.paidCents===0&&booking.refundedCents===0
    &&booking.confirmedPrice?.currency==='CHF'&&Number.isSafeInteger(booking.confirmedPrice.totalCents)&&(booking.confirmedPrice.totalCents??0)>0;
}
